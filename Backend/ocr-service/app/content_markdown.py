"""
Formatage markdown via IA pour les rapports d'entreprise, les annonces
émetteurs et les documents complémentaires — même principe que
app/bulletins.py pour les Bulletins Officiels de la Cote, mais le texte est
ici déjà extrait : ces 3 pipelines n'ont ni téléchargement ni OCR à faire,
juste relire extracted_text et réécrire formatted_markdown.

Prompts traduits tels quels depuis les services PHP correspondants, pour un
résultat identique en qualité :
  - class/ReportMarkdownFormatterService.php
  - class/AnnouncementMarkdownFormatterService.php
  - class/CompanyDocumentMarkdownFormatterService.php

Le traitement par lot tourne EN PARALLÈLE (ThreadPoolExecutor), contrairement
au lot séquentiel des bulletins : ces documents sont individuellement plus
courts qu'un bulletin complet, le risque de heurter un quota Gemini en
envoyant quelques requêtes à la fois est plus faible.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Callable

from . import ai_client, db

DEFAULT_PROVIDER = "gemini"


class ContentMarkdownError(RuntimeError):
    pass


def _model_or_default(model: str | None) -> str:
    return model or ai_client.DEFAULT_MODEL


# ---------------------------------------------------------------------------
# Rapports d'entreprise
# ---------------------------------------------------------------------------

REPORT_PROMPT = """Tu reçois le texte brut extrait d'un PDF de rapport financier d'une société
cotée à la BRVM (extraction pdftotext : les colonnes des tableaux originaux
sont parfois entremêlées). Restructure-le entièrement en un document
Markdown propre, avec de vrais tableaux Markdown, en suivant cette
organisation (adapte les sections à ce qui est réellement présent dans le
texte — omets une section si l'information correspondante n'existe pas dans
le texte source, mais n'en invente aucune) :

- Titre avec le nom de la société ({company_label}) et le rapport concerné ({report_label}).
- Compte de résultat (produits/charges, résultat d'exploitation, résultat net...) — tableau avec toutes les lignes disponibles, comparatif N / N-1 (et années antérieures si présentes) en colonnes.
- Bilan — actif puis passif, tableau avec toutes les lignes disponibles, comparatif N / N-1.
- Tableau des flux de trésorerie si présent, avec toutes les lignes.
- Notes annexes chiffrées (dettes, immobilisations, provisions, effectifs, engagements...) sous forme de tableaux si le texte les présente déjà sous forme de tableau.
- Ratios ou indicateurs clés si mentionnés (tableau Indicateur | Valeur).
- Rapport du commissaire aux comptes / gouvernance si présent (texte, pas un tableau).
- Toute autre information structurée présente dans le texte source.

RÈGLES IMPÉRATIVES :
- Reproduis TOUTES les lignes de données présentes dans le texte source pour chaque tableau — ne résume pas, ne tronque pas, n'omets aucune ligne (même si un tableau contient des dizaines de lignes).
- N'invente AUCUNE donnée : si une valeur est illisible ou absente dans le texte source, mets "—".
- Utilise le format markdown table standard (| colonne | ... | avec une ligne de séparation |---|---|...).
- Le résultat va dans le champ JSON "markdown" ci-dessous — pas de texte avant/après ce document, pas de balises de code (```) autour de l'ensemble du document.

Texte source :
{source_text}
"""

MAX_REPORT_CHARS = 500_000


def format_report_markdown(report_id: int, model: str | None = None) -> dict:
    row = db.get_report_content(report_id)
    if not row:
        raise ContentMarkdownError(f"Rapport {report_id} introuvable")

    raw_text = row.get("extracted_text")
    model = _model_or_default(model)
    if not raw_text:
        db.save_report_markdown(report_id, None, DEFAULT_PROVIDER, model, "failed", "Aucun texte extrait pour ce rapport")
        raise ContentMarkdownError("Aucun texte extrait pour ce rapport")

    truncated = raw_text if len(raw_text) <= MAX_REPORT_CHARS else raw_text[:MAX_REPORT_CHARS] + "\n\n[...texte tronqué...]"
    company_label = f"{row['symbol']} - {row['name']}" if row.get("symbol") else "entreprise inconnue"
    report_label = f"{row.get('report_type') or 'rapport'} publié le {row.get('publish_date') or 'date inconnue'}"
    prompt = REPORT_PROMPT.format(company_label=company_label, report_label=report_label, source_text=truncated)

    try:
        markdown = ai_client.format_markdown_from_prompt(prompt, model=model)
    except ai_client.AiClientError as exc:
        db.save_report_markdown(report_id, None, DEFAULT_PROVIDER, model, "failed", str(exc)[:2000])
        raise ContentMarkdownError(str(exc)) from exc

    db.save_report_markdown(report_id, markdown, DEFAULT_PROVIDER, model, "success", None)
    return {"id": report_id, "markdown_char_count": len(markdown)}


# ---------------------------------------------------------------------------
# Annonces émetteurs
# ---------------------------------------------------------------------------

ANNOUNCEMENT_PROMPT = """Tu reçois le texte brut extrait d'un PDF d'annonce publiée sur le site de
la BRVM (Bourse Régionale des Valeurs Mobilières) : avis de convocation
d'assemblée générale, projet de résolutions, notation financière, avis de
paiement de dividende, communiqué d'émetteur, franchissement de seuil,
avis du marché ou publication économique. L'extraction pdftotext peut
avoir entremêlé la mise en page.

Restructure-le entièrement en un document Markdown propre et fidèle :
- Titre principal reprenant l'objet exact et l'émetteur/l'entité concernée.
- Métadonnées en tête si présentes dans le texte (date, référence/numéro
  d'avis, entité émettrice).
- Le corps intégral du document, restructuré en sections avec titres — si
  le document contient des listes (ordres du jour, résolutions), rends-les
  en listes Markdown ; s'il contient des tableaux (calendriers, montants,
  notations), rends-les en vrais tableaux Markdown.
- Reproduis TOUT le contenu textuel significatif — ne résume pas, ne
  tronque pas. Les mentions purement décoratives (en-têtes/pieds de page
  répétés) peuvent être omises.

RÈGLES IMPÉRATIVES :
- N'invente AUCUNE donnée : si une valeur est illisible dans le texte
  source, mets "—".
- Le résultat va dans le champ JSON "markdown" — pas de texte avant/après,
  pas de balises de code (```) autour de l'ensemble du document.

Texte source :
{source_text}
"""

MAX_ANNOUNCEMENT_CHARS = 300_000


def format_announcement_markdown(announcement_id: int, model: str | None = None) -> dict:
    row = db.get_announcement_content(announcement_id)
    if not row:
        raise ContentMarkdownError(f"Annonce {announcement_id} introuvable")

    raw_text = row.get("extracted_text")
    model = _model_or_default(model)
    if not raw_text:
        db.save_announcement_markdown(announcement_id, None, DEFAULT_PROVIDER, model, "failed", "Aucun texte extrait pour cette annonce")
        raise ContentMarkdownError("Aucun texte extrait pour cette annonce")

    truncated = raw_text if len(raw_text) <= MAX_ANNOUNCEMENT_CHARS else raw_text[:MAX_ANNOUNCEMENT_CHARS] + "\n\n[...texte tronqué...]"
    prompt = ANNOUNCEMENT_PROMPT.format(source_text=truncated)

    try:
        markdown = ai_client.format_markdown_from_prompt(prompt, model=model)
    except ai_client.AiClientError as exc:
        db.save_announcement_markdown(announcement_id, None, DEFAULT_PROVIDER, model, "failed", str(exc)[:2000])
        raise ContentMarkdownError(str(exc)) from exc

    db.save_announcement_markdown(announcement_id, markdown, DEFAULT_PROVIDER, model, "success", None)
    return {"id": announcement_id, "markdown_char_count": len(markdown)}


# ---------------------------------------------------------------------------
# Documents d'entreprise (upload manuel)
# ---------------------------------------------------------------------------

DOCUMENT_PROMPT = """Tu reçois le texte brut extrait d'un PDF ajouté manuellement comme ressource
complémentaire pour une société cotée à la BRVM (extraction pdftotext : les
colonnes des tableaux originaux sont parfois entremêlées). Ce document peut
être de nature variée (rapport détaillé publié sur le site de l'entreprise,
présentation investisseurs, communiqué...) — adapte-toi à son contenu réel.
Restructure-le entièrement en un document Markdown propre, avec de vrais
tableaux Markdown pour toute donnée chiffrée tabulaire, en suivant cette
organisation générale (adapte les sections à ce qui est réellement présent
dans le texte — omets une section si l'information correspondante n'existe
pas dans le texte source, mais n'en invente aucune) :

- Titre avec le nom de la société ({company_label}) et le document concerné ({document_label}).
- Toute donnée financière chiffrée (compte de résultat, bilan, flux de trésorerie, ratios...) sous forme de tableaux Markdown, comparatif dans le temps si présent.
- Points clés / synthèse si le document en contient une.
- Toute autre information structurée présente dans le texte source (narratif conservé en texte, pas en tableau).

RÈGLES IMPÉRATIVES :
- Reproduis TOUTES les lignes de données présentes dans le texte source pour chaque tableau — ne résume pas, ne tronque pas, n'omets aucune ligne.
- N'invente AUCUNE donnée : si une valeur est illisible ou absente dans le texte source, mets "—".
- Utilise le format markdown table standard (| colonne | ... | avec une ligne de séparation |---|---|...).
- Le résultat va dans le champ JSON "markdown" ci-dessous — pas de texte avant/après ce document, pas de balises de code (```) autour de l'ensemble du document.

Texte source :
{source_text}
"""

MAX_DOCUMENT_CHARS = 500_000


def format_document_markdown(document_id: int, model: str | None = None) -> dict:
    row = db.get_document_content(document_id)
    if not row:
        raise ContentMarkdownError(f"Document {document_id} introuvable")

    raw_text = row.get("extracted_text")
    model = _model_or_default(model)
    if not raw_text:
        db.save_document_markdown(document_id, None, DEFAULT_PROVIDER, model, "failed", "Aucun texte extrait pour ce document")
        raise ContentMarkdownError("Aucun texte extrait pour ce document")

    truncated = raw_text if len(raw_text) <= MAX_DOCUMENT_CHARS else raw_text[:MAX_DOCUMENT_CHARS] + "\n\n[...texte tronqué...]"
    company_label = f"{row['symbol']} - {row['name']}" if row.get("symbol") else "entreprise inconnue"
    document_label = row.get("title") or "document"
    prompt = DOCUMENT_PROMPT.format(company_label=company_label, document_label=document_label, source_text=truncated)

    try:
        markdown = ai_client.format_markdown_from_prompt(prompt, model=model)
    except ai_client.AiClientError as exc:
        db.save_document_markdown(document_id, None, DEFAULT_PROVIDER, model, "failed", str(exc)[:2000])
        raise ContentMarkdownError(str(exc)) from exc

    db.save_document_markdown(document_id, markdown, DEFAULT_PROVIDER, model, "success", None)
    return {"id": document_id, "markdown_char_count": len(markdown)}


# ---------------------------------------------------------------------------
# Registre + traitement par lot parallèle
# ---------------------------------------------------------------------------

FORMATTERS: dict[str, tuple[Callable[[int, str | None], dict], Callable[[int], list[dict]]]] = {
    "reports": (format_report_markdown, db.list_report_markdown_candidates),
    "announcements": (format_announcement_markdown, db.list_announcement_markdown_candidates),
    "documents": (format_document_markdown, db.list_document_markdown_candidates),
}


def run_batch(content_type: str, ids: list[int], model: str | None, max_workers: int = 4,
             on_item_done: Callable[[int, int], None] | None = None) -> list[dict]:
    """
    Traite plusieurs items EN PARALLÈLE (contrairement au lot séquentiel des
    bulletins) : quelques appels Gemini à la fois, bornés par max_workers
    pour ne pas heurter un éventuel quota de débit.
    """
    formatter, _ = FORMATTERS[content_type]
    results: list[dict] = []

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = {pool.submit(formatter, item_id, model): item_id for item_id in ids}
        for future in as_completed(futures):
            item_id = futures[future]
            try:
                result = future.result()
                results.append({"id": item_id, "status": "ok", **result})
            except Exception as exc:
                results.append({"id": item_id, "status": "echec", "error": str(exc)[:300]})
            if on_item_done:
                on_item_done(len(results), len(ids))

    return results
