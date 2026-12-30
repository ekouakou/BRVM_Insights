"""
Synchronisation des Bulletins Officiels de la Cote (BOC) de la BRVM, en
Python — pendant de api_bulletins.php (découverte, téléchargement,
extraction, restructuration markdown), conçu pour ne dépendre d'aucun
`exec()`/processus détaché : c'est précisément ce qui échoue sur un
hébergement mutualisé (voir scripts/check_hosting_requirements.php côté
PHP), alors que FastAPI gère déjà les tâches longues en tâche de fond, dans
le même processus.

Mêmes tables que le PHP (market_bulletins / market_bulletin_contents) : un
bulletin traité ici apparaît immédiatement dans l'admin existant. En plus de
la base, chaque markdown généré est écrit en fichier `.md` sur le disque
(storage/bulletins_markdown/) — une copie lisible, indépendante de la base.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

import requests
from bs4 import BeautifulSoup

from . import ai_client, bulletin_markdown, db, ocr

LIST_URL = "https://www.brvm.org/fr/bulletins-officiels-de-la-cote"
FILE_BASE_URL = "https://www.brvm.org/sites/default/files"
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"

# Même dossier que le backend PHP (storage/bulletins), pas une copie à part :
# un bulletin téléchargé ici doit rester visible/servable par l'admin PHP
# existant (action 'download' de api_bulletins.php, qui lit local_path).
STORAGE_PDF = Path(__file__).resolve().parents[2] / "brvm-api" / "storage" / "bulletins"
# Textes déjà extraits par l'import quotidien des cours (scripts/import_bulletin_history.php), un fichier par séance.
STORAGE_TEXT = Path(__file__).resolve().parents[2] / "brvm-api" / "storage" / "bulletin_text"
STORAGE_MD = Path(__file__).resolve().parent.parent / "storage" / "bulletins_markdown"
STORAGE_PDF.mkdir(parents=True, exist_ok=True)
STORAGE_MD.mkdir(parents=True, exist_ok=True)

FILENAME_DATE_RE = re.compile(r"^boc_(\d{4})(\d{2})(\d{2})_")

MONTHS_FR = {
    1: "Janvier", 2: "Février", 3: "Mars", 4: "Avril", 5: "Mai", 6: "Juin",
    7: "Juillet", 8: "Août", 9: "Septembre", 10: "Octobre", 11: "Novembre", 12: "Décembre",
}


class BulletinSyncError(RuntimeError):
    pass


def infer_publish_date(file_url: str) -> str | None:
    """Déduit la date de publication du nom de fichier (ex: boc_20260731_2.pdf)."""
    filename = Path(file_url).name
    m = FILENAME_DATE_RE.match(filename)
    if not m:
        return None
    year, month, day = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        from datetime import date
        date(year, month, day)
    except ValueError:
        return None
    return f"{year:04d}-{month:02d}-{day:02d}"


def build_title_for_date(publish_date: str) -> str:
    year, month, day = (int(p) for p in publish_date.split("-"))
    return f"Bulletin Officiel de la Cote du {day} {MONTHS_FR[month]} {year}"


def scrape_bulletins_list() -> list[dict]:
    """
    Liste des bulletins visibles sur la page brvm.org (les ~10-11 derniers
    jours de bourse seulement — pas de pagination côté site).
    """
    response = requests.get(LIST_URL, headers={"User-Agent": USER_AGENT}, timeout=30)
    response.raise_for_status()

    soup = BeautifulSoup(response.text, "html.parser")
    bulletins = []
    seen_urls = set()

    for table in soup.find_all("table", class_=lambda c: c and "views-table" in c):
        for row in table.find_all("tr"):
            title_cell = row.find("td", class_=lambda c: c and "views-field-title" in c)
            link_cell = row.find("td", class_=lambda c: c and "views-field-field-fichier-boc" in c)
            if not title_cell or not link_cell:
                continue
            link = link_cell.find("a", href=True)
            if not link:
                continue

            title = title_cell.get_text(strip=True)
            file_url = link["href"].strip()
            if not title or not file_url or file_url in seen_urls:
                continue

            seen_urls.add(file_url)
            bulletins.append({"title": title, "file_url": file_url})

    return bulletins


def discover_new_bulletins() -> dict:
    """Scrape la page et enregistre les bulletins pas encore en base."""
    bulletins = scrape_bulletins_list()
    known = db.list_known_bulletin_urls()

    new_bulletins = []
    for bulletin in bulletins:
        if bulletin["file_url"] in known:
            continue
        publish_date = infer_publish_date(bulletin["file_url"])
        if not publish_date:
            continue
        bulletin_id = db.register_bulletin(publish_date, bulletin["title"], bulletin["file_url"])
        new_bulletins.append({"id": bulletin_id, "publish_date": publish_date, "title": bulletin["title"]})

    return {"total_on_site": len(bulletins), "new_count": len(new_bulletins), "new_bulletins": new_bulletins}


def register_local_files() -> dict:
    """
    Enregistre en base les PDF déjà présents dans storage/bulletins/ mais pas
    encore connus — utile pour les bulletins plus anciens que la fenêtre de
    ~10 jours que scrape_bulletins_list() peut voir, déjà téléchargés lors
    d'une session précédente.
    """
    known = db.list_known_bulletin_urls()
    registered = []

    for pdf_path in sorted(STORAGE_PDF.glob("boc_*.pdf")):
        file_url = f"{FILE_BASE_URL}/{pdf_path.name}"
        if file_url in known:
            continue
        publish_date = infer_publish_date(file_url)
        if not publish_date:
            continue

        bulletin_id = db.register_bulletin(publish_date, build_title_for_date(publish_date), file_url)
        file_bytes = pdf_path.read_bytes()
        db.set_bulletin_local_file(
            bulletin_id, str(pdf_path), len(file_bytes), hashlib.sha256(file_bytes).hexdigest()
        )
        registered.append({"id": bulletin_id, "publish_date": publish_date, "local_path": str(pdf_path)})
        known.add(file_url)

    return {"registered_count": len(registered), "registered": registered}


def _download(file_url: str, destination: Path) -> None:
    response = requests.get(file_url, headers={"User-Agent": USER_AGENT}, timeout=60, stream=True)
    if response.status_code != 200:
        raise BulletinSyncError(f"Téléchargement échoué (HTTP {response.status_code}): {file_url}")
    with destination.open("wb") as fh:
        for chunk in response.iter_content(chunk_size=65536):
            fh.write(chunk)


def _ensure_downloaded(bulletin: dict) -> Path:
    local_path = bulletin.get("local_path")
    if local_path and Path(local_path).exists():
        return Path(local_path)

    destination = STORAGE_PDF / Path(bulletin["file_url"]).name
    _download(bulletin["file_url"], destination)
    file_bytes = destination.read_bytes()
    db.set_bulletin_local_file(bulletin["id"], str(destination), len(file_bytes), hashlib.sha256(file_bytes).hexdigest())
    return destination


def _ensure_extracted(bulletin_id: int, pdf_path: Path) -> str:
    existing = db.get_bulletin(bulletin_id)
    if existing and existing.get("extracted_text"):
        return existing["extracted_text"]

    text = ocr.existing_text_layer(pdf_path)
    pages = ocr.pdf_page_count(pdf_path) or 1
    if len(text.strip()) < ocr.TEXT_LAYER_CHARS_PER_PAGE * pages:
        # Cas rare pour un BOC (né numérique) : repli OCR comme pour les rapports.
        results = ocr.ocr_pdf(pdf_path, lang="fra")
        assembled = ocr.assemble(results)
        text = assembled["text"]
        method = "ocr"
    else:
        method = "text"

    if len(text.strip()) < 500:
        raise BulletinSyncError("Aucun texte exploitable extrait du PDF")

    db.save_bulletin_extraction(bulletin_id, text, method)
    return text


ENGINES = ("ia", "python")


def _known_text(bulletin: dict) -> str | None:
    """Texte déjà en base, sinon celui que l'import quotidien des cours a gardé sur disque pour cette séance."""
    if bulletin.get("extracted_text"):
        return bulletin["extracted_text"]
    text_file = STORAGE_TEXT / f"{bulletin['publish_date']}.txt"
    if text_file.exists():
        text = text_file.read_text(encoding="utf-8", errors="replace")
        if len(text.strip()) >= 500:
            db.save_bulletin_extraction(bulletin["id"], text, "text")
            return text
    return None


def sync_bulletin(bulletin_id: int, model: str | None = None, on_progress=None, engine: str = "ia",
                  allow_download: bool = True) -> dict:
    """
    Pipeline complet pour un bulletin : téléchargement si besoin, extraction
    si besoin, restructuration markdown, écriture base + fichier .md. Peut
    être appelé seul (re-génération) même si les étapes précédentes sont
    déjà faites, elles sont alors sautées.

    engine = "ia"     : restructuration par Gemini (lent, payant, peut échouer) ;
    engine = "python" : restructuration par règles, sans IA (app/bulletin_markdown.py).
    """
    if engine not in ENGINES:
        raise BulletinSyncError(f"Méthode inconnue : {engine} (attendu : ia ou python)")
    bulletin = db.get_bulletin(bulletin_id)
    if not bulletin:
        raise BulletinSyncError(f"Bulletin {bulletin_id} introuvable en base")

    text = _known_text(bulletin)
    if text is None and not allow_download and not (bulletin.get("local_path") and Path(bulletin["local_path"]).exists()):
        raise BulletinSyncError("PDF non téléchargé et texte inconnu (relance sans --sans-telechargement)")
    if text is None:
        if on_progress:
            on_progress("telechargement")
        pdf_path = _ensure_downloaded(bulletin)

        if on_progress:
            on_progress("extraction")
        text = _ensure_extracted(bulletin_id, pdf_path)

    if engine == "python":
        if on_progress:
            on_progress("mise_en_forme_python")
        provider, used_model = bulletin_markdown.ENGINE_NAME, bulletin_markdown.ENGINE_VERSION
        try:
            markdown = bulletin_markdown.format_bulletin_text(text)
            if markdown.count("\n|---") == 0:
                raise BulletinSyncError("Aucun tableau reconnu dans le texte de ce bulletin")
        except Exception as exc:
            db.save_bulletin_markdown(bulletin_id, None, provider, used_model, "failed", str(exc)[:2000])
            raise BulletinSyncError(str(exc)) from exc
    else:
        if on_progress:
            on_progress("mise_en_forme_ia")
        provider, used_model = "gemini", model or ai_client.DEFAULT_MODEL
        try:
            markdown = ai_client.format_bulletin_markdown(text, model=model)
        except ai_client.AiClientError as exc:
            db.save_bulletin_markdown(bulletin_id, None, provider, used_model, "failed", str(exc)[:2000])
            raise BulletinSyncError(str(exc)) from exc

    db.save_bulletin_markdown(bulletin_id, markdown, provider, used_model, "success", None)

    md_filename = f"{bulletin['publish_date']}_{bulletin_id}.md"
    md_path = STORAGE_MD / md_filename
    md_path.write_text(markdown, encoding="utf-8")

    return {
        "bulletin_id": bulletin_id,
        "engine": engine,
        "tables": markdown.count("\n|---"),
        "publish_date": str(bulletin["publish_date"]),
        "char_count": len(text),
        "markdown_char_count": len(markdown),
        "markdown_file": str(md_path),
    }
