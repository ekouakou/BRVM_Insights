"""
Tests de la mise en forme des bulletins sans IA.
Lancer depuis Backend/ocr-service :  ./.venv/bin/python -m unittest discover tests
"""

import unittest

from app.bulletin_markdown import format_bulletin_text

PAGE_1 = """
                                                              jeudi 24 décembre 2026                N° 246

 BRVM COMPOSITE                 475,96           BRVM 30                 231,14          BRVM PRESTIGE          179,74

 Variation Jour                 -0,69 %          Variation Jour          -0,77 %         Variation Jour         -1,20 %

 Variation annuelle             37,66 %          Variation annuelle      39,04 %         Variation annuelle     24,60 %


 PLUS FORTES HAUSSES                                                   PLUS FORTES BAISSES
 Titres                              Cours      Evol. Jour             Titres                          Cours      Evol. Jour
 SODE CI (SDCC)                     11 000          6,18 %             SUCRIVOIRE (SCRC)               1 205         -7,31 %
 SETAO CI (STAC)                     2 310          5,00 %             SOLIBRA CI (SLBC)              37 500         -3,85 %

 INDICES SECTORIELS
 Base = 100 au 02 janvier 2025          Nombre de sociétés        Valeur      Evol. Jour
 BRVM - ENERGIE                                 4                 153,66          0,75 %
 BRVM - CONSOMMATION DE BASE      (**)          9                 244,63         -1,36 %
(**) PER moyen calculé sans la valeur UNILEVER CI

                                                    1
"""

PAGE_2 = """
                                                                    jeudi 24 décembre 2026
 Sect.  Symbole  Titre                       Précédent      Clôt.     Volume    Dividende      Date
COMPARTIMENT PRESTIGE
        NTLC    NESTLE CI                   11 500     11 485        280        369,6    7-sept.-26
 CB

        TTLC    TOTALENERGIES                2 775      2 945      8 598       139,77    31-août-26
ENE             MARKETING CI

        SMBC    SMB CI                      17 450     17 000        709          704 18-sept.-26
ENE

        SEMC    SIEM CI                      1 495         SP                        14    28-déc.-21
IND
        TOTAL                                                      9 587
"""

PAGE_3 = """
                                                                    jeudi 24 décembre 2026
        PALC    PALM CI                      7 500      7 550        778       441,04    29-juin-26
 CB

MARCHE DES DROITS
  Symbole           Titre        Quantité           Cours
                               résiduelle        Achat / Vente
"""


def table_after(markdown: str, marker: str) -> list[list[str]]:
    lines = markdown.split("\n")
    start = next(i for i, line in enumerate(lines) if marker in line)
    rows = []
    for line in lines[start:]:
        if not line.startswith("|"):
            if rows:
                break
            continue
        if not line.startswith("|---"):
            rows.append([cell.strip() for cell in line.strip("|").split("|")])
    return rows


class BulletinMarkdownTest(unittest.TestCase):
    def setUp(self):
        self.markdown = format_bulletin_text("\f".join([PAGE_1, PAGE_2, PAGE_3]))

    def test_titre_avec_numero_et_date(self):
        self.assertTrue(self.markdown.startswith("# Bulletin Officiel de la Cote N° 246 — jeudi 24 décembre 2026\n"))

    def test_indices_en_vignettes(self):
        rows = table_after(self.markdown, "| Indice |")
        self.assertEqual(rows[0], ["Indice", "Niveau", "Variation jour", "Variation annuelle"])
        self.assertEqual(rows[1], ["BRVM COMPOSITE", "475,96", "-0,69 %", "37,66 %"])
        self.assertEqual(rows[3], ["BRVM PRESTIGE", "179,74", "-1,20 %", "24,60 %"])

    def test_deux_tableaux_cote_a_cote_sont_separes(self):
        gains = table_after(self.markdown, "PLUS FORTES HAUSSES")
        losses = table_after(self.markdown, "| PLUS FORTES BAISSES")
        self.assertEqual(gains[1], ["SODE CI (SDCC)", "11 000", "6,18 %"])
        self.assertEqual(losses[2], ["SOLIBRA CI (SLBC)", "37 500", "-3,85 %"])

    def test_titre_de_rubrique_note_et_renvoi(self):
        self.assertIn("## INDICES SECTORIELS", self.markdown)
        self.assertIn("*(**) PER moyen calculé sans la valeur UNILEVER CI*", self.markdown)
        rows = table_after(self.markdown, "| Base = 100")
        self.assertEqual(rows[2], ["BRVM - CONSOMMATION DE BASE (**)", "9", "244,63", "-1,36 %"])

    def test_actions_secteur_libelle_coupe_valeurs_collees(self):
        rows = table_after(self.markdown, "| Sect. | Symbole | Titre")
        by_symbol = {row[1]: row for row in rows}
        # Le code de secteur, écrit sous le symbole, revient en première colonne.
        self.assertEqual(by_symbol["NTLC"], ["CB", "NTLC", "NESTLE CI", "11 500", "11 485", "280", "369,6", "7-sept.-26"])
        # Un libellé sur deux lignes est recollé.
        self.assertEqual(by_symbol["TTLC"][:3], ["ENE", "TTLC", "TOTALENERGIES MARKETING CI"])
        # « 704 18-sept.-26 » : deux colonnes séparées par un seul espace.
        self.assertEqual(by_symbol["SMBC"][-2:], ["704", "18-sept.-26"])
        # Une case vide reste vide : rien n'est décalé.
        self.assertEqual(by_symbol["SEMC"], ["IND", "SEMC", "SIEM CI", "1 495", "SP", "", "14", "28-déc.-21"])

    def test_total_reste_une_ligne_et_sous_titre_en_gras(self):
        rows = table_after(self.markdown, "| Sect. | Symbole | Titre")
        self.assertTrue(any("**COMPARTIMENT PRESTIGE**" in row[0] for row in rows))
        total = next(row for row in rows if "TOTAL" in row)
        self.assertIn("9 587", total)

    def test_tableau_continue_page_suivante(self):
        rows = table_after(self.markdown, "| Sect. | Symbole | Titre")
        self.assertEqual([row[1] for row in rows if row[1] in ("NTLC", "PALC")], ["NTLC", "PALC"])
        self.assertEqual(self.markdown.count("| Sect. | Symbole | Titre | Précédent"), 1)

    def test_rubrique_vide(self):
        section = self.markdown[self.markdown.index("## MARCHE DES DROITS"):]
        self.assertIn("| Symbole | Titre |", section)
        self.assertIn("*Aucune ligne dans cette rubrique.*", section)

    def test_habillage_de_page_retire(self):
        self.assertNotIn("\n1\n", self.markdown)
        self.assertEqual(self.markdown.count("jeudi 24 décembre 2026"), 1)

    def test_aucun_chiffre_invente(self):
        source = "\f".join([PAGE_1, PAGE_2, PAGE_3])
        for token in self.markdown.replace("|", " ").split():
            if any(ch.isdigit() for ch in token):
                self.assertIn(token.strip("*()"), source, token)


if __name__ == "__main__":
    unittest.main()
