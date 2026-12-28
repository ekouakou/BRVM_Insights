<?php
/**
 * Lecture déterministe (sans IA) du Bulletin Officiel de la Cote : tableau des
 * actions et niveaux d'indices, à partir du texte produit par
 * `pdftotext -layout`. Gère les deux langues publiées par la BRVM (français :
 * "1 234,50" ; anglais : "1,234.50").
 *
 * Une ligne qui ne se lit pas entièrement est ignorée et signalée dans
 * `unparsed` : mieux vaut un trou visible qu'un cours inventé.
 */
class BulletinQuotesParser {
    /** 1 000 milliards FCFA échangés sur un titre en une séance : impossible, la ligne est mal découpée. */
    private const MAX_TURNOVER = 1e12;

    private const MONTHS = [
        'jan' => 1, 'fev' => 2, 'feb' => 2, 'mar' => 3, 'avr' => 4, 'apr' => 4,
        'mai' => 5, 'may' => 5, 'juin' => 6, 'jun' => 6, 'juil' => 7, 'jul' => 7,
        'aou' => 8, 'aug' => 8, 'sep' => 9, 'oct' => 10, 'nov' => 11, 'dec' => 12,
    ];

    /**
     * @param string[] $symbols Symboles connus (companies.symbol)
     * @return array{quotes: array, indices: array, unparsed: string[], date: ?string}
     */
    public static function parse(string $text, array $symbols): array {
        $english = strpos($text, 'Daily Change') !== false;
        $known = array_flip($symbols);
        $quotes = [];
        $unparsed = [];

        foreach (explode("\n", $text) as $line) {
            // [secteur] SYMBOLE  titre ... : le code secteur n'est pas toujours sur la même ligne.
            if (!preg_match('/^\s*(?:[A-Z]{2,3}\s+)?([A-Z]{3,6})\s{2,}(\S.*)$/u', $line, $m) || !isset($known[$m[1]])) {
                continue;
            }
            if (strpos($m[2], '%') === false) {
                continue; // tableau du carnet d'ordres résiduel, pas celui des cours
            }
            if (isset($quotes[$m[1]])) {
                continue;
            }
            $row = self::parseQuote($m[2], $english);
            if ($row === null) {
                $unparsed[] = $m[1];
            } else {
                $quotes[$m[1]] = $row;
            }
        }

        return [
            'quotes' => $quotes,
            'indices' => self::parseIndices($text, $english),
            'unparsed' => array_values(array_diff(array_unique($unparsed), array_keys($quotes))),
            'date' => self::parseHeaderDate($text),
        ];
    }

    private static function parseQuote(string $rest, bool $english): ?array {
        $n = $english ? '(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?' : '(?:\d{1,3}(?: \d{3})+|\d+)?(?:,\d+)?';
        $pct = '-?[\d ]*[.,]?\d*\s*%';
        $pattern = '/\s{2,}(' . $n . ')\s{2,}(' . $n . '|SP|NC)\s{2,}(' . $n . '|SP|NC)\s+(-?[\d.,]+)\s*%'
            . '(?:\s+(\d[\d ,]*?)\s{2,}(\d[\d ,]*?))?\s{2,}(' . $n . ')(?:\s+(' . $pct . '))?(\s.*)?$/u';
        if (!preg_match($pattern, '  ' . $rest, $m)) {
            return null;
        }

        $previous = self::number($m[1], $english);
        $open = self::number($m[2], $english);
        $close = self::number($m[3], $english);
        $volume = (int) self::number(self::integer($m[5] ?? ''), false);
        $turnover = self::number(self::integer($m[6] ?? ''), false);
        $reference = self::number($m[7], $english);
        if (!$reference || !$previous) {
            return null;
        }
        // Volume et valeur séparés d'un seul espace (« 42 331 1 079 380 050 ») : lus comme un seul nombre, colonnes décalées d'un cran.
        if ($close && $volume * $close > self::MAX_TURNOVER) {
            $split = self::splitGlued($m[5], $close);
            if ($split === null) {
                return null;
            }
            $reference = $turnover;
            list($volume, $turnover) = $split;
        }
        // Valeur (SP) suspendue ou non cotée (NC) : aucun échange, le cours de référence tient lieu de clôture.
        $traded = $close !== null && $volume > 0;
        $close = $close !== null ? $close : $reference;

        $tail = $m[9] ?? '';
        $dividend = null;
        $dividendDate = null;
        if (preg_match('/(?:^|\s)(' . $n . ')\s+(\d{1,2})[- ]([[:alpha:]]+)\.?[- ](\d{2})(?=\s|$)(.*)$/u', $tail, $d) && $d[1] !== '') {
            $dividend = self::number($d[1], $english);
            $dividendDate = self::date((int) $d[2], $d[3], (int) $d[4]);
            $tail = $d[5];
        }
        // Dernière colonne = PER ; précédée du rendement ("4,87 %" en français, "0.07" en anglais).
        $per = null;
        $cells = preg_split('/\s{2,}|(?<=%)\s*/u', trim($tail), -1, PREG_SPLIT_NO_EMPTY);
        $last = $cells ? trim(end($cells)) : '';
        if ($last !== '' && strpos($last, '%') === false && !($english && $dividend !== null && count($cells) < 2)) {
            $per = self::number($last, $english);
        }

        return [
            'previous' => $previous,
            'open' => $open !== null ? $open : $close,
            'close' => $close,
            'variation_percent' => (float) str_replace(',', '.', $m[4]),
            'volume' => $traded ? $volume : 0,
            'turnover' => $traded ? $turnover : 0.0,
            'reference' => $reference,
            'dividend_net' => $dividend,
            'dividend_date' => $dividendDate,
            'per' => $per,
            'traded' => $traded,
            // « SP » à la place du cours : la BRVM a suspendu la cotation (à ne pas confondre avec NC, simple séance sans échange).
            'suspended' => $m[2] === 'SP' || $m[3] === 'SP',
        ];
    }

    /** Retrouve la coupure entre volume et valeur : celle où valeur = volume x cours. @return array{0: int, 1: float}|null */
    private static function splitGlued(string $digits, float $close): ?array {
        $groups = preg_split('/[ ,]/', trim($digits));
        for ($i = 1; $i < count($groups); $i++) {
            $volume = (int) implode('', array_slice($groups, 0, $i));
            $value = (float) implode('', array_slice($groups, $i));
            if ($volume > 0 && abs($value / ($volume * $close) - 1) < 0.15) {
                return [$volume, $value];
            }
        }
        return null;
    }

    /** @return array<string, array{value: float, variation_percent: ?float}> nom d'indice => valeur */
    private static function parseIndices(string $text, bool $english): array {
        $num = $english ? '[\d,]+\.\d+' : '\d[\d ]*,\d+|\d+\.\d+';
        $head = implode("\n", array_slice(explode("\n", $text), 0, 90));
        $indices = [];

        if (preg_match('/BRVM COMPOSITE\s+(' . $num . ')\s+BRVM 30\s+(' . $num . ')\s+BRVM PRESTIGE\s+(' . $num . ')/u', $head, $m)) {
            $variations = [null, null, null];
            // Les trois variations du jour sont parfois réparties sur plusieurs lignes : on ne les garde que si la ligne est complète.
            if (preg_match('/(?:Variation Jour|Daily Change)\s+(-?[\d.,]+)\s*%\s+(?:Variation Jour|Daily Change)\s+(-?[\d.,]+)\s*%\s+(?:Variation Jour|Daily Change)\s+(-?[\d.,]+)\s*%/u', $head, $v)) {
                $variations = array_map(function ($x) { return (float) str_replace(',', '.', $x); }, array_slice($v, 1));
            }
            foreach (['BRVM-COMPOSITE', 'BRVM-30', 'BRVM-PRESTIGE'] as $i => $name) {
                $indices[$name] = ['value' => self::number($m[$i + 1], $english), 'variation_percent' => $variations[$i]];
            }
        }

        foreach (explode("\n", $head) as $line) {
            if (preg_match('/^\s*(BRVM ?[-–] ?[A-Z ]+?)\s+(?:\(\*+\)\s+)?\d{1,3}\s+(' . $num . ')\s+(-?[\d.,]+)\s*%/u', $line, $m)) {
                $name = trim($m[1]);
                if ($name === 'BRVM-PRESTIGE') {
                    continue;
                }
                $indices[$name] = ['value' => self::number($m[2], $english), 'variation_percent' => (float) str_replace(',', '.', $m[3])];
            }
        }
        return $indices;
    }

    private static function parseHeaderDate(string $text): ?string {
        if (preg_match('/(?:lundi|mardi|mercredi|jeudi|vendredi|\w+day,?)\s+(\d{1,2})(?:er)?\s+([[:alpha:]]+)\s+(\d{4})/ui', $text, $m)) {
            return self::date((int) $m[1], $m[2], (int) $m[3]);
        }
        return null;
    }

    private static function date(int $day, string $month, int $year): ?string {
        $key = strtr(mb_strtolower($month), ['é' => 'e', 'è' => 'e', 'û' => 'u']);
        foreach ([4, 3] as $length) {
            $prefix = substr($key, 0, $length);
            if (isset(self::MONTHS[$prefix])) {
                $year = $year < 100 ? $year + 2000 : $year;
                return checkdate(self::MONTHS[$prefix], $day, $year)
                    ? sprintf('%04d-%02d-%02d', $year, self::MONTHS[$prefix], $day) : null;
            }
        }
        return null;
    }

    private static function integer(string $value): string {
        return str_replace([' ', ','], '', $value);
    }

    private static function number(string $value, bool $english): ?float {
        $value = trim($value);
        $value = $english ? str_replace(',', '', $value) : str_replace([' ', ','], ['', '.'], $value);
        return is_numeric($value) ? (float) $value : null;
    }
}
