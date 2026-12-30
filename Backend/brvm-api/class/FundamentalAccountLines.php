<?php

require_once __DIR__ . '/AccountTableExtractor.php';
require_once __DIR__ . '/DataReliabilityRules.php';

/**
 * Lignes de la comparaison N / N-1 tirées des chiffres déjà connus de l'écran
 * « Fondamentaux » (analyses des rapports et saisies). Elles sont lues à la
 * demande, jamais recopiées : une correction dans Fondamentaux se voit
 * aussitôt dans la comparaison.
 *
 * Les lignes enregistrées dans account_lines restent prioritaires : une valeur
 * des Fondamentaux ne fait que remplir une case vide.
 *
 * Fonctions pures, testées dans tests/run.php. Compatible PHP 7.4.
 */
class FundamentalAccountLines {
    const SOURCE = 'fondamentaux';

    /** champ => [libellé, rubrique, autres noms de la même ligne dans les rapports] */
    const AMOUNTS = [
        'revenue' => ["Chiffre d'affaires", 'resultat', ['CA', "Chiffre d'affaires net"]],
        'gross_profit' => ['Marge brute', 'resultat', []],
        'ebitda' => ['EBITDA', 'resultat', []],
        'operating_income' => ['Résultat opérationnel', 'resultat', ["Résultat d'exploitation"]],
        'interest_expense' => ["Charges d'intérêt", 'resultat', []],
        'net_income' => ['Résultat net', 'resultat', []],
        'total_assets' => ['Total bilan', 'bilan', ['Total actif', 'Total du bilan']],
        'total_equity' => ['Capitaux propres', 'bilan', ['Total capitaux propres']],
        'total_debt' => ['Dette totale', 'bilan', []],
        'cash_position' => ['Trésorerie', 'bilan', ['Total trésorerie-actif']],
        'current_assets' => ['Actifs courants', 'bilan', []],
        'current_liabilities' => ['Passifs courants', 'bilan', []],
        'operating_cash_flow' => ["Flux d'exploitation", 'flux', []],
        'capex' => ['Investissements', 'flux', []],
        'free_cash_flow' => ['Flux de trésorerie disponible', 'flux', ['Free cash flow']],
    ];
    /** Une banque publie un produit net bancaire, pas un chiffre d'affaires. */
    const BANK_REVENUE = ['Produit net bancaire', 'resultat', ['PNB']];
    /** Publiés tantôt en positif, tantôt en négatif selon le rapport : comparés sans leur signe. */
    const UNSIGNED = ['interest_expense', 'capex'];

    /**
     * Ratios recalculés à partir des montants du même rapport (le ratio
     * enregistré est parfois une fraction au lieu d'un pourcentage).
     * libellé => [numérateur, dénominateur, autres noms]
     */
    const RATIOS = [
        'Marge brute (%)' => ['gross_profit', 'revenue', []],
        'Marge opérationnelle (%)' => ['operating_income', 'revenue', []],
        'Marge nette (%)' => ['net_income', 'revenue', []],
        'ROE (%)' => ['net_income', 'total_equity', ['ROE']],
        'ROA (%)' => ['net_income', 'total_assets', ['ROA']],
    ];

    const PRIOR_YEAR = ['revenue' => 'revenue_prior_year', 'net_income' => 'net_income_prior_year'];

    /**
     * @param array<int, array{report_id: int, report_type: string, figures: array}> $reports
     *        dernière analyse réussie de chaque rapport, du plus ancien au plus récemment publié
     * @param string $norm norme du rapport quand la société en publie deux (« SYSCOHADA ») : ses lignes la portent
     *        dans leur nom et ne se mélangent pas à celles de l'autre norme
     * @return array<int, array{label: string, section: string, value_kind: string, keys: string[], values: array}>
     */
    public static function lines(array $reports, ?float $marketCap, bool $isBank = false, string $norm = ''): array {
        $suffix = $norm === '' ? '' : " ($norm)";
        $byPeriod = [];
        foreach ($reports as $report) {
            $f = $report['figures'];
            $period = (string) ($f['period_end_date'] ?? '');
            // Sans date de clôture sûre, on comparerait des périodes différentes ; hors FCFA, les montants ne se comparent pas.
            if (!self::isDate($period) || !in_array($f['currency'] ?? null, ['FCFA', 'XOF', null, ''], true)) {
                continue;
            }
            $factor = DataReliabilityRules::unitFactor($f, $marketCap, DataReliabilityRules::months($period)) ?? 1.0;
            $candidate = ['report_id' => (int) $report['report_id'], 'type' => (string) $report['report_type'], 'amounts' => DataReliabilityRules::rescale($f, $factor)];
            if (!$candidate['amounts']) {
                continue;
            }
            if (!isset($byPeriod[$period]) || self::isBetter($candidate, $byPeriod[$period], $period)) {
                $byPeriod[$period] = $candidate;
            }
        }
        ksort($byPeriod);

        $lines = [];
        foreach (self::AMOUNTS as $field => $definition) {
            if ($field === 'revenue' && $isBank) {
                $definition = self::BANK_REVENUE;
            }
            $values = [];
            foreach ($byPeriod as $period => $report) {
                if (isset($report['amounts'][$field])) {
                    $amount = $report['amounts'][$field];
                    $values[$period] = self::value($period, in_array($field, self::UNSIGNED, true) ? abs($amount) : $amount, $report['report_id']);
                }
            }
            // La période N-1 donnée par le rapport N ne sert que si aucun rapport ne couvre directement cette période.
            if (isset(self::PRIOR_YEAR[$field])) {
                foreach ($byPeriod as $period => $report) {
                    $previous = self::previousYear($period);
                    if (isset($report['amounts'][self::PRIOR_YEAR[$field]]) && !isset($values[$previous])) {
                        $values[$previous] = self::value($previous, $report['amounts'][self::PRIOR_YEAR[$field]], $report['report_id']);
                    }
                }
            }
            self::push($lines, $definition[0] . $suffix, $definition[1], 'montant', self::suffixed($definition[2], $suffix), $values, ['field' => $field]);
        }
        foreach (self::RATIOS as $label => list($top, $bottom, $aliases)) {
            $values = [];
            foreach ($byPeriod as $period => $report) {
                $a = $report['amounts'][$top] ?? null;
                $b = $report['amounts'][$bottom] ?? null;
                if ($a !== null && $b !== null && $b > 0) {
                    $values[$period] = self::value($period, round($a / $b * 100, 2), $report['report_id']);
                }
            }
            self::push($lines, $label . $suffix, 'ratios', 'pourcentage', self::suffixed($aliases, $suffix), $values, ['ratio' => [$top, $bottom]]);
        }
        return $lines;
    }

    /**
     * Ajoute les lignes des Fondamentaux à celles enregistrées. Une ligne déjà
     * enregistrée sous le même nom garde ses valeurs et ne reçoit que les
     * périodes qui lui manquent ; la valeur des Fondamentaux qu'elle remplace
     * est gardée dans `replaces`, et son rapport dans `reference_report_id`. Une ligne ajoutée porte un id négatif : elle
     * n'existe pas en base tant qu'aucune de ses valeurs n'est modifiée.
     *
     * Les ratios suivent les montants modifiés : corriger le résultat net
     * corrige la marge nette et le ROE de la même période.
     */
    public static function merge(array $saved, array $lines): array {
        $positions = [];
        foreach ($saved as $i => $line) {
            $positions[AccountTableExtractor::key($line['label'])] = $i;
        }
        $nextId = -1;
        $amounts = []; // champ => période => montant affiché ; les montants précèdent les ratios dans $lines
        foreach ($lines as $line) {
            foreach (isset($line['ratio']) ? $line['values'] : [] as $i => $value) {
                $a = $amounts[$line['ratio'][0]][$value['period_end_date']] ?? null;
                $b = $amounts[$line['ratio'][1]][$value['period_end_date']] ?? null;
                if ($a !== null && $b !== null && $b > 0) {
                    $line['values'][$i]['value'] = round($a / $b * 100, 2);
                }
            }
            $match = null;
            foreach ($line['keys'] as $key) {
                if (isset($positions[$key]) && $saved[$positions[$key]]['value_kind'] === $line['value_kind']) {
                    $match = $positions[$key];
                    break;
                }
            }
            if ($match === null) {
                if (isset($line['field'])) {
                    $amounts[$line['field']] = array_column($line['values'], 'value', 'period_end_date');
                }
                unset($line['keys'], $line['field'], $line['ratio']);
                $saved[] = ['id' => $nextId--, 'sort_order' => 0] + $line;
                continue;
            }
            $known = array_flip(array_column($saved[$match]['values'], 'period_end_date'));
            foreach ($line['values'] as $value) {
                $position = $known[$value['period_end_date']] ?? null;
                if ($position === null) {
                    $saved[$match]['values'][] = $value;
                    continue;
                }
                $saved[$match]['values'][$position]['reference_report_id'] = $value['source_report_id'];
                if (abs($saved[$match]['values'][$position]['value'] - $value['value']) > 0.005) {
                    $saved[$match]['values'][$position]['replaces'] = $value['value'];
                }
            }
            usort($saved[$match]['values'], function ($a, $b) { return strcmp($a['period_end_date'], $b['period_end_date']); });
            if (isset($line['field'])) {
                $amounts[$line['field']] = array_column($saved[$match]['values'], 'value', 'period_end_date');
            }
        }
        return $saved;
    }

    /** La ligne des Fondamentaux qui porte ce nom, ou null. */
    public static function find(array $lines, string $label): ?array {
        $key = AccountTableExtractor::key($label);
        foreach ($lines as $line) {
            if ($key !== '' && in_array($key, $line['keys'], true)) {
                return $line;
            }
        }
        return null;
    }

    /**
     * Deux rapports pour la même période : une année complète plutôt qu'un
     * semestre clos en décembre, puis les comptes consolidés (chiffre
     * d'affaires plus élevé), puis le plus complet, puis le dernier publié.
     */
    private static function isBetter(array $a, array $b, string $period): bool {
        if (substr($period, 5) === '12-31') {
            $partial = function ($r) { return in_array($r['type'], ['semestriel', 'trimestriel'], true); };
            if ($partial($a) !== $partial($b)) {
                return $partial($b);
            }
        }
        $ra = $a['amounts']['revenue'] ?? 0.0;
        $rb = $b['amounts']['revenue'] ?? 0.0;
        if (abs($ra - $rb) > 0.01 * max(abs($ra), abs($rb))) {
            return $ra > $rb;
        }
        return count($a['amounts']) >= count($b['amounts']);
    }

    private static function suffixed(array $labels, string $suffix): array {
        return array_map(function ($label) use ($suffix) { return $label . $suffix; }, $labels);
    }

    private static function push(array &$lines, string $label, string $section, string $kind, array $aliases, array $values, array $origin): void {
        if (!$values) {
            return;
        }
        ksort($values);
        $lines[] = [
            'label' => $label, 'section' => $section, 'value_kind' => $kind,
            'keys' => array_map(['AccountTableExtractor', 'key'], array_merge([$label], $aliases)),
            'values' => array_values($values),
        ] + $origin;
    }

    private static function value(string $period, float $value, int $reportId): array {
        return ['period_end_date' => $period, 'value' => $value, 'source' => self::SOURCE, 'source_report_id' => $reportId];
    }

    private static function isDate(string $value): bool {
        $date = DateTime::createFromFormat('Y-m-d', $value);
        return $date && $date->format('Y-m-d') === $value;
    }

    private static function previousYear(string $period): string {
        $previous = ((int) substr($period, 0, 4) - 1) . substr($period, 4);
        return substr($period, 5) === '02-29' ? substr($previous, 0, 8) . '28' : $previous;
    }
}
