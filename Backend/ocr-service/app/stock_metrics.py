"""
PER et rendement net officiels BRVM, SANS IA — pendant de
BulletinStockMetricsService.php (extraction IA) pour les mêmes colonnes
(bulletin_stock_metrics, market_bulletin_contents.stock_metrics_*), lues
directement dans le texte du bulletin par les règles de app/bulletin_markdown.py
(voir extract_stock_metrics) plutôt que par un modèle.

Avantage sur la voie IA : immédiat (pas d'appel réseau), gratuit, et toujours
le même résultat pour le même texte — en échange d'un tableau mal imprimé qui
donne une ligne en moins plutôt qu'une valeur inventée.
"""

from __future__ import annotations

from . import bulletin_markdown, db

ENGINE_NAME = "python"
ENGINE_VERSION = bulletin_markdown.ENGINE_VERSION


class StockMetricsError(Exception):
    pass


def sync_stock_metrics(bulletin_id: int, force_refresh: bool = False) -> dict:
    bulletin = db.get_bulletin(bulletin_id)
    if not bulletin:
        raise StockMetricsError(f"Bulletin non trouvé (id={bulletin_id})")

    status = db.get_bulletin_stock_metrics_status(bulletin_id)
    if not force_refresh and status and status.get("stock_metrics_status") == "success":
        return _result(bulletin, status, cached=True)

    text = bulletin.get("extracted_text")
    if not text:
        raise StockMetricsError(
            "Le texte de ce bulletin n'a pas encore été extrait. "
            "Utilise le bouton 'Traiter' avant de l'extraire."
        )

    try:
        rows = bulletin_markdown.extract_stock_metrics(text)
    except Exception as exc:  # défensif : une page inhabituelle ne doit pas planter le service
        db.save_bulletin_stock_metrics_error(bulletin_id, ENGINE_NAME, ENGINE_VERSION, str(exc))
        raise StockMetricsError(f"Lecture du tableau par valeur impossible : {exc}") from exc

    if not rows:
        error = "Aucune ligne du tableau par valeur reconnue dans ce bulletin."
        db.save_bulletin_stock_metrics_error(bulletin_id, ENGINE_NAME, ENGINE_VERSION, error)
        raise StockMetricsError(error)

    db.save_bulletin_stock_metrics(bulletin_id, bulletin["publish_date"], rows, ENGINE_NAME, ENGINE_VERSION)
    status = db.get_bulletin_stock_metrics_status(bulletin_id)
    return _result(bulletin, status, cached=False)


def _result(bulletin: dict, status: dict | None, cached: bool) -> dict:
    return {
        "bulletin": {
            "id": bulletin["id"],
            "title": bulletin["title"],
            "publish_date": str(bulletin["publish_date"]),
        },
        "status": status.get("stock_metrics_status") if status else None,
        "error_message": status.get("stock_metrics_error") if status else None,
        "provider": status.get("stock_metrics_provider") if status else None,
        "model": status.get("stock_metrics_model") if status else None,
        "metrics": db.get_bulletin_stock_metrics(bulletin["id"]),
        "cached": cached,
        "updated_at": str(status["stock_metrics_updated_at"]) if status and status.get("stock_metrics_updated_at") else None,
    }
