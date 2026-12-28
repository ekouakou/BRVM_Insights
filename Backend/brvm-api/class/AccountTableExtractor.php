<?php
/**
 * Lit les tableaux « ligne comptable / période N / période N-1 » dans le
 * texte d'un rapport (sortie de pdftotext -layout, où les colonnes sont
 * alignées par des espaces).
 *
 * Le résultat est une PROPOSITION : il préremplit la grille de saisie de
 * l'écran « Comptes comparés », où l'utilisateur corrige puis enregistre.
 * Rien n'est écrit en base ici. Les rapports ont des mises en page trop
 * variées pour qu'une lecture automatique soit enregistrée sans relecture.
 *
 * Fonctions pures, sans base de données : testées dans tests/run.php.
 */
class AccountTableExtractor {
    /** Écart maximal, en caractères, entre un nombre et l'en-tête de sa colonne. */
    const COLUMN_TOLERANCE = 10;
    /** Lignes de texte courant tolérées à l'intérieur d'un tableau avant de le considérer terminé. */
    const MAX_PROSE_LINES = 4;

    const MONTHS = [
        'janvier' => 1, 'janv' => 1, 'jan' => 1, 'january' => 1,
        'fevrier' => 2, 'fevr' => 2, 'fev' => 2, 'feb' => 2, 'february' => 2,
        'mars' => 3, 'mar' => 3, 'march' => 3,
        'avril' => 4, 'avr' => 4, 'apr' => 4, 'april' => 4,
        'mai' => 5, 'may' => 5,
        'juin' => 6, 'jun' => 6, 'june' => 6,
        'juillet' => 7, 'juil' => 7, 'jul' => 7, 'july' => 7,
        'aout' => 8, 'aou' => 8, 'aug' => 8, 'august' => 8,
        'septembre' => 9, 'sept' => 9, 'sep' => 9, 'september' => 9,
        'octobre' => 10, 'oct' => 10, 'october' => 10,
        'novembre' => 11, 'nov' => 11, 'november' => 11,
        'decembre' => 12, 'dec' => 12, 'december' => 12,
    ];

    const SECTIONS = [
        'resultat' => '/compte\s+de\s+r[ée]sultat|soldes\s+interm[ée]diaires/iu',
        'bilan' => '/^\s*(bilan|actif|passif)\b/iu',
        'flux' => '/flux\s+de\s+tr[ée]sorerie/iu',
        'ratios' => '/^\s*(ratios?|indicateurs)\b/iu',
    ];

    /**
     * @param string $defaultMonthDay fin de période à retenir quand une colonne ne donne qu'une année (« 2025 ») : '12-31' pour un rapport annuel, '06-30' pour un semestriel…
     * @return array{periods: string[], unit_multiplier: ?int, rows: array<int, array{label: string, section: string, value_kind: string, values: array<string, float>}>, conflicts: int}
     */
    public static function extract(string $text, string $defaultMonthDay = '12-31'): array {
        $lines = preg_split('/\R/u', str_replace("\t", '    ', $text));
        $tables = [];
        $current = -1;
        $unit = null;
        $columns = null;
        $section = 'autre';
        $prose = 0;

        foreach ($lines as $index => $line) {
            if (strpos($line, "\f") !== false) {
                // Nouvelle page : un tableau ne se poursuit pas sans que son en-tête soit répété.
                $columns = null;
                $line = str_replace("\f", '', $line);
            }
            $cells = self::cells($line);
            $header = self::headerColumns($cells, $defaultMonthDay);
            if ($header === null && $cells) {
                // En-tête sur deux ou trois lignes (« 1er semestre » au-dessus de « 2026 ») : on recolle chaque colonne.
                $header = self::headerColumns(self::stacked($cells, $lines, $index), $defaultMonthDay);
            }
            if ($header !== null) {
                $columns = $header;
                $tables[++$current] = [];
                $section = 'autre';
                $prose = 0;
                if ($unit === null) {
                    $unit = self::unitNear($lines, $index);
                }
                continue;
            }
            if ($columns === null || trim($line) === '') {
                continue;
            }
            $row = self::row($cells, $columns);
            if ($row === null) {
                // Libellé coupé sur deux lignes, les chiffres seuls entre les deux moitiés.
                $label = trim(self::labelOnly($lines[$index - 1] ?? '') . ' ' . self::labelOnly($lines[$index + 1] ?? ''));
                $row = $label !== '' ? self::row($cells, $columns, $label) : null;
            }
            if ($row === null) {
                $heading = self::sectionOf($line);
                if ($heading !== null) {
                    $section = $heading;
                    $prose = 0;
                } elseif (++$prose > self::MAX_PROSE_LINES) {
                    $columns = null;
                }
                continue;
            }
            $prose = 0;
            $tables[$current][] = $row + ['section' => $section];
        }

        $rows = [];
        $periods = [];
        $conflicts = 0;
        foreach ($tables as $table) {
            // Une ligne isolée sous deux dates est presque toujours un morceau de graphique ou de phrase, pas un tableau.
            if (count($table) < 2) {
                continue;
            }
            foreach ($table as $row) {
                self::merge($rows, $periods, $conflicts, $row);
            }
        }

        $periods = array_keys($periods);
        sort($periods);
        return [
            'periods' => $periods,
            'unit_multiplier' => $unit !== null ? $unit : self::unitIn($text),
            'rows' => array_values($rows),
            'conflicts' => $conflicts,
        ];
    }

    private static function merge(array &$rows, array &$periods, int &$conflicts, array $row): void {
        $section = $row['section'];
        {
            $key = self::key($row['label']);
            if ($key === '') {
                return;
            }
            if (!isset($rows[$key])) {
                $rows[$key] = ['label' => $row['label'], 'section' => $row['percent'] && $section === 'autre' ? 'ratios' : $section, 'value_kind' => $row['percent'] ? 'pourcentage' : 'montant', 'values' => []];
            }
            foreach ($row['values'] as $date => $value) {
                if (!isset($rows[$key]['values'][$date])) {
                    $rows[$key]['values'][$date] = $value;
                    $periods[$date] = true;
                } elseif (abs($rows[$key]['values'][$date] - $value) > 1e-9) {
                    // La même ligne, deux valeurs différentes dans le rapport : on garde la première et on le signale.
                    $conflicts++;
                }
            }
        }
    }

    /** Clé d'une ligne : son libellé sans accents, casse ni ponctuation. Deux rapports qui nomment une ligne pareil alimentent la même série. */
    public static function key(string $label): string {
        $plain = self::plain($label);
        return substr(trim(preg_replace('/[^a-z0-9]+/', ' ', $plain)), 0, 190);
    }

    /** Date de fin de période lue dans une cellule d'en-tête, ou null. */
    public static function parsePeriod(string $cell, string $defaultMonthDay = '12-31'): ?string {
        $plain = self::plain($cell);
        $plain = preg_replace('/\((?:\d|[a-z*])\)/', ' ', $plain);
        $plain = preg_replace('/(?<!\d)((?:19|20)\d) (\d)(?!\d)/', '$1$2', $plain);
        $plain = trim(preg_replace('/\s+/', ' ', $plain));
        if ($plain === '' || strlen($plain) > 40) {
            return null;
        }
        // « Sep 2026 / Sep 2025 » est l'en-tête de la colonne des variations, pas une période.
        if (preg_match_all('/(?<!\d)(?:19|20)\d{2}(?!\d)/', $plain) > 1) {
            return null;
        }
        if (preg_match('/(?<!\d)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/', $plain, $m)) {
            $year = self::year($m[3]);
            return checkdate((int) $m[2], (int) $m[1], $year) ? sprintf('%04d-%02d-%02d', $year, $m[2], $m[1]) : null;
        }
        if (preg_match('/(?<![a-z])(' . implode('|', array_keys(self::MONTHS)) . ')\.?[\s\-\/\']*(\d{4}|\d{2})(?!\d)/', $plain, $m)) {
            return self::monthEnd(self::year($m[2]), self::MONTHS[$m[1]]);
        }
        if (preg_match('/(?<![a-z0-9])(?:(s|t|q)\s?([1-4])|([1-4])\s?(?:er|e|eme|nd)?\s*(semestre|trimestre))\s*[\-\/]?\s*((?:19|20)\d{2})(?!\d)/', $plain, $m)) {
            $half = ($m[1] === 's') || (($m[4] ?? '') === 'semestre');
            $rank = (int) ($m[2] !== '' ? $m[2] : $m[3]);
            if ($half && $rank > 2) {
                return null;
            }
            return self::monthEnd((int) $m[5], $half ? $rank * 6 : $rank * 3);
        }
        if (preg_match('/^(?:exercice|annee)\s+(?:clos\s+)?((?:19|20)\d{2})$/', $plain, $m)) {
            return $m[1] . '-12-31';
        }
        if (preg_match('/^(?:(?:au|fin|realisations?|reel|cumul)\s+)*((?:19|20)\d{2})$/', $plain, $m)) {
            return $m[1] . '-' . $defaultMonthDay;
        }
        return null;
    }

    /** @return array{0: float, 1: bool}|null la valeur et « est un pourcentage » ; null si la cellule n'est pas un nombre */
    public static function parseNumber(string $cell): ?array {
        $value = str_replace(["\u{00A0}", "\u{202F}", "\u{2009}", ' '], '', trim($cell));
        $value = str_replace(['−', '–', '—'], '-', $value);
        $percent = substr($value, -1) === '%';
        if ($percent) {
            $value = substr($value, 0, -1);
        }
        $negative = false;
        if (preg_match('/^\((.+)\)$/', $value, $m)) {
            $negative = true;
            $value = $m[1];
        }
        if (!preg_match('/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$|^[+-]?\d+\.\d+$/', $value)) {
            return null;
        }
        if (strpos($value, ',') !== false || preg_match('/^[+-]?\d{1,3}(?:\.\d{3})+$/', $value)) {
            // Écriture française : le point sépare les milliers, la virgule les décimales.
            $value = str_replace(',', '.', str_replace('.', '', $value));
        }
        // Deux colonnes collées par la mise en page donnent un nombre démesuré : mieux vaut une case vide qu'un chiffre faux.
        if (strlen(preg_replace('/\D/', '', explode('.', $value)[0])) > 15) {
            return null;
        }
        $number = (float) $value;
        return [$negative ? -$number : $number, $percent];
    }

    /** Fin de période par défaut d'un rapport, d'après son titre et son type. */
    public static function defaultMonthDay(string $title, string $reportType = ''): string {
        $plain = self::plain($title);
        if (preg_match('/(1er|premier|1)\s*trimestre/', $plain)) {
            return '03-31';
        }
        if (preg_match('/(3e|3eme|troisieme|3)\s*trimestre/', $plain)) {
            return '09-30';
        }
        if (preg_match('/(1er|premier|1)\s*semestre|(2e|2eme|deuxieme|second|2)\s*trimestre/', $plain) || $reportType === 'semestriel') {
            return '06-30';
        }
        return '12-31';
    }

    // ----------------------------------------------------------------- //

    /** @return array<int, array{text: string, start: int, end: int}> cellules séparées par au moins deux espaces, avec leur position */
    private static function cells(string $line): array {
        $cells = [];
        if (preg_match_all('/\S+(?: \S+)*/u', $line, $matches, PREG_OFFSET_CAPTURE)) {
            foreach ($matches[0] as $match) {
                // Position en caractères et non en octets : les accents ne doivent pas décaler les colonnes.
                $start = mb_strlen(substr($line, 0, $match[1]), 'UTF-8');
                $cell = ['text' => $match[0], 'start' => $start, 'end' => $start + mb_strlen($match[0], 'UTF-8')];
                $last = count($cells) - 1;
                // « -    56 931 » : le signe est détaché du nombre par la mise en page.
                if ($last >= 0 && preg_match('/^[-–−]$/u', $cells[$last]['text']) && $start - $cells[$last]['end'] <= 6 && self::parseNumber($cell['text']) !== null && !preg_match('/^[-–−(]/u', $cell['text'])) {
                    $cell = ['text' => '-' . $cell['text'], 'start' => $cells[$last]['start'], 'end' => $cell['end']];
                    array_pop($cells);
                }
                $cells[] = $cell;
            }
        }
        return $cells;
    }

    /** Les cellules d'une ligne, chacune précédée de ce qui est écrit juste au-dessus d'elle dans les deux lignes précédentes. */
    private static function stacked(array $cells, array $lines, int $index): array {
        foreach ($cells as $cell) {
            // Une ligne qui porte déjà des chiffres est une ligne du tableau, jamais la fin d'un en-tête.
            if (self::parseNumber($cell['text']) !== null && self::parsePeriod($cell['text']) === null) {
                return [];
            }
        }
        for ($back = 1, $used = 0; $back <= 4 && $used < 2 && $index - $back >= 0; $back++) {
            $above = self::cells(str_replace("\f", '', $lines[$index - $back]));
            if (!$above) {
                continue;
            }
            $used++;
            foreach ($cells as $i => $cell) {
                foreach ($above as $top) {
                    if ($top['start'] < $cell['end'] + 2 && $top['end'] > $cell['start'] - 2 && self::parseNumber($top['text']) === null) {
                        $cells[$i]['text'] = $top['text'] . ' ' . $cells[$i]['text'];
                        $cells[$i]['start'] = min($cells[$i]['start'], $top['start']);
                        $cells[$i]['end'] = max($cells[$i]['end'], $top['end']);
                    }
                }
            }
        }
        return $cells;
    }

    /** Colonnes d'un en-tête : au moins deux périodes distinctes sur la ligne. Les autres cellules (« % », « Valeur ») sont gardées pour ne pas leur voler leurs nombres. */
    private static function headerColumns(array $cells, string $defaultMonthDay): ?array {
        $columns = [];
        $dates = [];
        foreach ($cells as $cell) {
            $date = self::parsePeriod($cell['text'], $defaultMonthDay);
            if ($date === null && self::parseNumber($cell['text']) !== null) {
                // Une ligne de chiffres n'est pas un en-tête.
                return null;
            }
            if ($date !== null && isset($dates[$date])) {
                // « Variation 30-06-2026 vs 30-06-2025 » répète une date : ce n'est pas une seconde colonne de cette période.
                $date = null;
            } elseif ($date !== null) {
                $dates[$date] = true;
            }
            $columns[] = ['date' => $date, 'start' => $cell['start'], 'end' => $cell['end']];
        }
        return count($dates) >= 2 ? $columns : null;
    }

    /** @return array{label: string, values: array<string, float>, percent: bool}|null */
    private static function row(array $cells, array $columns, ?string $label = null): ?array {
        if ($label === null) {
            if (count($cells) < 2 || !preg_match('/\p{L}{2}/u', $cells[0]['text']) || self::parseNumber($cells[0]['text']) !== null) {
                return null;
            }
            $label = $cells[0]['text'];
            $cells = array_slice($cells, 1);
        } elseif (!$cells || self::parseNumber($cells[0]['text']) === null) {
            return null;
        }
        $best = [];
        $percent = false;
        foreach ($cells as $cell) {
            $number = self::parseNumber($cell['text']);
            if ($number === null) {
                continue;
            }
            $nearest = null;
            $distance = self::COLUMN_TOLERANCE + 1;
            foreach ($columns as $i => $column) {
                $gap = min(abs($cell['end'] - $column['end']), abs(($cell['start'] + $cell['end']) / 2 - ($column['start'] + $column['end']) / 2));
                if ($gap < $distance) {
                    $distance = $gap;
                    $nearest = $i;
                }
            }
            if ($nearest === null || $columns[$nearest]['date'] === null) {
                continue;
            }
            if (!isset($best[$nearest]) || $distance < $best[$nearest][0]) {
                $best[$nearest] = [$distance, $number[0], $number[1]];
            }
        }
        if (!$best) {
            return null;
        }
        $values = [];
        foreach ($best as $i => $hit) {
            $values[$columns[$i]['date']] = $hit[1];
            $percent = $percent || $hit[2];
        }
        return ['label' => trim(preg_replace('/\s+/u', ' ', $label)), 'values' => $values, 'percent' => $percent];
    }

    /** Le texte d'une ligne qui ne porte qu'un bout de libellé (aucun chiffre, pas un titre de rubrique), sinon ''. */
    private static function labelOnly(string $line): string {
        $cells = self::cells($line);
        if (count($cells) !== 1 || mb_strlen($cells[0]['text'], 'UTF-8') > 60 || !preg_match('/\p{L}{2}/u', $cells[0]['text']) || self::sectionOf($line) !== null) {
            return '';
        }
        return $cells[0]['text'];
    }

    private static function sectionOf(string $line): ?string {
        if (mb_strlen(trim($line), 'UTF-8') > 60) {
            return null;
        }
        foreach (self::SECTIONS as $section => $pattern) {
            if (preg_match($pattern, $line)) {
                return $section;
            }
        }
        return null;
    }

    /** Unité annoncée autour de l'en-tête (« en millions de FCFA »). */
    private static function unitNear(array $lines, int $index): ?int {
        return self::unitIn(implode("\n", array_slice($lines, max(0, $index - 6), 9)));
    }

    private static function unitIn(string $text): ?int {
        $plain = self::plain($text);
        if (!preg_match('/(milliards?|millions?|milliers?)\s+(?:de\s+)?(?:francs|f\s?cfa|fcfa|xof)|\b(mfcfa|kfcfa|mxof|kxof)\b/', $plain, $m)) {
            return null;
        }
        $word = $m[1] !== '' ? $m[1] : $m[2];
        if (strpos($word, 'milliard') === 0) {
            return 1000000000;
        }
        return ($word[0] === 'k' || strpos($word, 'millier') === 0) ? 1000 : 1000000;
    }

    private static function year(string $digits): int {
        $year = (int) $digits;
        return strlen($digits) === 2 ? ($year >= 70 ? 1900 + $year : 2000 + $year) : $year;
    }

    private static function monthEnd(int $year, int $month): string {
        return sprintf('%04d-%02d-%02d', $year, $month, (int) date('t', mktime(0, 0, 0, $month, 1, $year)));
    }

    /** Minuscules sans accents. */
    private static function plain(string $value): string {
        $value = mb_strtolower($value, 'UTF-8');
        return strtr($value, ['à' => 'a', 'â' => 'a', 'ä' => 'a', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'î' => 'i', 'ï' => 'i', 'ô' => 'o', 'ö' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u', 'ç' => 'c', 'œ' => 'oe', '’' => "'"]);
    }
}
