"""
Client HTTP minimal pour l'API Gemini — réplique de class/GeminiClient.php
(même endpoint, même mode JSON forcé) pour que la restructuration en
markdown d'un bulletin donne un résultat de qualité identique, que le script
déclencheur soit cette API Python ou le PHP existant.
"""

from __future__ import annotations

import json

import requests

from . import envfile

API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_MODEL = "gemini-flash-lite-latest"
TIMEOUT_SECONDS = 280  # un bulletin complet (~150k caractères) prend couramment ~2 minutes


class AiClientError(RuntimeError):
    pass


def _api_key() -> str:
    key = envfile.get_env("GEMINI_API_KEY")
    if not key:
        raise AiClientError(
            "GEMINI_API_KEY absente de Backend/brvm-api/.env — "
            "renseigne-la (https://aistudio.google.com/apikey) avant de lancer la synchro des bulletins."
        )
    return key


def generate_json(prompt: str, model: str | None = None, timeout_seconds: int = TIMEOUT_SECONDS) -> dict:
    """
    Envoie un prompt à Gemini en mode JSON forcé (responseMimeType) et
    renvoie le JSON déjà décodé. Lève AiClientError avec un message
    exploitable en cas d'échec (réseau, HTTP, contenu bloqué, JSON invalide).
    """
    model = model or DEFAULT_MODEL
    url = f"{API_BASE}/{model}:generateContent?key={_api_key()}"

    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
    }

    try:
        response = requests.post(url, json=body, timeout=timeout_seconds)
    except requests.RequestException as exc:
        raise AiClientError(f"Erreur réseau vers Gemini: {exc}") from exc

    if response.status_code != 200:
        message = _extract_error_message(response.text) or f"HTTP {response.status_code}"
        raise AiClientError(f"Erreur Gemini ({response.status_code}): {message}")

    decoded = response.json()
    candidates = decoded.get("candidates") or []
    text = None
    if candidates:
        parts = candidates[0].get("content", {}).get("parts") or []
        if parts:
            text = parts[0].get("text")

    if text is None:
        block_reason = decoded.get("promptFeedback", {}).get("blockReason")
        message = f"Réponse bloquée par Gemini ({block_reason})" if block_reason else "Réponse Gemini vide/inattendue"
        raise AiClientError(message)

    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise AiClientError(f"Réponse Gemini non conforme au format JSON attendu: {exc}") from exc


def _extract_error_message(response_text: str) -> str | None:
    try:
        decoded = json.loads(response_text)
        return decoded.get("error", {}).get("message")
    except Exception:
        return None


# Prompt identique à BulletinMarkdownFormatterService::buildPrompt() (PHP) —
# même texte source, même sortie attendue, pour que le markdown produit soit
# indiscernable de celui du pipeline PHP existant.
BULLETIN_PROMPT_TEMPLATE = """Tu reçois le texte brut extrait d'un PDF de Bulletin Officiel de la Cote
(BOC) de la BRVM (extraction pdftotext : les colonnes du tableau original
sont parfois entremêlées). Restructure-le entièrement en un document
Markdown propre, avec de vrais tableaux Markdown, en suivant cette
organisation (adapte les sections à ce qui est réellement présent dans le
texte — omets une section si l'information correspondante n'existe pas
dans le texte source, mais n'en invente aucune) :

- Titre avec le numéro de bulletin et la date complète.
- Indices BRVM (tableau : Indice | Niveau | Variation jour | Variation annuelle).
- Statistiques du marché, actions puis obligations (tableau : Indicateur | Niveau | Évol. jour).
- Plus fortes hausses / plus fortes baisses (tableau : Titre | Cours | Evol. jour | Evol. annuelle).
- Indices par compartiment, sectoriels, total return si présents (tableau : ... | Nb sociétés | Valeur | Evol. jour | Evol. annuelle | Volume | Valeur (FCFA) | PER moyen).
- Indicateurs du marché (PER moyen, rendement, nombre de sociétés cotées, etc.).
- Actions par compartiment : un tableau complet PAR compartiment, avec toutes les colonnes disponibles (Symbole | Titre | Secteur | Précédent | Ouv. | Clôt. | Var. jour | Volume | Valeur | Var. annuelle | Div. net | Date div. | Rdt Net | PER), et une ligne TOTAL en bas de chaque tableau.
- Marché des droits si présent.
- Obligations : un tableau par catégorie (souveraines/institutions/entreprises/GSS/FCTC/sukuk/convertibles), avec toutes les lignes disponibles.
- Carnets d'ordres si présents.
- OPCVM (valeurs liquidatives) si présentes.
- Opérations en cours, avis, communiqués, calendrier des assemblées générales si présents.

RÈGLES IMPÉRATIVES :
- Reproduis TOUTES les lignes de données présentes dans le texte source pour chaque tableau — ne résume pas, ne tronque pas, n'omets aucune ligne (même si un tableau contient des dizaines ou des centaines de lignes).
- N'invente AUCUNE donnée : si une valeur est illisible ou absente dans le texte source, mets "—".
- Utilise le format markdown table standard (| colonne | ... | avec une ligne de séparation |---|---|...).
- Le résultat va dans le champ JSON "markdown" ci-dessous — pas de texte avant/après ce document, pas de balises de code (```) autour de l'ensemble du document.

Texte source :
{source_text}
"""

MAX_SOURCE_CHARS = 500_000


def format_markdown_from_prompt(prompt: str, model: str | None = None) -> str:
    """
    Envoie un prompt déjà construit (voir app/content_markdown.py pour les
    rapports/annonces/documents) et renvoie son champ "markdown". Partagé
    par tous les formateurs : seul le prompt change d'un type de contenu à
    l'autre, l'appel Gemini et l'extraction du résultat sont identiques.
    """
    data = generate_json(prompt, model=model)
    markdown = data.get("markdown")
    if not markdown:
        raise AiClientError("Réponse IA sans contenu markdown")
    return markdown


def format_bulletin_markdown(source_text: str, model: str | None = None) -> str:
    """
    Restructure le texte brut d'un bulletin en markdown propre via Gemini.
    Lève AiClientError en cas d'échec — à l'appelant de décider quoi en faire
    (persistance du statut 'failed', message affiché...).
    """
    truncated = source_text
    if len(source_text) > MAX_SOURCE_CHARS:
        truncated = source_text[:MAX_SOURCE_CHARS] + "\n\n[...texte tronqué...]"

    prompt = BULLETIN_PROMPT_TEMPLATE.format(source_text=truncated)
    return format_markdown_from_prompt(prompt, model=model)
