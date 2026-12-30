<?php

require_once __DIR__ . '/AccountHistoryReader.php';

/**
 * Note fondamentale (0 à 100) des sociétés, pour l'écran « Leaders par
 * secteur ». Elle répond à une autre question que la note de Bourse : non pas
 * « le cours monte-t-il ? » mais « l'entreprise gagne-t-elle de l'argent, et à
 * quel prix la paie-t-on ? ».
 *
 * Sources : les derniers comptes ANNUELS de l'onglet « Fondamentaux » (un
 * trimestre ne se compare pas à une année), corrections et lignes chargées
 * comprises (class/AccountHistoryReader.php) ; PER et rendement du bulletin officiel, car ceux
 * que donne l'analyse IA datent du jour du rapport et sont parfois faux.
 *
 * La marge nette est affichée mais ne compte pas : elle dépend du métier
 * (celle d'une banque dépasse toujours celle d'un distributeur).
 *
 * Compatible PHP 7.4.
 */
class FundamentalRanking {
    /** Poids de chaque élément dans la note (somme = 100). */
    const WEIGHTS = [
        'roe' => 25, 'income_growth' => 20, 'revenue_growth' => 10, 'per' => 15, 'dividend_yield' => 10,
        'net_debt' => 10, 'autonomy' => 5, 'liquidity' => 5,
    ];
    /** Éléments pour lesquels une valeur basse est préférable. */
    const LOWER_IS_BETTER = ['per', 'net_debt'];
    /** Part minimale de la note qui doit être calculable : la moitié (la solidité d'une banque, 20 %, ne l'est jamais). */
    const MIN_COVERAGE = 50;
    /** Au-delà, des comptes annuels ne décrivent plus l'entreprise d'aujourd'hui. */
    const MAX_AGE_MONTHS = 18;
    /** Un rendement supérieur vient d'un dividende exceptionnel, qui ne se répétera pas. */
    const MAX_YIELD = 20.0;
    /**
     * Valeur (0 à 100) de l'évolution du bénéfice après une année de perte, où le pourcentage n'a pas de sens.
     * L'ignorer gonflerait la note : un retour au bénéfice est donc neutre, une nouvelle perte est au plus bas.
     */
    const AFTER_LOSS = ['profit' => 50.0, 'loss' => 0.0];

    /** Postes lus en plus de ceux de FundamentalAccountLines, sous les noms des rapports (mêmes noms que src/lib/accountRatios.ts). */
    const BALANCE = [
        'loans' => ['Emprunts et dettes financières', 'Emprunts et dettes financières diverses'],
        'leases' => ['Dettes de location -non courant', 'Dettes de location acquisition'],
        'leases_short' => ['Dettes de location - courant'],
        'overdrafts' => ['Découverts bancaires', 'Banques et crédits de trésorerie'],
        'circulating' => ['Total actif circulant'],
        'circulating_liabilities' => ['Total passif circulant'],
    ];
    /** Ratio publié ou saisi : il l'emporte sur le calcul, comme dans l'onglet « Fondamentaux ». */
    const PUBLISHED = [
        'net_debt' => 'Dette nette / capitaux propres (%)', 'autonomy' => 'Autonomie financière (%)', 'liquidity' => 'Liquidité générale (fois)',
    ];

    private $crud;

    public function __construct($crud) {
        $this->crud = $crud;
    }

    // ------------------------------------------------------------------
    // Règles pures (testées dans tests/run.php)
    // ------------------------------------------------------------------

    /**
     * Comptes de l'onglet « Fondamentaux » à comparer : le dernier exercice annuel
     * dont le résultat net est connu et, s'il en existe, la dernière période
     * publiée depuis (semestre, neuf mois). Une société qui publie en deux normes
     * est lue dans celle dont l'exercice est le plus récent, jamais dans les deux.
     *
     * @param array<int, array> $lines lignes d'AccountHistoryReader::lines()
     * @return ?array{norm: string, annual: string, interim: ?string, figures: array, lines: array}
     */
    public static function accounts(array $lines): ?array {
        $byNorm = [];
        foreach ($lines as $line) {
            $byNorm[preg_match('/\s\((SYSCOHADA|IFRS)\)$/i', $line['label'], $m) ? strtoupper($m[1]) : ''][] = $line;
        }
        ksort($byNorm); // à exercice égal, les comptes sans norme précisée (publiés comme principaux) l'emportent
        $best = null;
        foreach ($byNorm as $norm => $ofNorm) {
            $income = self::amounts($ofNorm, 'net_income', (string) $norm);
            $ends = array_keys($income);
            $years = array_filter($ends, function ($end) { return substr($end, 5) === '12-31'; });
            if ($years && ($best === null || max($years) > $best['annual'])) {
                $interims = array_filter($ends, function ($end) use ($years) { return $end > max($years); });
                $best = ['norm' => (string) $norm, 'annual' => max($years), 'interim' => $interims ? max($interims) : null, 'lines' => $ofNorm];
            }
        }
        if ($best === null) {
            return null;
        }
        $end = $best['annual'];
        $previous = self::yearBefore($end);
        $best['figures'] = ['period_end_date' => $end];
        foreach (['revenue', 'net_income', 'total_equity', 'total_debt'] as $field) {
            $amounts = self::amounts($best['lines'], $field, $best['norm']);
            $best['figures'][$field] = $amounts[$end] ?? null;
            $best['figures'][$field . '_prior_year'] = $amounts[$previous] ?? null;
        }
        foreach (['total_assets', 'cash_position', 'current_assets', 'current_liabilities'] as $field) {
            $best['figures'][$field] = self::amounts($best['lines'], $field, $best['norm'])[$end] ?? null;
        }
        foreach (self::BALANCE as $field => $names) {
            $best['figures'][$field] = self::named($best['lines'], $names, $best['norm'])[$end] ?? null;
        }
        foreach (self::PUBLISHED as $field => $name) {
            $best['figures']['published_' . $field] = self::named($best['lines'], [$name], $best['norm'], false)[$end] ?? null;
        }
        return $best;
    }

    /** @return array<string, float> période => montant, pris dans la première ligne qui porte un des noms du champ */
    private static function amounts(array $lines, string $field, string $norm): array {
        list($label, , $names) = FundamentalAccountLines::AMOUNTS[$field];
        array_unshift($names, $label);
        if ($field === 'revenue') {
            $names = array_merge($names, [FundamentalAccountLines::BANK_REVENUE[0]], FundamentalAccountLines::BANK_REVENUE[2]);
        }
        return self::named($lines, $names, $norm);
    }

    /** @return array<string, float> période => valeur ; pour chaque période, le premier nom qui en donne une */
    private static function named(array $lines, array $names, string $norm, bool $amount = true): array {
        $result = [];
        foreach ($names as $name) {
            $key = AccountTableExtractor::key($norm === '' ? $name : "$name ($norm)");
            foreach ($lines as $line) {
                if (($line['value_kind'] === 'montant') === $amount && AccountTableExtractor::key($line['label']) === $key) {
                    $result += array_column($line['values'], 'value', 'period_end_date');
                }
            }
        }
        return $result;
    }

    private static function yearBefore(string $end): string {
        return ((int) substr($end, 0, 4) - 1) . substr($end, 4);
    }

    /** Éléments tirés des comptes ; null quand le calcul n'aurait pas de sens. */
    public static function fromAccounts(array $f, bool $isBank): array {
        $income = self::num($f, 'net_income');
        $revenue = self::num($f, 'revenue');
        $equity = self::num($f, 'total_equity');
        $debt = self::num($f, 'total_debt');
        return [
            // Capitaux propres négatifs : le ratio changerait de signe et tromperait.
            'roe' => $equity > 0 && $income !== null ? round($income / $equity * 100, 1) : null,
            'income_growth' => self::growth($income, self::num($f, 'net_income_prior_year')),
            'loss' => $income === null ? null : $income < 0,
            'after_loss' => self::afterLoss($income, self::num($f, 'net_income_prior_year')),
            'revenue_growth' => self::growth($revenue, self::num($f, 'revenue_prior_year')),
            'net_margin' => $revenue > 0 && $income !== null && abs($income) <= $revenue ? round($income / $revenue * 100, 1) : null,
            // Emprunter est le métier d'une banque : son ratio de dette ne se compare pas.
            'debt' => !$isBank && $equity > 0 && $debt !== null && $debt >= 0 ? round($debt / $equity, 2) : null,
        ] + self::solidity($f, $isBank);
    }

    /**
     * Dette nette en % des capitaux propres, autonomie en % du bilan, liquidité générale :
     * mêmes calculs que withRatios() dans src/lib/accountRatios.ts. Toujours null pour une
     * banque, dont le bilan est fait de dépôts et de crédits.
     */
    public static function solidity(array $f, bool $isBank): array {
        if ($isBank) {
            return ['net_debt' => null, 'autonomy' => null, 'liquidity' => null];
        }
        $get = function (string $field) use ($f) { return self::num($f, $field); };
        $ratio = function (string $field, ?float $top, ?float $bottom, int $factor) use ($get) {
            return $get('published_' . $field) ?? ($top !== null && $bottom > 0 ? round($top / $bottom * $factor, 2) : null);
        };
        $cash = $get('cash_position');
        $debt = $get('loans') === null && $get('overdrafts') === null
            ? $get('total_debt')
            : $get('loans') + $get('leases') + $get('leases_short') + $get('overdrafts');
        $assets = $get('current_assets') ?? ($get('circulating') !== null && $cash !== null ? $get('circulating') + $cash : null);
        $liabilities = $get('current_liabilities') ?? ($get('circulating_liabilities') !== null ? $get('circulating_liabilities') + $get('overdrafts') : null);
        return [
            'net_debt' => $ratio('net_debt', $debt !== null && $cash !== null ? $debt - $cash : null, $get('total_equity'), 100),
            'autonomy' => $ratio('autonomy', $get('total_equity'), $get('total_assets'), 100),
            'liquidity' => $ratio('liquidity', $assets, $liabilities, 1),
        ];
    }

    /** Évolution en % ; null après une année de perte, ou si les deux montants ne sont pas dans la même unité. */
    public static function growth(?float $current, ?float $previous): ?float {
        if ($current === null || $previous === null || $previous <= 0 || abs($current) / $previous > 100) {
            return null;
        }
        return round(($current / $previous - 1) * 100, 1);
    }

    /** Après une année de perte : `profit` si la société gagne à nouveau de l'argent, `loss` sinon ; null dans les autres cas. */
    public static function afterLoss(?float $current, ?float $previous): ?string {
        if ($current === null || $previous === null || $previous >= 0) {
            return null;
        }
        return $current > 0 ? 'profit' : 'loss';
    }

    public static function isOutdated(string $periodEnd, string $today): bool {
        return $periodEnd < date('Y-m-d', strtotime($today . ' -' . self::MAX_AGE_MONTHS . ' months'));
    }

    /**
     * Note de chaque société : part des autres titres de la cote battus, élément par élément.
     * @param array<int, array> $rows company_id => éléments
     * @return array<int, ?float>
     */
    public static function scores(array $rows): array {
        $sum = array_fill_keys(array_keys($rows), 0.0);
        $covered = array_fill_keys(array_keys($rows), 0);
        foreach (self::WEIGHTS as $metric => $weight) {
            $sign = in_array($metric, self::LOWER_IS_BETTER, true) ? -1 : 1;
            $values = array_map(function ($r) use ($metric, $sign) { return isset($r[$metric]) ? $r[$metric] * $sign : null; }, $rows);
            foreach (SectorLeaderService::percentiles($values) as $id => $percentile) {
                if ($percentile === null && $metric === 'income_growth' && isset($rows[$id]['after_loss'])) {
                    $percentile = self::AFTER_LOSS[$rows[$id]['after_loss']];
                }
                // Une société en perte n'a pas de PER : l'ignorer l'avantagerait, elle est donc au plus bas.
                if ($metric === 'per' && !empty($rows[$id]['loss'])) {
                    $percentile = 0.0;
                }
                if ($percentile !== null) {
                    $sum[$id] += $percentile * $weight;
                    $covered[$id] += $weight;
                }
            }
        }
        $scores = [];
        foreach ($sum as $id => $total) {
            $scores[$id] = $covered[$id] >= self::MIN_COVERAGE ? round($total / $covered[$id], 1) : null;
        }
        return $scores;
    }

    private static function num(array $f, string $field): ?float {
        return isset($f[$field]) && is_numeric($f[$field]) ? (float) $f[$field] : null;
    }

    // ------------------------------------------------------------------
    // Lecture
    // ------------------------------------------------------------------

    /**
     * @param array<int, bool> $companies company_id => est une banque (sociétés à comparer entre elles)
     * @return array<int, array> company_id => éléments, `score`, `period_end` et `outdated`
     */
    public function forCompanies(array $companies): array {
        $lines = (new AccountHistoryReader($this->crud))->lines(array_keys($companies));
        $official = (new MarketAnalytics($this->crud))->officialValuation();
        $today = date('Y-m-d');

        $result = [];
        foreach ($companies as $id => $isBank) {
            $annual = self::accounts($lines[$id] ?? [])['figures'] ?? null;
            $outdated = $annual !== null && self::isOutdated($annual['period_end_date'], $today);
            $yield = $official[$id]['yield'] ?? null;
            // Des comptes trop anciens ne sont ni notés ni affichés : seule leur date l'est.
            $result[$id] = self::fromAccounts($outdated || $annual === null ? [] : $annual, $isBank) + [
                'per' => $official[$id]['per'] ?? null,
                'dividend_yield' => $yield > 0 && $yield <= self::MAX_YIELD ? $yield : null,
                'period_end' => $annual['period_end_date'] ?? null,
                'outdated' => $outdated,
            ];
        }
        foreach (self::scores($result) as $id => $score) {
            $result[$id]['score'] = $score;
        }
        return $result;
    }

    /**
     * Comptes à lire à côté du classement : l'exercice noté, la dernière période
     * publiée depuis, et les mêmes périodes un an plus tôt. Les ratios et les
     * points à retenir sont calculés par l'écran, avec les règles de l'onglet
     * « Fondamentaux » (src/lib/accountRatios.ts).
     *
     * @param int[] $companyIds
     * @return array{companies: array<int, array>, reports: array<int, array>}
     */
    public function accountDetails(array $companyIds): array {
        $today = date('Y-m-d');
        $companies = [];
        $reportIds = [];
        foreach ((new AccountHistoryReader($this->crud))->lines($companyIds) as $id => $all) {
            $accounts = self::accounts($all);
            // Même règle que la note : des comptes trop anciens ne sont pas montrés.
            if ($accounts === null || self::isOutdated($accounts['annual'], $today)) {
                continue;
            }
            $periods = [];
            foreach (array_filter([$accounts['annual'], $accounts['interim']]) as $end) {
                $periods[$end] = true;
                $periods[self::yearBefore($end)] = true;
            }
            $lines = [];
            $sources = [];
            foreach ($accounts['lines'] as $line) {
                $line['values'] = array_values(array_filter($line['values'], function ($v) use ($periods) { return isset($periods[$v['period_end_date']]); }));
                if (!$line['values']) {
                    continue;
                }
                $lines[] = $line;
                foreach ($line['values'] as $value) {
                    $report = $value['source_report_id'] ?? $value['reference_report_id'] ?? null;
                    if ($report !== null) {
                        $sources[$value['period_end_date']][$report] = ($sources[$value['period_end_date']][$report] ?? 0) + 1;
                    }
                }
            }
            // Le rapport d'où vient l'essentiel des chiffres de la période.
            $main = [];
            foreach ([$accounts['annual'], $accounts['interim']] as $end) {
                if ($end !== null && isset($sources[$end])) {
                    arsort($sources[$end]);
                    $main[$end] = (int) key($sources[$end]);
                    $reportIds[$main[$end]] = true;
                }
            }
            ksort($periods);
            $companies[] = [
                'company_id' => $id, 'norm' => $accounts['norm'], 'annual' => $accounts['annual'], 'interim' => $accounts['interim'],
                'annual_report_id' => $main[$accounts['annual']] ?? null,
                'interim_report_id' => $accounts['interim'] !== null ? ($main[$accounts['interim']] ?? null) : null,
                'periods' => array_keys($periods), 'lines' => $lines,
            ];
        }
        $reports = !$reportIds ? [] : ($this->crud->executeCustomQuery(
            'SELECT id, title, report_type, publish_date FROM company_reports WHERE id IN (' . implode(',', array_keys($reportIds)) . ')'
        ) ?: []);
        foreach ($reports as &$report) {
            $report['id'] = (int) $report['id'];
        }
        unset($report);
        return ['companies' => $companies, 'reports' => $reports];
    }
}
