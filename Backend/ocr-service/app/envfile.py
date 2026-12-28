"""
Lecture du `.env` du backend PHP (Backend/brvm-api/.env) — source unique des
identifiants (base de données, clés IA) pour ne rien dupliquer ni laisser de
mot de passe en dur dans ce dossier. Partagé par db.py et ai_client.py.
"""

from __future__ import annotations

import os
from pathlib import Path

_ENV_PATH = Path(__file__).resolve().parents[2] / "brvm-api" / ".env"


def env_file_values() -> dict:
    values: dict[str, str] = {}
    if not _ENV_PATH.exists():
        return values
    for raw in _ENV_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def get_env(name: str, default: str | None = None) -> str | None:
    """Variable d'environnement réelle en priorité, sinon valeur du .env (même ordre que config.php)."""
    return os.environ.get(name) or env_file_values().get(name) or default
