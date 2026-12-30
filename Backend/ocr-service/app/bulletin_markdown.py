"""
Mise en forme Markdown d'un Bulletin Officiel de la Cote (BOC), SANS IA.

Le texte d'un bulletin sort de `pdftotext -layout` : les colonnes des
tableaux y sont alignées par des espaces. Ce module relit cet alignement et
en fait de vrais tableaux Markdown, par règles :

  1. une ligne est découpée en cellules (séparées par au moins deux espaces),
     chacune avec sa position horizontale ;
  2. des lignes voisines qui ont plusieurs cellules forment un bloc ;
  3. les colonnes du bloc sont les bandes verticales occupées par ces
     cellules ; chaque cellule va dans la colonne qu'elle recouvre le plus ;
  4. une ligne qui ne fait que prolonger la précédente (libellé coupé, code
     de secteur écrit sous le symbole) lui est rattachée ;
  5. deux tableaux posés côte à côte (hausses / baisses) sont séparés ;
  6. un tableau qui continue sur la page suivante est recollé au précédent.

Rien n'est inventé ni résumé : chaque valeur du Markdown est une valeur du
texte. En contrepartie, une mise en page inhabituelle donne un tableau moins
propre que celui d'une IA, jamais un chiffre faux « plausible ».

Fonction pure (`format_bulletin_text`), sans base ni réseau : testée dans
tests/test_bulletin_markdown.py.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from statistics import median

ENGINE_NAME = "python"
ENGINE_VERSION = "regles-v1"

CELL_RE = re.compile(r"\S+(?: \S+)*")
NUMBER_RE = re.compile(r"^[-+–−(]?\s?\d[\d\s.,]*\)?\s?%?$")
DATE_RE = re.compile(r"^\d{1,2}[-/][\wéû.]+[-/]\d{2,4}$|^\d{1,2}:\d{2}(:\d{2})?$", re.IGNORECASE)
VALUE_TOKENS = {"NC", "SP", "/", "-", "–", "ND", "points"}
PAGE_DATE_RE = re.compile(
    r"^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+\d{1,2}(er)?\s+\S+\s+\d{4}$", re.IGNORECASE
)
NUMBERED_TITLE_RE = re.compile(r"^\d+\.\s+\S")

# Écart maximal de lignes vides à l'intérieur d'un même tableau (le tableau
# des actions laisse une ligne vide entre deux titres).
MAX_BLANK_GAP = 3
# Une ligne qui a moins de cellules que cette part de la ligne type ne fixe
# pas les colonnes : c'est un sous-titre ou une suite de ligne.
TYPICAL_ROW_SHARE = 0.6
MAX_HEADER_LINES = 6

# En-têtes connus du bulletin : écrits sur 3 à 5 lignes dans le PDF, avec des
# libellés à cheval sur plusieurs colonnes, ils sont illisibles une fois
# recollés automatiquement. Reconnus par des mots de l'en-tête ET par le
# nombre de colonnes trouvé ; sinon l'en-tête recollé est gardé tel quel.
KNOWN_HEADERS = [
    (
        ("symbole", "dernier dividende", "rdt"),
        ["Secteur", "Symbole", "Titre", "Cours précédent", "Ouverture", "Clôture", "Variation jour", "Volume",
         "Valeur", "Cours de référence", "Variation de l'année précédente", "Dividende net", "Date du dividende",
         "Rendement net", "PER"],
    ),
    (
        ("symbole", "coupon", "amort"),
        ["Symbole", "Titre", "Valeur nominale", "Cours précédent", "Cours du jour", "Cours de référence", "Volume",
         "Valeur", "Coupon couru", "Période", "Coupon net", "Échéance", "Type d'amortissement"],
    ),
    (
        ("symbole", "achat / vente", "résiduelle"),
        ["Symbole", "Titre", "Quantité résiduelle à l'achat", "Cours d'achat", "/", "Cours de vente",
         "Quantité résiduelle à la vente", "Cours de référence"],
    ),
]


@dataclass
class Cell:
    start: int
    end: int
    text: str


@dataclass
class Line:
    cells: list[Cell]
    blank_before: int = 0

    @property
    def text(self) -> str:
        return " ".join(c.text for c in self.cells)

    @property
    def start(self) -> int:
        return self.cells[0].start


@dataclass
class Table:
    header: list[str]
    rows: list[list[str]] = field(default_factory=list)
    has_header: bool = True


def _is_value(text: str) -> bool:
    text = text.strip()
    return text in VALUE_TOKENS or bool(NUMBER_RE.match(text)) or bool(DATE_RE.match(text))


def _is_alpha(text: str) -> bool:
    return not _is_value(text) and sum(ch.isalpha() for ch in text) >= 3


def _is_label(text: str) -> bool:
    """Un libellé : surtout des lettres. « 675,98 4-août-26 » n'en est pas un."""
    solid = [ch for ch in text if not ch.isspace()]
    return _is_alpha(text) and sum(ch.isalpha() for ch in solid) >= 0.6 * len(solid)


def _has_value(line: Line) -> bool:
    return any(_is_value(c.text) for c in line.cells)


def _is_heading(line: Line) -> bool:
    """Titre de rubrique : une seule cellule, à gauche, en capitales ou numérotée."""
    if len(line.cells) != 1 or line.start >= 4:
        return False
    text = line.cells[0].text
    if len(text) < 4 or len(text) > 90 or _is_value(text):
        return False
    if NUMBERED_TITLE_RE.match(text):
        return True
    if text.upper().startswith("TOTAL"):
        return False
    letters = [ch for ch in text if ch.isalpha()]
    return len(letters) >= 4 and sum(ch.isupper() for ch in letters) / len(letters) > 0.8


def _is_note(line: Line) -> bool:
    return line.text.startswith("(")


def _parse_lines(page: str) -> list[Line]:
    lines: list[Line] = []
    blanks = 0
    for raw in page.split("\n"):
        raw = raw.replace("\t", "    ").rstrip()
        cells = [Cell(m.start(), m.end(), m.group()) for m in CELL_RE.finditer(raw)]
        if not cells:
            blanks += 1
            continue
        text = " ".join(c.text for c in cells)
        # Habillage de page : la date répétée en haut de page, le numéro de page seul.
        if PAGE_DATE_RE.match(text) or (len(cells) == 1 and re.fullmatch(r"\d{1,3}", text)) or re.fullmatch(r"(.* )?N°\s*\d+", text) and len(text) < 60:
            continue
        lines.append(Line(cells, blanks))
        blanks = 0
    return lines


def _escape(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().replace("|", "\\|")


def _render_table(table: Table) -> list[str]:
    width = max([len(table.header)] + [len(r) for r in table.rows])
    pad = lambda row: row + [""] * (width - len(row))  # noqa: E731
    out = ["| " + " | ".join(_escape(c) for c in pad(table.header)) + " |", "|" + "---|" * width]
    out += ["| " + " | ".join(_escape(c) for c in pad(row)) + " |" for row in table.rows]
    return out


# --------------------------------------------------------------------------- #
# Découpage d'une page en blocs
# --------------------------------------------------------------------------- #

def _split_blocks(lines: list[Line]) -> list[tuple[str, list[Line]]]:
    """Découpe en ('table', lignes) et ('text', lignes), dans l'ordre de la page."""
    blocks: list[tuple[str, list[Line]]] = []
    text_run: list[Line] = []
    i = 0
    n = len(lines)

    def is_multi(k: int) -> bool:
        return len(lines[k].cells) >= 2

    while i < n:
        if not is_multi(i):
            text_run.append(lines[i])
            i += 1
            continue
        j = i + 1
        while j < n and lines[j].blank_before <= MAX_BLANK_GAP:
            if is_multi(j):
                # Un nouvel en-tête (ligne sans aucun chiffre) après une ligne vide ouvre un autre tableau.
                previous_was_data = _has_value(lines[j - 1])
                if lines[j].blank_before >= 1 and not _has_value(lines[j]) and previous_was_data and _looks_like_header(lines, j):
                    break
                j += 1
                continue
            if _is_note(lines[j]):
                break
            follower = j + 1 if j + 1 < n and lines[j + 1].blank_before <= MAX_BLANK_GAP else None
            if _is_heading(lines[j]):
                # Un titre suivi d'un en-tête (ou de rien) clôt le tableau ; suivi d'une ligne de chiffres, c'est un sous-titre du tableau.
                if follower is None or not is_multi(follower) or not _has_value(lines[follower]):
                    break
                j += 1
                continue
            # Suite de ligne (libellé coupé, code de secteur) : gardée si le tableau reprend, ou si elle colle à la ligne précédente.
            if follower is not None and (is_multi(follower) or lines[j].blank_before == 0):
                j += 1
                continue
            if lines[j].blank_before == 0:
                j += 1
            break
        block = lines[i:j]
        multi_lines = [line for line in block if len(line.cells) >= 2]
        # Deux lignes à colonnes au moins ; ou une seule, large et chiffrée : la dernière ligne d'un tableau, seule en haut de page.
        if len(multi_lines) >= 2 or (len(multi_lines) == 1 and len(multi_lines[0].cells) >= 4 and _has_value(multi_lines[0])):
            if text_run:
                blocks.append(("text", text_run))
                text_run = []
            blocks.append(("table", block))
        else:
            text_run.extend(block)
        i = j
    if text_run:
        blocks.append(("text", text_run))
    return blocks


def _looks_like_header(lines: list[Line], index: int) -> bool:
    """Une ligne sans chiffre suivie, de près, d'une ligne de chiffres."""
    for k in range(index + 1, min(index + 4, len(lines))):
        if len(lines[k].cells) >= 2 and _has_value(lines[k]):
            return True
    return False


# --------------------------------------------------------------------------- #
# D'un bloc de lignes à un ou plusieurs tableaux
# --------------------------------------------------------------------------- #

def _build_tables(block: list[Line]) -> list[Table]:
    # En-tête : les premières lignes sans aucun chiffre. Si aucune ligne n'a de chiffre (tableau de texte), la première seule.
    header_count = 0
    for line in block[:MAX_HEADER_LINES]:
        # Un sous-titre écrit seul sur sa ligne (« OBLIGATIONS SOUVERAINES ») appartient au tableau, pas à son en-tête.
        if _has_value(line) or (header_count > 0 and _is_heading(line)):
            break
        header_count += 1
    if header_count == len(block[:MAX_HEADER_LINES]) and not any(_has_value(line) for line in block):
        header_count = 1
    elif header_count >= len(block):
        header_count = 0
    if not any(_has_value(line) for line in block) and sum(1 for line in block if ": " in line.text or line.text.rstrip().endswith(":")) >= len(block) / 2:
        return []
    header_only = not any(_has_value(line) for line in block) and "symbole" in " ".join(line.text for line in block).lower()
    if header_only:
        header_count = len(block)
    header_lines, body = block[:header_count], block[header_count:]
    if not body and not header_only:
        return []

    multi = [line for line in body if len(line.cells) >= 2]
    typical = median(len(line.cells) for line in multi) if multi else 1
    threshold = TYPICAL_ROW_SHARE * typical

    def is_group(line: Line) -> bool:
        return len(line.cells) == 1 and line.start < 4 and len(line.cells[0].text) > 5 and not _is_value(line.cells[0].text)

    # Colonnes : bandes verticales occupées par les lignes ordinaires et par leurs suites.
    shaping = header_lines if header_only else [line for line in body if (len(line.cells) >= threshold or len(line.cells) < 2 or not _has_value(line)) and not is_group(line)]
    width = max(c.end for line in block for c in line.cells) + 1
    occupied = [False] * width
    for line in shaping or body:
        for cell in line.cells:
            for x in range(cell.start, cell.end):
                occupied[x] = True
    columns: list[tuple[int, int]] = []
    x = 0
    while x < width:
        if occupied[x]:
            start = x
            while x < width and occupied[x]:
                x += 1
            columns.append((start, x))
        else:
            x += 1
    columns = _split_wide_columns(columns, shaping or body)
    if len(columns) < 2:
        return []

    def column_of(cell: Cell) -> int:
        best, best_overlap = 0, -1
        for index, (start, end) in enumerate(columns):
            overlap = min(cell.end, end) - max(cell.start, start)
            if overlap > best_overlap:
                best, best_overlap = index, overlap
        if best_overlap <= 0:
            centre = (cell.start + cell.end) / 2
            best = min(range(len(columns)), key=lambda k: abs((columns[k][0] + columns[k][1]) / 2 - centre))
        return best

    def place(line: Line, cut: bool = True) -> list[str]:
        row = [""] * len(columns)
        for cell in line.cells:
            for piece in (_cut_cell(cell, columns) if cut else [cell]):
                index = column_of(piece)
                row[index] = (row[index] + " " + piece.text).strip()
        return row

    header = [""] * len(columns)
    for line in header_lines:
        # Un en-tête n'est jamais recoupé : ses libellés sont souvent plus larges que leur colonne.
        for index, text in enumerate(place(line, cut=False)):
            if text:
                header[index] = (header[index] + " " + text).strip()

    rows: list[list[str]] = []
    for line in body:
        if is_group(line):
            rows.append([f"**{line.cells[0].text}**"] + [""] * (len(columns) - 1))
            continue
        short = len(line.cells) < threshold or len(line.cells) == 1
        row = place(line, cut=not short)
        # Une ligne qui porte des chiffres est une vraie ligne (un TOTAL), jamais la suite d'un libellé.
        if short and rows and not rows[-1][0].startswith("**") and not _has_value(line):
            # Suite de la ligne précédente : rien en première colonne, ou un code court (secteur) sous une première colonne vide.
            first = row[0]
            if first == "" or (len(first) <= 5 and rows[-1][0] == ""):
                rows[-1] = [(a + " " + b).strip() for a, b in zip(rows[-1], row)]
                continue
        rows.append(row)

    _split_glued_values(rows)
    _absorb_stray_columns(header, rows)
    table = Table(header, rows, has_header=header_count > 0)
    tables = _split_side_by_side(table)
    for item in tables:
        _drop_empty_columns(item)
        _apply_known_header(item, " ".join(line.text for line in header_lines).lower())
    return [item for item in tables if (item.rows or header_only) and len(item.header) >= 2]


def _split_side_by_side(table: Table) -> list[Table]:
    """Deux tableaux côte à côte : une colonne de libellés réapparaît après des colonnes de chiffres."""
    rows = [row for row in table.rows if not row[0].startswith("**")]
    if len(rows) < 2:
        return [table]
    width = len(table.header)
    for k in range(2, width - 1):
        labelled = sum(1 for row in rows if _is_label(row[k]) and _is_alpha(row[0]))
        values_before = sum(1 for row in rows if any(_is_value(c) for c in row[1:k] if c))
        if labelled >= 0.7 * len(rows) and values_before >= 0.7 * len(rows):
            left = Table(table.header[:k], [row[:k] for row in table.rows], table.has_header)
            right = Table(table.header[k:], [row[k:] for row in table.rows if any(row[k:])], table.has_header)
            return [left] + _split_side_by_side(right)
    return [table]


def _split_glued_values(rows: list[list[str]]) -> None:
    """« 704 18-sept.-26 » : deux valeurs écrites avec un seul espace, alors que la colonne de gauche est vide."""
    for row in rows:
        for i in range(1, len(row)):
            if row[i - 1] or not row[i] or _is_value(row[i]):
                continue
            for match in re.finditer(r" ", row[i]):
                left, right = row[i][: match.start()], row[i][match.end():]
                if _is_value(left) and _is_value(right):
                    row[i - 1], row[i] = left, right
                    break


def _absorb_stray_columns(header: list[str], rows: list[list[str]]) -> None:
    """
    Une valeur décalée de quelques caractères dans une seule ligne crée une
    colonne presque vide. Si chaque valeur de cette colonne a une voisine
    vide, elle y est rangée et la colonne disparaît.
    """
    plain = [row for row in rows if not row[0].startswith("**")]
    # Les renvois « (*) », « (**) » ne sont pas une colonne : ils vont avec le libellé qui les précède.
    mark_re = re.compile(r"\([*#]+\)|\(\w{1,3}\)")
    typical = median(sum(1 for c in row if c) for row in plain) if plain else 0
    index = 1
    while index < len(header):
        holders = [row for row in plain if row[index]]
        marks = [row for row in holders if mark_re.fullmatch(row[index])]
        # Les autres occupants ne comptent pas s'ils viennent de lignes atypiques (« COMPARTIMENT PRINCIPAL 367,18 points »).
        others = [row for row in holders if row not in marks and sum(1 for c in row if c) >= 0.6 * typical]
        if marks and header[index] == "" and not others:
            for row in rows:
                if row[index]:
                    if mark_re.fullmatch(row[index]) or index + 1 >= len(row) or row[index + 1]:
                        row[index - 1] = (row[index - 1] + " " + row[index]).strip()
                    else:
                        row[index + 1] = row[index]
                del row[index]
            del header[index]
        else:
            index += 1
    if len(plain) < 8:
        return
    index = 1
    while index < len(header):
        holders = [row for row in plain if row[index]]
        if header[index] == "" and 0 < len(holders) <= max(1, len(plain) // 10):
            for side in (index - 1, index + 1):
                if 0 <= side < len(header) and all(not row[side] for row in holders):
                    for row in holders:
                        row[side] = row[index]
                    for row in rows:
                        del row[index]
                    del header[index]
                    index -= 1
                    break
        index += 1


def _split_wide_columns(columns: list[tuple[int, int]], lines: list[Line]) -> list[tuple[int, int]]:
    """
    Deux colonnes voisines fusionnent dès qu'UNE ligne les écrit avec un seul
    espace entre elles (« 704 18-sept.-26 »). On recoupe donc une bande là
    où presque toutes ses lignes laissent un blanc, avec du texte des deux
    côtés.
    """
    result: list[tuple[int, int]] = []
    pending = list(columns)
    while pending:
        start, end = pending.pop(0)
        inside = [[c for c in line.cells if c.start < end and c.end > start] for line in lines]
        inside = [cells for cells in inside if cells]
        cut = None
        if len(inside) >= 3 and end - start >= 4:
            def blank_at(x: int) -> int:
                return sum(1 for cells in inside if not any(c.start <= x < c.end for c in cells))

            best_run = 0
            x = start + 1
            while x < end - 1:
                if blank_at(x) >= 0.55 * len(inside):
                    run_start = x
                    while x < end - 1 and blank_at(x) >= 0.55 * len(inside):
                        x += 1
                    # Une vraie frontière : beaucoup de lignes ont une cellule entière de chaque côté. Un libellé long
                    # qui dépasse n'en a jamais qu'une : la colonne des titres n'est donc pas recoupée.
                    both = sum(1 for cells in inside if any(c.end <= run_start for c in cells) and any(c.start >= x for c in cells))
                    if both >= 0.3 * len(inside) and x - run_start > best_run:
                        best_run, cut = x - run_start, (run_start, x)
                else:
                    x += 1
        if cut is None:
            result.append((start, end))
        else:
            pending[:0] = [(start, cut[0]), (cut[1], end)]
    return result


def _cut_cell(cell: Cell, columns: list[tuple[int, int]]) -> list[Cell]:
    """Une cellule à cheval sur plusieurs colonnes est coupée aux espaces qui tombent entre deux colonnes."""
    pieces: list[Cell] = []
    start = 0
    for match in re.finditer(r" ", cell.text):
        x = cell.start + match.start()
        if any(columns[k][1] <= x < columns[k + 1][0] for k in range(len(columns) - 1)):
            if match.start() > start:
                pieces.append(Cell(cell.start + start, cell.start + match.start(), cell.text[start:match.start()]))
            start = match.end()
    pieces.append(Cell(cell.start + start, cell.end, cell.text[start:]))
    return [piece for piece in pieces if piece.text.strip()]


def _drop_empty_columns(table: Table) -> None:
    if not table.rows:
        return
    keep = [i for i in range(len(table.header)) if any(i < len(row) and row[i] for row in table.rows)]
    table.header = [table.header[i] for i in keep]
    table.rows = [[row[i] for i in keep] for row in table.rows]


def _apply_known_header(table: Table, header_text: str) -> None:
    for words, names in KNOWN_HEADERS:
        if all(word in header_text for word in words) and len(names) == len(table.header):
            table.header = list(names)
            return


# --------------------------------------------------------------------------- #
# PER et rendement net, sans IA : mêmes règles de tableau que ci-dessus, mais
# on ne garde que le « tableau par valeur » (actions, cours du jour / dernier
# dividende / PER) et seulement les colonnes utiles de ce tableau précis —
# voir app/stock_metrics.py pour la persistance en base.
# --------------------------------------------------------------------------- #

STOCK_METRICS_HEADER = KNOWN_HEADERS[0][1]
_SYMBOL_COL = STOCK_METRICS_HEADER.index("Symbole")
_NAME_COL = STOCK_METRICS_HEADER.index("Titre")
_CLOSE_COL = STOCK_METRICS_HEADER.index("Clôture")
_YIELD_COL = STOCK_METRICS_HEADER.index("Rendement net")
_PER_COL = STOCK_METRICS_HEADER.index("PER")
_SYMBOL_RE = re.compile(r"^[A-Z0-9.]{2,20}$")
_ABSENT_VALUES = {"NC", "SP", "ND", "-", "–", "−"}


def _to_number(text: str) -> float | None:
    """Un nombre BRVM (« 1 234,56 », « 8,54 % ») ; NC/SP/ND/- (absent) → None."""
    text = re.sub(r"\s", "", text.strip())
    if text == "" or text.upper() in _ABSENT_VALUES:
        return None
    text = text.rstrip("%").replace(",", ".")
    try:
        return float(text)
    except ValueError:
        return None


def extract_stock_metrics(text: str) -> list[dict]:
    """
    PER et rendement net officiels BRVM, lus sans IA dans le tableau par
    valeur de chaque page — seul le tableau reconnu par `KNOWN_HEADERS[0]`
    (celui qui porte Symbole/Dernier dividende/Rdt. Net/PER) est retenu ;
    les autres tableaux de la page (obligations, marché des droits...) sont
    ignorés. Les lignes qui ne portent pas un vrai code valeur (séparateurs
    de compartiment, « TOTAL ») sont écartées.
    """
    rows: list[dict] = []
    for page in text.replace("\r\n", "\n").split("\f"):
        lines = _parse_lines(page)
        for kind, block in _split_blocks(lines):
            if kind != "table":
                continue
            for table in _build_tables(block):
                if table.header != STOCK_METRICS_HEADER:
                    continue
                for row in table.rows:
                    symbol = row[_SYMBOL_COL].strip().upper()
                    if not _SYMBOL_RE.match(symbol) or symbol == "TOTAL":
                        continue
                    rows.append({
                        "symbol": symbol,
                        "company_name": row[_NAME_COL].strip() or None,
                        "close_price": _to_number(row[_CLOSE_COL]),
                        "per": _to_number(row[_PER_COL]),
                        "yield_net_percent": _to_number(row[_YIELD_COL]),
                    })
    return rows


# --------------------------------------------------------------------------- #
# Première page : les trois indices en vignettes
# --------------------------------------------------------------------------- #

def _index_tiles(lines: list[Line]) -> tuple[Table | None, set[int]]:
    """« BRVM COMPOSITE 475,96  BRVM 30 231,14 … » puis les variations, sur trois lignes."""
    used: set[int] = set()
    start = next((i for i, line in enumerate(lines[:6]) if line.text.upper().startswith("BRVM COMPOSITE")), None)
    if start is None:
        return None, used
    names_line = lines[start]
    names = [c.text for c in names_line.cells if not _is_value(c.text)]
    levels = [c.text for c in names_line.cells if _is_value(c.text)]
    table = Table(["Indice", "Niveau", "Variation jour", "Variation annuelle"], [[name, levels[i] if i < len(levels) else "", "", ""] for i, name in enumerate(names)])
    used.add(start)
    for offset in (1, 2):
        if start + offset >= len(lines):
            break
        line = lines[start + offset]
        label = line.cells[0].text.lower()
        column = 2 if "jour" in label else 3 if "annuelle" in label else None
        if column is None:
            break
        values = [c.text for c in line.cells if _is_value(c.text)]
        for i, value in enumerate(values[: len(table.rows)]):
            table.rows[i][column] = value
        used.add(start + offset)
    return (table if table.rows else None), used


# --------------------------------------------------------------------------- #
# Assemblage du document
# --------------------------------------------------------------------------- #

def format_bulletin_text(text: str, title: str | None = None) -> str:
    """Le Markdown complet d'un bulletin à partir de son texte `pdftotext -layout`."""
    pages = text.replace("\r\n", "\n").split("\f")
    date_match = next((m for m in (PAGE_DATE_RE.match(line.strip()) for line in text.split("\n")[:80]) if m), None)
    heading = title or "Bulletin Officiel de la Cote"
    number_match = re.search(r"N°\s*(\d+)", "\n".join(text.split("\n")[:12]))
    if number_match and "N°" not in heading:
        heading = f"{heading} N° {number_match.group(1)}"
    if date_match and date_match.group(0).lower() not in heading.lower():
        heading = f"{heading} — {date_match.group(0)}"

    out: list[str] = [f"# {heading}", ""]
    last_table: Table | None = None  # pour recoller un tableau qui continue page suivante
    last_table_at: int | None = None

    def emit_table(table: Table) -> None:
        nonlocal last_table, last_table_at
        if not table.has_header and last_table is not None and len(last_table.header) == len(table.header) and last_table_at == len(out):
            # Suite du tableau précédent : on retire la ligne vide et on ajoute les lignes.
            last_table.rows.extend(table.rows)
            out[-1:] = ["| " + " | ".join(_escape(c) for c in row) + " |" for row in table.rows] + [""]
            last_table_at = len(out)
            return
        if not table.has_header and last_table is not None and len(last_table.header) == len(table.header):
            table.header = list(last_table.header)
        out.extend(_render_table(table))
        out.append("")
        if not table.rows:
            out.extend(["*Aucune ligne dans cette rubrique.*", ""])
        last_table, last_table_at = table, len(out)

    for page_number, page in enumerate(pages):
        lines = _parse_lines(page)
        if page_number == 0:
            tiles, used = _index_tiles(lines)
            if tiles:
                out.extend(["## Indices BRVM", ""] + _render_table(tiles) + [""])
                lines = [line for i, line in enumerate(lines) if i not in used]
        for kind, block in _split_blocks(lines):
            if kind == "table":
                tables = _build_tables(block)
                if tables:
                    for table in tables:
                        emit_table(table)
                    continue
            paragraph: list[str] = []

            def flush() -> None:
                if paragraph:
                    out.extend([" ".join(paragraph), ""])
                    paragraph.clear()

            for line in block:
                content = _escape(line.text)
                if _is_heading(line):
                    flush()
                    out.extend([f"## {content}", ""])
                elif _is_note(line):
                    flush()
                    out.extend([f"*{content}*", ""])
                else:
                    if line.blank_before >= 1:
                        flush()
                    paragraph.append(content)
            flush()

    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip() + "\n"
