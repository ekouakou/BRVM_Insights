"""
Accès à la base MySQL de BRVM Insights, en lecture des rapports et en
écriture du texte extrait — les mêmes tables que le backend PHP
(company_reports / company_report_contents).

Le connecteur mysql-connector-python est OPTIONNEL : sans lui, le service
fonctionne parfaitement en mode « fichier joint » (on envoie un PDF, on
récupère texte et markdown). Seules les routes qui lisent ou réécrivent un
rapport de la base sont alors indisponibles, et elles le disent clairement
plutôt que d'échouer avec une erreur d'import.
"""

from __future__ import annotations

from . import envfile

try:
    import mysql.connector  # type: ignore

    DRIVER_AVAILABLE = True
    DRIVER_ERROR = None
except Exception as exc:  # pragma: no cover - dépend de l'installation
    DRIVER_AVAILABLE = False
    DRIVER_ERROR = str(exc)


def config() -> dict:
    def pick(name: str, default: str) -> str:
        return envfile.get_env(name, default)

    return {
        "host": pick("DB_HOST", "localhost"),
        "port": int(pick("DB_PORT", "3306")),
        "database": pick("DB_NAME", "brvm_trading_app"),
        "user": pick("DB_USER", "root"),
        "password": pick("DB_PASSWORD", "root"),
    }


def connect():
    if not DRIVER_AVAILABLE:
        raise RuntimeError(
            "Le connecteur MySQL n'est pas installé : pip install mysql-connector-python. "
            f"Détail : {DRIVER_ERROR}"
        )
    cfg = config()
    return mysql.connector.connect(charset="utf8mb4", use_unicode=True, **cfg)


def ping() -> dict:
    """Diagnostic de connexion, exposé par /health."""
    if not DRIVER_AVAILABLE:
        return {"available": False, "reason": "mysql-connector-python non installé"}
    try:
        conn = connect()
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM company_reports")
        (count,) = cur.fetchone()
        cur.close()
        conn.close()
        return {"available": True, "reports": int(count), "database": config()["database"]}
    except Exception as exc:
        return {"available": False, "reason": str(exc)[:300]}


def get_report(report_id: int) -> dict | None:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT r.id, r.title, r.local_path, r.file_url, r.text_extracted,
               r.extraction_method, c.char_count, c.markdown_status
        FROM company_reports r
        LEFT JOIN company_report_contents c ON c.report_id = r.id
        WHERE r.id = %s
        """,
        (report_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    return row


def list_candidates(max_chars: int = 500, limit: int = 100) -> list[dict]:
    """
    Rapports à re-traiter en OCR : ceux dont l'extraction classique n'a rien
    donné (aucun contenu) ou presque rien (texte anormalement court, signe
    d'un PDF scanné). Le fichier doit être présent sur le disque.
    """
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT r.id, r.title, r.local_path, c.char_count
        FROM company_reports r
        LEFT JOIN company_report_contents c ON c.report_id = r.id
        WHERE r.local_path IS NOT NULL
          AND (c.report_id IS NULL OR c.char_count IS NULL OR c.char_count < %s)
        ORDER BY c.char_count IS NULL DESC, c.char_count ASC, r.id
        LIMIT %s
        """,
        (max_chars, limit),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


def save_extraction(report_id: int, text: str, markdown: str | None) -> None:
    """
    Écrit le résultat OCR dans les mêmes colonnes que le pipeline PHP, pour
    que les écrans existants (consultation, analyse IA) en profitent sans
    aucune modification. `extraction_method` passe à 'ocr' : c'est la seule
    trace qui distingue ensuite un texte lu par OCR d'un texte natif.
    """
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO company_report_contents (report_id, extracted_text, char_count, formatted_markdown,
                                             markdown_status, markdown_provider, markdown_model)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
            extracted_text = VALUES(extracted_text),
            char_count = VALUES(char_count),
            formatted_markdown = COALESCE(VALUES(formatted_markdown), formatted_markdown),
            markdown_status = VALUES(markdown_status),
            markdown_provider = VALUES(markdown_provider),
            markdown_model = VALUES(markdown_model)
        """,
        (
            report_id,
            text,
            len(text),
            markdown,
            "success" if markdown else None,
            "ocr" if markdown else None,
            "tesseract" if markdown else None,
        ),
    )
    cur.execute(
        """
        UPDATE company_reports
        SET text_extracted = 1, extraction_method = 'ocr', extraction_error = NULL
        WHERE id = %s
        """,
        (report_id,),
    )
    conn.commit()
    cur.close()
    conn.close()


# ---------------------------------------------------------------------------
# Bulletins Officiels de la Cote (market_bulletins / market_bulletin_contents)
#
# Même tables que api_bulletins.php : un bulletin inséré ou mis à jour ici
# est immédiatement visible dans l'admin PHP existant, sans rien à
# synchroniser en plus.
# ---------------------------------------------------------------------------

def register_bulletin(publish_date: str, title: str, file_url: str) -> int:
    """
    Enregistre un bulletin (découverte web ou ré-inscription d'un PDF déjà
    présent sur le disque) — idempotent sur publish_date : un bulletin déjà
    connu n'est pas dupliqué, son id existant est renvoyé tel quel.
    """
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO market_bulletins (publish_date, title, file_url)
        VALUES (%s, %s, %s)
        ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)
        """,
        (publish_date, title, file_url),
    )
    bulletin_id = cur.lastrowid
    conn.commit()
    cur.close()
    conn.close()
    return int(bulletin_id)


def set_bulletin_local_file(bulletin_id: int, local_path: str, file_size: int, file_hash: str) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE market_bulletins
        SET local_path = %s, file_size = %s, file_hash = %s, downloaded_at = NOW()
        WHERE id = %s
        """,
        (local_path, file_size, file_hash, bulletin_id),
    )
    conn.commit()
    cur.close()
    conn.close()


def get_bulletin(bulletin_id: int) -> dict | None:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT b.id, b.publish_date, b.title, b.file_url, b.local_path,
               b.text_extracted, b.extraction_method,
               c.extracted_text, c.formatted_markdown, c.markdown_status
        FROM market_bulletins b
        LEFT JOIN market_bulletin_contents c ON c.bulletin_id = b.id
        WHERE b.id = %s
        """,
        (bulletin_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    return row


def list_known_bulletin_urls() -> set:
    """Pour la découverte : éviter de ré-insérer un bulletin déjà connu."""
    conn = connect()
    cur = conn.cursor()
    cur.execute("SELECT file_url FROM market_bulletins")
    urls = {row[0] for row in cur.fetchall()}
    cur.close()
    conn.close()
    return urls


def list_bulletin_candidates(limit: int = 100) -> list[dict]:
    """
    Bulletins dont le markdown formaté n'existe pas encore (jamais tenté, ou
    en échec) — ce sont eux que /bulletins/sync-batch reprendra.
    """
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT b.id, b.publish_date, b.title, b.file_url, b.local_path,
               b.text_extracted, c.markdown_status
        FROM market_bulletins b
        LEFT JOIN market_bulletin_contents c ON c.bulletin_id = b.id
        WHERE c.bulletin_id IS NULL OR c.markdown_status IS NULL OR c.markdown_status = 'failed'
        ORDER BY b.publish_date DESC
        LIMIT %s
        """,
        (limit,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


def list_bulletin_ids(only_missing: bool = True, limit: int | None = None, publish_date: str | None = None) -> list[int]:
    """
    Bulletins à mettre en forme, du plus récent au plus ancien. only_missing :
    seulement ceux qui n'ont pas encore de markdown réussi (un markdown fait
    par l'IA n'est donc pas écrasé, sauf demande explicite).
    """
    conn = connect()
    cur = conn.cursor()
    sql = "SELECT b.id FROM market_bulletins b LEFT JOIN market_bulletin_contents c ON c.bulletin_id = b.id WHERE 1 = 1"
    params: list = []
    if only_missing:
        sql += " AND (c.bulletin_id IS NULL OR c.markdown_status IS NULL OR c.markdown_status <> 'success')"
    if publish_date:
        sql += " AND b.publish_date = %s"
        params.append(publish_date)
    sql += " ORDER BY b.publish_date DESC"
    if limit:
        sql += " LIMIT %s"
        params.append(int(limit))
    cur.execute(sql, tuple(params))
    ids = [int(row[0]) for row in cur.fetchall()]
    cur.close()
    conn.close()
    return ids


def save_bulletin_extraction(bulletin_id: int, text: str, method: str) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO market_bulletin_contents (bulletin_id, extracted_text, char_count)
        VALUES (%s, %s, %s)
        ON DUPLICATE KEY UPDATE extracted_text = VALUES(extracted_text), char_count = VALUES(char_count)
        """,
        (bulletin_id, text, len(text)),
    )
    cur.execute(
        "UPDATE market_bulletins SET text_extracted = 1, extraction_method = %s, extraction_error = NULL WHERE id = %s",
        (method, bulletin_id),
    )
    conn.commit()
    cur.close()
    conn.close()


def save_bulletin_extraction_error(bulletin_id: int, error: str) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        "UPDATE market_bulletins SET extraction_error = %s WHERE id = %s",
        (error[:1000], bulletin_id),
    )
    conn.commit()
    cur.close()
    conn.close()


def save_bulletin_markdown(bulletin_id: int, markdown: str | None, provider: str, model: str,
                           status: str, error: str | None) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO market_bulletin_contents
            (bulletin_id, formatted_markdown, markdown_status, markdown_error, markdown_provider, markdown_model, markdown_updated_at)
        VALUES (%s, %s, %s, %s, %s, %s, NOW())
        ON DUPLICATE KEY UPDATE
            formatted_markdown = VALUES(formatted_markdown),
            markdown_status = VALUES(markdown_status),
            markdown_error = VALUES(markdown_error),
            markdown_provider = VALUES(markdown_provider),
            markdown_model = VALUES(markdown_model),
            markdown_updated_at = VALUES(markdown_updated_at)
        """,
        (bulletin_id, markdown, status, error, provider, model),
    )
    conn.commit()
    cur.close()
    conn.close()


# ---------------------------------------------------------------------------
# PER et rendement net sans IA (voir app/stock_metrics.py) — mêmes tables que
# BulletinStockMetricsService.php côté PHP (extraction par IA), pour que la
# donnée soit identique quel que soit le moteur qui l'a produite.
# ---------------------------------------------------------------------------

def get_bulletin_stock_metrics_status(bulletin_id: int) -> dict | None:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        "SELECT stock_metrics_status, stock_metrics_error, stock_metrics_provider, "
        "stock_metrics_model, stock_metrics_updated_at, bulletin_id "
        "FROM market_bulletin_contents WHERE bulletin_id = %s",
        (bulletin_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    return row


def list_active_company_ids_by_symbol() -> dict:
    conn = connect()
    cur = conn.cursor()
    cur.execute("SELECT id, symbol FROM companies WHERE active = 1")
    by_symbol = {str(symbol).strip().upper(): int(company_id) for company_id, symbol in cur.fetchall()}
    cur.close()
    conn.close()
    return by_symbol


def save_bulletin_stock_metrics(bulletin_id: int, publish_date: str, rows: list[dict],
                                 provider: str, model: str) -> None:
    """
    Réextraction = source de vérité : repart de zéro pour ce bulletin plutôt
    que d'accumuler des doublons à chaque relance (même choix que le pendant
    PHP, BulletinStockMetricsService::extract()).
    """
    by_symbol = list_active_company_ids_by_symbol()
    conn = connect()
    cur = conn.cursor()
    cur.execute("DELETE FROM bulletin_stock_metrics WHERE bulletin_id = %s", (bulletin_id,))
    for row in rows:
        symbol = row["symbol"]
        cur.execute(
            """
            INSERT INTO bulletin_stock_metrics
                (bulletin_id, publish_date, company_id, symbol_raw, company_name_raw,
                 close_price, per, yield_net_percent)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (bulletin_id, publish_date, by_symbol.get(symbol), symbol, row.get("company_name"),
             row.get("close_price"), row.get("per"), row.get("yield_net_percent")),
        )
    cur.execute(
        """
        INSERT INTO market_bulletin_contents
            (bulletin_id, stock_metrics_status, stock_metrics_error, stock_metrics_provider,
             stock_metrics_model, stock_metrics_updated_at)
        VALUES (%s, 'success', NULL, %s, %s, NOW())
        ON DUPLICATE KEY UPDATE
            stock_metrics_status = VALUES(stock_metrics_status),
            stock_metrics_error = VALUES(stock_metrics_error),
            stock_metrics_provider = VALUES(stock_metrics_provider),
            stock_metrics_model = VALUES(stock_metrics_model),
            stock_metrics_updated_at = VALUES(stock_metrics_updated_at)
        """,
        (bulletin_id, provider, model),
    )
    conn.commit()
    cur.close()
    conn.close()


def save_bulletin_stock_metrics_error(bulletin_id: int, provider: str, model: str, error: str) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO market_bulletin_contents
            (bulletin_id, stock_metrics_status, stock_metrics_error, stock_metrics_provider,
             stock_metrics_model, stock_metrics_updated_at)
        VALUES (%s, 'error', %s, %s, %s, NOW())
        ON DUPLICATE KEY UPDATE
            stock_metrics_status = VALUES(stock_metrics_status),
            stock_metrics_error = VALUES(stock_metrics_error),
            stock_metrics_provider = VALUES(stock_metrics_provider),
            stock_metrics_model = VALUES(stock_metrics_model),
            stock_metrics_updated_at = VALUES(stock_metrics_updated_at)
        """,
        (bulletin_id, error[:1000], provider, model),
    )
    conn.commit()
    cur.close()
    conn.close()


def get_bulletin_stock_metrics(bulletin_id: int) -> list[dict]:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT m.*, c.symbol AS company_symbol, c.name AS company_name
        FROM bulletin_stock_metrics m
        LEFT JOIN companies c ON c.id = m.company_id
        WHERE m.bulletin_id = %s
        ORDER BY m.symbol_raw ASC
        """,
        (bulletin_id,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


# ---------------------------------------------------------------------------
# Formatage markdown IA : rapports, annonces émetteurs, documents d'entreprise
# (voir app/content_markdown.py). Même principe que les bulletins ci-dessus,
# mais le texte est déjà extrait — ces 3 pipelines n'ont ni téléchargement ni
# OCR à faire, juste relire extracted_text et réécrire formatted_markdown.
# ---------------------------------------------------------------------------

def get_report_content(report_id: int) -> dict | None:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT r.id, r.report_type, r.publish_date, co.symbol, co.name,
               c.extracted_text, c.markdown_status
        FROM company_reports r
        LEFT JOIN companies co ON co.id = r.company_id
        LEFT JOIN company_report_contents c ON c.report_id = r.id
        WHERE r.id = %s
        """,
        (report_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    return row


def list_report_markdown_candidates(limit: int = 50) -> list[dict]:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT r.id, r.report_type, r.publish_date, co.symbol, co.name,
               c.char_count, c.markdown_status
        FROM company_reports r
        JOIN company_report_contents c ON c.report_id = r.id
        LEFT JOIN companies co ON co.id = r.company_id
        WHERE c.extracted_text IS NOT NULL AND c.extracted_text != ''
          AND (c.markdown_status IS NULL OR c.markdown_status = 'failed')
        ORDER BY r.publish_date DESC
        LIMIT %s
        """,
        (limit,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


def save_report_markdown(report_id: int, markdown: str | None, provider: str, model: str,
                         status: str, error: str | None) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE company_report_contents
        SET formatted_markdown = %s, markdown_status = %s, markdown_error = %s,
            markdown_provider = %s, markdown_model = %s, markdown_updated_at = NOW()
        WHERE report_id = %s
        """,
        (markdown, status, error, provider, model, report_id),
    )
    conn.commit()
    cur.close()
    conn.close()


def get_announcement_content(announcement_id: int) -> dict | None:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT a.id, a.title, a.announcement_type, a.publish_date,
               c.extracted_text, c.markdown_status
        FROM issuer_announcements a
        LEFT JOIN issuer_announcement_contents c ON c.announcement_id = a.id
        WHERE a.id = %s
        """,
        (announcement_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    return row


def list_announcement_markdown_candidates(limit: int = 50) -> list[dict]:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT a.id, a.title, a.announcement_type, a.publish_date, c.char_count, c.markdown_status
        FROM issuer_announcements a
        JOIN issuer_announcement_contents c ON c.announcement_id = a.id
        WHERE c.extracted_text IS NOT NULL AND c.extracted_text != ''
          AND (c.markdown_status IS NULL OR c.markdown_status = 'failed')
        ORDER BY a.publish_date DESC
        LIMIT %s
        """,
        (limit,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


def save_announcement_markdown(announcement_id: int, markdown: str | None, provider: str, model: str,
                               status: str, error: str | None) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE issuer_announcement_contents
        SET formatted_markdown = %s, markdown_status = %s, markdown_error = %s,
            markdown_provider = %s, markdown_model = %s, markdown_updated_at = NOW()
        WHERE announcement_id = %s
        """,
        (markdown, status, error, provider, model, announcement_id),
    )
    conn.commit()
    cur.close()
    conn.close()


def get_document_content(document_id: int) -> dict | None:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT d.id, d.title, co.symbol, co.name,
               c.extracted_text, c.markdown_status
        FROM company_documents d
        LEFT JOIN companies co ON co.id = d.company_id
        LEFT JOIN company_document_contents c ON c.document_id = d.id
        WHERE d.id = %s
        """,
        (document_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    return row


def list_document_markdown_candidates(limit: int = 50) -> list[dict]:
    conn = connect()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        """
        SELECT d.id, d.title, co.symbol, co.name, c.char_count, c.markdown_status
        FROM company_documents d
        JOIN company_document_contents c ON c.document_id = d.id
        LEFT JOIN companies co ON co.id = d.company_id
        WHERE c.extracted_text IS NOT NULL AND c.extracted_text != ''
          AND (c.markdown_status IS NULL OR c.markdown_status = 'failed')
        ORDER BY d.id DESC
        LIMIT %s
        """,
        (limit,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return rows


def save_document_markdown(document_id: int, markdown: str | None, provider: str, model: str,
                           status: str, error: str | None) -> None:
    conn = connect()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE company_document_contents
        SET formatted_markdown = %s, markdown_status = %s, markdown_error = %s,
            markdown_provider = %s, markdown_model = %s, markdown_updated_at = NOW()
        WHERE document_id = %s
        """,
        (markdown, status, error, provider, model, document_id),
    )
    conn.commit()
    cur.close()
    conn.close()
