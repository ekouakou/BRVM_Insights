<?php
/**
 * Règles qui décident, à partir des données, quelles sociétés portent une
 * étiquette (company_tags, migrations 045 et 047).
 *
 * Fonctions pures : elles reçoivent des tableaux déjà chargés et renvoient,
 * pour une étiquette, [company_id => raison]. La raison est affichée telle
 * quelle à l'utilisateur. Une règle renvoie null quand elle n'a pas de quoi
 * décider (source vide) : le service laisse alors l'étiquette en l'état au
 * lieu de la retirer partout.
 *
 * Les seuils sont des choix d'analyse, regroupés ici pour être ajustés.
 */
class CompanyTagRules {
    /** Rendement net minimum, en plus d'être au moins égal à la médiane du marché. */
    const YIELD_FLOOR_PERCENT = 5.0;
    /** Années civiles regardées pour la régularité du dividende, et nombre d'années payées exigé. */
    const DIVIDEND_WINDOW_YEARS = 4;
    const DIVIDEND_MIN_PAID_YEARS = 3;
    /** Croissance annuelle du chiffre d'affaires exigée sur chacun des deux derniers exercices. */
    const GROWTH_MIN_PERCENT = 10.0;
    /** Une variation au-delà de ce seuil trahit presque toujours un mélange d'unités entre deux exercices. */
    const GROWTH_MAX_PLAUSIBLE_PERCENT = 300.0;

    /** Ce que fait chaque règle, en une phrase : affiché dans l'application. */
    const DESCRIPTIONS = [
        'peu_liquide' => 'Valeur échangée médiane sous 5 millions de FCFA par séance, ou plus de 30 % de séances sans échange, sur les 30 dernières séances.',
        'rendement' => 'Rendement net officiel BRVM d’au moins 5 % et au moins égal à la médiane du marché, avec un dividende versé au moins 3 des 4 dernières années.',
        'retournement' => 'Résultat net négatif sur le dernier exercice annuel publié.',
        'croissance' => 'Chiffre d’affaires en hausse d’au moins 10 % sur chacun des deux derniers exercices annuels, avec un bénéfice positif et en hausse.',
        'cyclique' => 'Profil de cyclicité de la fiche société : forte.',
        'defensive' => 'Profil de cyclicité de la fiche société : non cyclique.',
        'banque' => 'Secteur de la société : Banques.',
        'matieres_premieres' => 'Secteur Agriculture, ou matière première de référence renseignée dans le profil de cyclicité.',
        'saisonniere' => 'Fiche société : activité saisonnière « oui ».',
        'filiale_groupe' => 'Groupe actionnaire renseigné dans la fiche société.',
        'trading' => 'Société classée « entreprise de trading » dans sa fiche.',
        'suspendue' => 'Titre marqué « SP » (suspendu) dans le dernier Bulletin Officiel de la Cote importé.',
    ];

    private static function fr(float $value, int $decimals = 1): string {
        return number_format($value, $decimals, ',', ' ');
    }

    /**
     * @param array<int, array{median_turnover: ?float, zero_volume_days: int, sessions: int, label: string}> $liquidity MarketAnalytics::liquidity()
     * @return array<int, string>|null
     */
    public static function illiquid(array $liquidity): ?array {
        if (!$liquidity) {
            return null;
        }
        $result = [];
        foreach ($liquidity as $companyId => $row) {
            // Trop peu de séances pour juger (titre tout juste coté, historique incomplet).
            if ($row['sessions'] < 10 || !in_array($row['label'], ['Illiquide', 'Faible'], true)) {
                continue;
            }
            $result[(int) $companyId] = sprintf(
                '%s M FCFA échangés par séance (médiane), %d séance%s sans échange sur %d',
                self::fr(($row['median_turnover'] ?? 0) / 1000000, 2),
                $row['zero_volume_days'],
                $row['zero_volume_days'] > 1 ? 's' : '',
                $row['sessions']
            );
        }
        return $result;
    }

    /**
     * @param array<int, ?float> $yields rendement net officiel par société (null = non publié)
     * @param array<int, int[]> $paidYears années civiles où un dividende a été versé
     * @return array<int, string>|null
     */
    public static function incomeStocks(array $yields, array $paidYears, int $currentYear): ?array {
        $positive = array_values(array_filter($yields, function ($y) { return $y !== null && $y > 0; }));
        if (count($positive) < 5) {
            return null;
        }
        sort($positive);
        $middle = intdiv(count($positive), 2);
        $median = count($positive) % 2 ? $positive[$middle] : ($positive[$middle - 1] + $positive[$middle]) / 2;
        $threshold = max(self::YIELD_FLOOR_PERCENT, $median);
        $firstYear = $currentYear - self::DIVIDEND_WINDOW_YEARS + 1;

        $result = [];
        foreach ($yields as $companyId => $yield) {
            if ($yield === null || $yield < $threshold) {
                continue;
            }
            $years = array_unique(array_filter($paidYears[$companyId] ?? [], function ($y) use ($firstYear, $currentYear) { return $y >= $firstYear && $y <= $currentYear; }));
            if (count($years) < self::DIVIDEND_MIN_PAID_YEARS) {
                continue;
            }
            $result[(int) $companyId] = sprintf(
                'Rendement net %s %% (médiane du marché %s %%), dividende versé %d années sur les %d dernières',
                self::fr((float) $yield), self::fr($median), count($years), self::DIVIDEND_WINDOW_YEARS
            );
        }
        return $result;
    }

    /**
     * Exercices annuels d'une société, du plus récent au plus ancien, un seul
     * par année. Chaque exercice porte ses propres chiffres N et N-1, dans la
     * même unité : c'est ce qui rend les variations fiables d'un rapport à
     * l'autre, même quand l'un est en milliers et l'autre en millions.
     *
     * @param array<int, array{period_end_date: ?string, revenue: ?float, revenue_prior_year: ?float, net_income: ?float, net_income_prior_year: ?float}> $reports du plus récent au plus ancien
     */
    public static function annualExercises(array $reports): array {
        $byYear = [];
        foreach ($reports as $report) {
            $date = (string) ($report['period_end_date'] ?? '');
            if (!preg_match('/^(\d{4})-12-31$/', $date, $m) || isset($byYear[$m[1]])) {
                continue;
            }
            $byYear[$m[1]] = $report + ['year' => (int) $m[1]];
        }
        krsort($byYear);
        return array_values($byYear);
    }

    private static function growth($current, $previous): ?float {
        if (!is_numeric($current) || !is_numeric($previous) || (float) $previous <= 0) {
            return null;
        }
        return ((float) $current - (float) $previous) / (float) $previous * 100;
    }

    /**
     * @param array<int, array> $reportsByCompany company_id => rapports (voir annualExercises)
     * @return array<int, string>|null
     */
    public static function turnarounds(array $reportsByCompany): ?array {
        if (!$reportsByCompany) {
            return null;
        }
        $result = [];
        foreach ($reportsByCompany as $companyId => $reports) {
            $exercises = self::annualExercises($reports);
            if ($exercises && is_numeric($exercises[0]['net_income'] ?? null) && (float) $exercises[0]['net_income'] < 0) {
                $result[(int) $companyId] = "Résultat net négatif sur l'exercice {$exercises[0]['year']}";
            }
        }
        return $result;
    }

    /**
     * @param array<int, array> $reportsByCompany company_id => rapports (voir annualExercises)
     * @return array<int, string>|null
     */
    public static function growers(array $reportsByCompany): ?array {
        if (!$reportsByCompany) {
            return null;
        }
        $result = [];
        foreach ($reportsByCompany as $companyId => $reports) {
            $exercises = self::annualExercises($reports);
            // Deux exercices qui se suivent, sinon on ne mesure pas une croissance « de suite ».
            if (count($exercises) < 2 || $exercises[0]['year'] - $exercises[1]['year'] !== 1) {
                continue;
            }
            $sales = [];
            $ok = true;
            foreach ([$exercises[0], $exercises[1]] as $exercise) {
                $salesGrowth = self::growth($exercise['revenue'] ?? null, $exercise['revenue_prior_year'] ?? null);
                $profitGrowth = self::growth($exercise['net_income'] ?? null, $exercise['net_income_prior_year'] ?? null);
                if ($salesGrowth === null || $profitGrowth === null
                    || $salesGrowth < self::GROWTH_MIN_PERCENT || $salesGrowth > self::GROWTH_MAX_PLAUSIBLE_PERCENT
                    || $profitGrowth <= 0 || $profitGrowth > 10 * self::GROWTH_MAX_PLAUSIBLE_PERCENT
                    || (float) $exercise['net_income'] <= 0) {
                    $ok = false;
                    break;
                }
                $sales[] = sprintf('+%s %% en %d', self::fr($salesGrowth), $exercise['year']);
            }
            if ($ok) {
                $result[(int) $companyId] = "Chiffre d'affaires " . implode(', ', array_reverse($sales)) . ', bénéfice en hausse les deux années';
            }
        }
        return $result;
    }

    /**
     * Étiquettes qui découlent de la fiche de la société.
     *
     * @param array<int, array{sector: ?string, listing_status: ?string, is_seasonal: ?string, parent_group_name: ?string, is_trading_company: mixed, cyclicality_level: ?string, commodity_reference: ?string}> $profiles
     * @return array<string, array<int, string>> code d'étiquette => [company_id => raison]
     */
    public static function fromProfiles(array $profiles): array {
        $result = ['cyclique' => [], 'defensive' => [], 'banque' => [], 'matieres_premieres' => [], 'saisonniere' => [], 'filiale_groupe' => [], 'trading' => [], 'suspendue' => []];
        foreach ($profiles as $companyId => $p) {
            $id = (int) $companyId;
            if (($p['cyclicality_level'] ?? null) === 'fort') {
                $result['cyclique'][$id] = 'Profil de cyclicité : forte';
            }
            if (($p['cyclicality_level'] ?? null) === 'non_cyclique') {
                $result['defensive'][$id] = 'Profil de cyclicité : non cyclique';
            }
            if (($p['sector'] ?? null) === 'Banques') {
                $result['banque'][$id] = 'Secteur : Banques';
            }
            $commodity = trim((string) ($p['commodity_reference'] ?? ''));
            if ($commodity !== '') {
                $result['matieres_premieres'][$id] = 'Matière de référence : ' . $commodity;
            } elseif (($p['sector'] ?? null) === 'Agriculture') {
                $result['matieres_premieres'][$id] = 'Secteur : Agriculture';
            }
            if (($p['is_seasonal'] ?? null) === 'oui') {
                $result['saisonniere'][$id] = 'Fiche société : activité saisonnière';
            }
            $group = trim((string) ($p['parent_group_name'] ?? ''));
            if ($group !== '') {
                $result['filiale_groupe'][$id] = 'Groupe : ' . $group;
            }
            if (($p['listing_status'] ?? null) === 'suspendue') {
                $result['suspendue'][$id] = 'Cotation suspendue par la BRVM';
            }
            if ((int) ($p['is_trading_company'] ?? 0) === 1) {
                $result['trading'][$id] = 'Classée « entreprise de trading » dans sa fiche';
            }
        }
        return $result;
    }

    /**
     * Ce qu'il faut écrire pour qu'une étiquette corresponde à la règle.
     * On ne touche jamais à ce que l'utilisateur a décidé (source manuel,
     * exclusions comprises).
     *
     * @param array<int, string> $desired company_id => raison
     * @param array<int, array{source: string, note: ?string}> $existing company_id => ligne actuelle
     * @return array{add: array<int, string>, update: array<int, string>, remove: int[]}
     */
    public static function plan(array $desired, array $existing): array {
        $plan = ['add' => [], 'update' => [], 'remove' => []];
        foreach ($desired as $companyId => $note) {
            if (!isset($existing[$companyId])) {
                $plan['add'][$companyId] = $note;
            } elseif ($existing[$companyId]['source'] === 'auto' && (string) $existing[$companyId]['note'] !== $note) {
                $plan['update'][$companyId] = $note;
            }
        }
        foreach ($existing as $companyId => $row) {
            if ($row['source'] === 'auto' && !isset($desired[$companyId])) {
                $plan['remove'][] = $companyId;
            }
        }
        return $plan;
    }
}
