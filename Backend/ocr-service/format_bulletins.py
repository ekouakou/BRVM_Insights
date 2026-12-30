#!/usr/bin/env python3
"""
Met en forme les Bulletins Officiels de la Cote en Markdown, avec de vrais
tableaux, SANS IA (règles de app/bulletin_markdown.py).

Exemples, depuis Backend/ocr-service :

  ./.venv/bin/python format_bulletins.py --date 2026-12-24
  ./.venv/bin/python format_bulletins.py --id 22
  ./.venv/bin/python format_bulletins.py --tous                 # ceux qui n'ont pas encore de Markdown
  ./.venv/bin/python format_bulletins.py --tous --limite 50
  ./.venv/bin/python format_bulletins.py --tous --sans-telechargement   # sans rien télécharger sur brvm.org
  ./.venv/bin/python format_bulletins.py --tous --refaire       # remplace aussi ceux déjà mis en forme (IA comprise)
  ./.venv/bin/python format_bulletins.py --date 2026-08-13 --refaire
  ./.venv/bin/python format_bulletins.py --fichier boc.pdf --sortie boc.md   # un PDF ou un .txt, sans toucher à la base

Le Markdown est enregistré dans la base (market_bulletin_contents, comme le
fait le traitement par IA : il apparaît donc dans l'écran Bulletins) et en
fichier dans storage/bulletins_markdown/.
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

from app import bulletin_markdown


def format_file(source: Path, target: Path | None) -> int:
    if source.suffix.lower() == ".pdf":
        from app import ocr

        text = ocr.existing_text_layer(source)
        if len(text.strip()) < 500:
            print(f"Aucun texte dans {source} (PDF scanné ?) : passe-le d'abord par l'OCR.", file=sys.stderr)
            return 1
    else:
        text = source.read_text(encoding="utf-8", errors="replace")
    markdown = bulletin_markdown.format_bulletin_text(text)
    target = target or source.with_suffix(".md")
    target.write_text(markdown, encoding="utf-8")
    print(f"{target} : {len(markdown)} caractères, {markdown.count(chr(10) + '|---')} tableaux")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Bulletins BRVM en Markdown avec tableaux, sans IA.")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--date", help="séance à traiter, AAAA-MM-JJ")
    target.add_argument("--id", type=int, help="identifiant du bulletin dans la base")
    target.add_argument("--tous", action="store_true", help="tous les bulletins sans Markdown")
    target.add_argument("--fichier", type=Path, help="un PDF ou un .txt à convertir, sans la base")
    parser.add_argument("--limite", type=int, help="avec --tous : nombre maximal de bulletins")
    parser.add_argument("--refaire", action="store_true", help="refait aussi les bulletins déjà mis en forme")
    parser.add_argument("--sans-telechargement", action="store_true",
                        help="ne traite que les bulletins dont le PDF ou le texte est déjà sur ce poste")
    parser.add_argument("--sortie", type=Path, help="avec --fichier : fichier Markdown à écrire")
    args = parser.parse_args()

    if args.fichier:
        return format_file(args.fichier, args.sortie)

    from app import bulletins, db

    if args.id:
        ids = [args.id]
    elif args.date:
        ids = db.list_bulletin_ids(only_missing=False, publish_date=args.date)
        if not ids:
            print(f"Aucun bulletin du {args.date} dans la base.", file=sys.stderr)
            return 1
    else:
        ids = db.list_bulletin_ids(only_missing=not args.refaire, limit=args.limite)
    if not ids:
        print("Rien à faire : tous les bulletins ont déjà leur Markdown (ajoute --refaire pour les refaire).")
        return 0

    started = time.time()
    done = failed = skipped = 0
    for index, bulletin_id in enumerate(ids, start=1):
        try:
            # Un Markdown déjà réussi (fait par l'IA, ou déjà par ce script) n'est jamais remplacé sans --refaire.
            existing = db.get_bulletin(bulletin_id)
            if existing and existing.get("markdown_status") == "success" and not args.refaire:
                skipped += 1
                print(f"[{index}/{len(ids)}] {existing['publish_date']} : déjà mis en forme, laissé tel quel (ajoute --refaire pour le remplacer)")
                continue
            result = bulletins.sync_bulletin(bulletin_id, engine="python", allow_download=not args.sans_telechargement)
            done += 1
            print(f"[{index}/{len(ids)}] {result['publish_date']} : {result['tables']} tableaux → {Path(result['markdown_file']).name}")
        except Exception as exc:  # un bulletin en échec n'arrête pas les autres
            failed += 1
            print(f"[{index}/{len(ids)}] bulletin {bulletin_id} : ÉCHEC — {str(exc)[:200]}", file=sys.stderr)
    print(f"{done} bulletin(s) mis en forme, {skipped} laissé(s) tel(s) quel(s), {failed} échec(s), en {time.time() - started:.0f} s.")
    return 1 if failed and not done else 0


if __name__ == "__main__":
    sys.exit(main())
