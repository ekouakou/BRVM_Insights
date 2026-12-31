<?php
/**
 * Règles de contrôle des chiffres extraits des rapports et des cours.
 * Fonctions pures (ni base ni réseau), testées par tests/run.php.
 */
class DataReliabilityRules {
    /** Montants dépendant de l'unité du document (milliers, millions...). Les données par action n'en font pas partie. */
    const MONEY_FIELDS = [
        'revenue', 'revenue_prior_year', 'gross_profit', 'operating_income', 'ebitda', 'net_income',
        'net_income_prior_year', 'operating_cash_flow', 'capex', 'free_cash_flow', 'total_debt', 'total_equity',
        'total_assets', 'interest_expense', 'current_assets', 'current_liabilities', 'working_capital', 'cash_position',
        'bank_overdrafts', 'cash_flow_before_working_capital',
    ];

    const LABELS = [
        'period_end_date' => 'Date de clôture', 'revenue' => "Chiffre d'affaires", 'revenue_prior_year' => "Chiffre d'affaires N-1",
        'revenue_growth_percent' => 'Croissance du CA (%)', 'gross_profit' => 'Marge brute', 'gross_margin_percent' => 'Marge brute (%)',
        'operating_income' => 'Résultat opérationnel', 'operating_margin_percent' => 'Marge opérationnelle (%)', 'ebitda' => 'EBITDA',
        'ebitda_margin_percent' => 'Marge EBITDA (%)', 'net_income' => 'Résultat net', 'net_income_prior_year' => 'Résultat net N-1',
        'net_margin_percent' => 'Marge nette (%)', 'operating_cash_flow' => "Flux d'exploitation", 'capex' => 'Investissements',
        'free_cash_flow' => 'Free cash flow', 'total_debt' => 'Dette totale', 'total_equity' => 'Capitaux propres',
        'total_assets' => 'Total actif', 'interest_expense' => "Charges d'intérêt", 'current_assets' => 'Actifs courants',
        'current_liabilities' => 'Passifs courants', 'working_capital' => 'BFR', 'cash_position' => 'Trésorerie',
        'bank_overdrafts' => 'Trésorerie passive', 'cash_flow_before_working_capital' => 'Capacité d\'autofinancement',
        'debt_to_equity' => 'Dette / capitaux propres', 'debt_to_ebitda' => 'Dette / EBITDA', 'current_ratio' => 'Ratio de liquidité',
        'roe_percent' => 'ROE (%)', 'roa_percent' => 'ROA (%)', 'dividend_per_share' => 'Dividende par action',
        'shares_outstanding' => "Nombre d'actions", 'eps' => 'Bénéfice par action',
    ];

    /** [ratio, numérateur, dénominateur, échelle] */
    const RATIOS = [
        ['gross_margin_percent', 'gross_profit', 'revenue', 100],
        ['operating_margin_percent', 'operating_income', 'revenue', 100],
        ['ebitda_margin_percent', 'ebitda', 'revenue', 100],
        ['net_margin_percent', 'net_income', 'revenue', 100],
        ['roe_percent', 'net_income', 'total_equity', 100],
        ['roa_percent', 'net_income', 'total_assets', 100],
        ['debt_to_equity', 'total_debt', 'total_equity', 1],
        ['debt_to_ebitda', 'total_debt', 'ebitda', 1],
        ['current_ratio', 'current_assets', 'current_liabilities', 1],
    ];

    public static function num($value): ?float {
        return is_numeric($value) ? (float) $value : null;
    }

    /** Mois couverts par des chiffres cumulés depuis janvier. */
    public static function months(?string $periodEnd): int {
        return $periodEnd && preg_match('/^\d{4}-(\d{2})-\d{2}$/', $periodEnd, $m) ? max(1, (int) $m[1]) : 12;
    }

    /**
     * Facteur (1, 10^3, 10^6, 10^9) qui ramène les montants en francs, déduit de
     * leur ordre de grandeur face à la capitalisation. Les paliers sont séparés
     * d'un facteur 1000, alors que ces ratios varient d'un facteur 30 au plus de
     * part et d'autre de leur valeur centrale. null si rien ne permet de juger.
     */
    public static function unitFactor(array $f, ?float $marketCap, int $months = 12): ?float {
        if (!$marketCap || $marketCap <= 0) {
            return null;
        }
        $centers = ['revenue' => [0.5, true], 'net_income' => [0.08, true], 'total_equity' => [0.4, false], 'total_assets' => [1.2, false]];
        $logs = [];
        foreach ($centers as $field => list($center, $isFlow)) {
            $value = abs(self::num($f[$field] ?? null) ?? 0.0);
            if ($value > 0) {
                $logs[$field] = log10(($isFlow ? $value * 12 / $months : $value) / ($marketCap * $center));
            }
        }
        // Un résultat proche de zéro ne dit rien de l'unité : il ne sert qu'à défaut d'autre montant.
        if (count($logs) > 1) {
            unset($logs['net_income']);
        }
        if (!$logs) {
            return null;
        }
        $steps = (int) round(-(array_sum($logs) / count($logs)) / 3);
        return pow(1000, max(0, min(3, $steps)));
    }

    /** Unité annoncée dans le document (« en millions de FCFA »), ou null si absente ou contradictoire. */
    public static function declaredUnit(string $text): ?float {
        $found = [];
        foreach (['milliers' => 1e3, 'millions' => 1e6, 'milliards' => 1e9] as $word => $factor) {
            if (preg_match('/\ben\s+' . $word . '\b/iu', $text)) {
                $found[] = $factor;
            }
        }
        return count($found) === 1 ? $found[0] : null;
    }

    /**
     * Montants remultipliés par $factor. Un même rapport mélange parfois les
     * unités (bilan en milliers, flux en francs) : un montant disproportionné
     * face au CA et au bilan est laissé de côté plutôt que multiplié à tort.
     */
    public static function rescale(array $f, float $factor): array {
        $result = [];
        $revenue = self::num($f['revenue'] ?? null);
        $assets = abs(self::num($f['total_assets'] ?? null) ?? 0.0);
        // Sans total de bilan, la dette ou la trésorerie d'une banque dépasse largement son produit bancaire.
        $ceiling = $assets > 0 ? 2 * max($assets, abs($revenue ?? 0.0)) : 50 * abs($revenue ?? 0.0);
        $operating = self::num($f['operating_income'] ?? null);
        foreach (self::MONEY_FIELDS as $field) {
            $value = self::num($f[$field] ?? null);
            if ($value === null || $value == 0) {
                continue;
            }
            if ($field === 'revenue_prior_year' && $revenue && self::isUnitBreak($value, $revenue)) {
                continue;
            }
            if (($ceiling > 0 && abs($value) > $ceiling) || ($field === 'gross_profit' && $operating > 10 * abs($value))) {
                continue;
            }
            $result[$field] = round($value * $factor, 2);
        }
        return $result;
    }

    private static function isUnitBreak(float $a, float $b): bool {
        return $a != 0 && $b != 0 && abs(log10(abs($a / $b))) > 2;
    }

    /** @return array<string, array{stored: float, expected: float}> ratios contredits par les montants du même rapport */
    public static function ratioMismatches(array $f, int $months = 12): array {
        $issues = [];
        foreach (self::RATIOS as list($ratio, $top, $bottom, $scale)) {
            $stored = self::num($f[$ratio] ?? null);
            $a = self::num($f[$top] ?? null);
            $b = self::num($f[$bottom] ?? null);
            if ($stored === null || $a === null || !$b || self::isUnitBreak($a * 100, $b * 100) && abs($a) > abs($b)) {
                continue;
            }
            $isReturn = $ratio === 'roe_percent' || $ratio === 'roa_percent';
            if ($isReturn && $months !== 12) {
                continue; // parfois annualisé dans le document
            }
            $expected = $a / $b * $scale;
            // ROE et ROA se calculent aussi sur la moyenne de deux bilans : tolérance plus large.
            $tolerance = max($scale === 100 ? 0.5 : 0.05, abs($expected) * ($isReturn ? 0.2 : 0.03));
            if (abs($stored - $expected) > $tolerance) {
                $issues[$ratio] = ['stored' => $stored, 'expected' => round($expected, 4)];
            }
        }
        return $issues;
    }

    /**
     * Cohérence CA / CA N-1 / croissance.
     * 'growth' : la croissance ne découle pas des deux CA.
     * 'prior'  : le CA N-1 est invraisemblable ; valeur déduite de la croissance si elle est crédible.
     */
    public static function growthIssue(array $f): ?array {
        $revenue = self::num($f['revenue'] ?? null);
        $prior = self::num($f['revenue_prior_year'] ?? null);
        $stated = self::num($f['revenue_growth_percent'] ?? null);
        if (!$revenue || !$prior || $revenue < 0 || $prior < 0) {
            return null;
        }
        $computed = ($revenue / $prior - 1) * 100;
        if ($computed > 400 || $computed < -80) {
            $credible = $stated !== null && abs($stated) < 80;
            return ['type' => 'prior', 'computed' => $computed, 'suggested' => $credible ? round($revenue / (1 + $stated / 100), 2) : null];
        }
        if ($stated !== null && abs($stated - $computed) > max(0.5, abs($computed) * 0.05)) {
            return ['type' => 'growth', 'computed' => $computed, 'suggested' => round($computed, 4)];
        }
        return null;
    }

    /** Texte réduit à ses chiffres, les séparateurs de milliers entre deux chiffres étant retirés. */
    public static function digitsOf(string $text): string {
        return (string) preg_replace('/(?<=\d)[\s.,\'’\x{00A0}\x{202F}]+(?=\d)/u', '', $text);
    }

    /** Le montant (en francs) figure-t-il dans le document, tel quel ou exprimé en milliers, millions ou milliards ? */
    public static function appearsIn(float $value, string $digits): bool {
        $value = abs($value);
        foreach ([1, 1e3, 1e6, 1e9] as $unit) {
            foreach ([0, 1, 2, 3] as $decimals) {
                $scaled = $value / $unit;
                $rounded = round($scaled, $decimals);
                // Arrondi accepté seulement s'il garde l'essentiel du montant.
                if ($rounded <= 0 || abs($rounded - $scaled) / $scaled > 0.001) {
                    continue;
                }
                $needle = ltrim(str_replace('.', '', number_format($rounded, $decimals, '.', '')), '0');
                if (strlen($needle) >= 3 && strpos($digits, $needle) !== false) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Cotation dont la variation ne découle pas de la clôture précédente
     * enregistrée. Si la variation est exacte face à la vraie clôture de la
     * séance d'avant, c'est la clôture précédente qui est fausse ; sinon rien
     * ne désigne la valeur fautive et rien n'est proposé.
     */
    public static function quoteIssue(float $close, float $previousClose, float $variation, ?float $lastClose): ?array {
        if ($previousClose <= 0 || abs(($close / $previousClose - 1) * 100 - $variation) <= 0.1) {
            return null;
        }
        $confirmed = $lastClose > 0 && abs(($close / $lastClose - 1) * 100 - $variation) <= 0.1;
        return ['previous_close' => $confirmed ? $lastClose : null];
    }

    /** Jours ouvrés (ni week-end ni férié) après $from, jusqu'à $to compris : le retard d'une donnée. */
    public static function businessDaysAfter(string $from, string $to, array $holidays = []): int {
        $holidays = array_flip($holidays);
        $count = 0;
        for ($day = strtotime($from . ' 12:00 +1 day'); $day <= strtotime($to . ' 12:00'); $day += 86400) {
            if (date('N', $day) <= 5 && !isset($holidays[date('Y-m-d', $day)])) {
                $count++;
            }
        }
        return $count;
    }

    /** Mois (« AAAA-MM ») absents entre le premier et le dernier de la liste. */
    public static function missingMonths(array $months): array {
        if (!$months) {
            return [];
        }
        $known = array_flip($months);
        $missing = [];
        for ($month = min($months); $month < max($months); $month = date('Y-m', strtotime("$month-01 +1 month"))) {
            if (!isset($known[$month])) {
                $missing[] = $month;
            }
        }
        return $missing;
    }

    /**
     * Montant d'un poste comptable mille ou un million de fois plus grand ou plus
     * petit que ceux des autres années : le multiplicateur qui le ramène à leur
     * niveau (0,001, 1 000…), sinon null. Il faut deux autres années au moins.
     */
    public static function lineUnitFactor(float $value, array $others): ?float {
        $others = array_values(array_filter(array_map('abs', $others), function ($v) { return $v > 0; }));
        if ($value == 0 || count($others) < 2) {
            return null;
        }
        sort($others);
        $middle = intdiv(count($others), 2);
        $median = count($others) % 2 ? $others[$middle] : ($others[$middle - 1] + $others[$middle]) / 2;
        $ratio = abs($value) / $median;
        foreach ([1e3, 1e6, 1e9] as $factor) {
            if ($ratio > $factor / 4 && $ratio < $factor * 4) {
                return 1 / $factor;
            }
            if ($ratio < 4 / $factor && $ratio > 1 / ($factor * 4)) {
                return $factor;
            }
        }
        return null;
    }

    /**
     * Saut de cours impossible entre deux séances proches : la BRVM limite la
     * variation à 7,5 % par séance. Au-delà de ce que permettent les jours
     * ouvrés écoulés (avec une marge), le cours est mal lu ou une division
     * d'actions n'est pas enregistrée.
     */
    public static function impossibleJump(float $before, float $after, int $sessions): bool {
        if ($before <= 0 || $after <= 0) {
            return false;
        }
        $limit = max(1.5, pow(1.075, max(1, $sessions)) * 1.2);
        return $after / $before > $limit || $before / $after > $limit;
    }
}
