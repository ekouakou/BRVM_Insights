<?php

require_once __DIR__ . '/FundamentalAccountLines.php';

/**
 * Lignes comptables d'une ou de plusieurs sociétés, telles que les montre
 * l'onglet « Fondamentaux » : valeurs enregistrées (account_lines), complétées
 * par les chiffres des analyses de rapports. Lecture commune à cet onglet et à
 * « Leaders par secteur », pour que les deux écrans montrent les mêmes chiffres.
 *
 * Compatible PHP 7.4.
 */
class AccountHistoryReader {
    private $crud;

    public function __construct($crud) {
        $this->crud = $crud;
    }

    /**
     * @param int[] $companyIds
     * @return array<int, array> company_id => lignes et leurs valeurs, de la plus ancienne à la plus récente
     */
    public function lines(array $companyIds): array {
        if (!$companyIds) {
            return [];
        }
        $in = $this->in($companyIds);
        $values = $this->crud->executeCustomQuery(
            "SELECT v.line_id, v.period_end_date, v.value, v.source, v.source_report_id
             FROM account_line_values v JOIN account_lines l ON l.id = v.line_id
             WHERE l.company_id IN ($in) ORDER BY v.period_end_date"
        ) ?: [];
        $byLine = [];
        foreach ($values as $value) {
            $byLine[(int) $value['line_id']][] = [
                'period_end_date' => $value['period_end_date'],
                'value' => (float) $value['value'],
                'source' => $value['source'],
                'source_report_id' => $value['source_report_id'] !== null ? (int) $value['source_report_id'] : null,
            ];
        }
        $rows = $this->crud->executeCustomQuery(
            "SELECT id, company_id, label, section, value_kind, sort_order FROM account_lines
             WHERE company_id IN ($in) ORDER BY FIELD(section, 'resultat', 'bilan', 'flux', 'ratios', 'autre'), sort_order, id"
        ) ?: [];
        $saved = [];
        foreach ($rows as $line) {
            $id = (int) $line['id'];
            $saved[(int) $line['company_id']][] = [
                'id' => $id, 'label' => $line['label'], 'section' => $line['section'], 'value_kind' => $line['value_kind'],
                'sort_order' => (int) $line['sort_order'], 'values' => $byLine[$id] ?? [],
            ];
        }
        $result = [];
        foreach ($this->fundamentalLines($companyIds) as $id => $lines) {
            $result[$id] = FundamentalAccountLines::merge($saved[$id] ?? [], $lines);
        }
        return $result;
    }

    /**
     * Lignes tirées de la dernière analyse réussie de chaque rapport : celles que montre l'écran « Fondamentaux ».
     * @param int[] $companyIds
     * @return array<int, array> company_id => lignes
     */
    public function fundamentalLines(array $companyIds): array {
        if (!$companyIds) {
            return [];
        }
        $in = $this->in($companyIds);
        $companies = $this->crud->executeCustomQuery(
            "SELECT c.id, c.shares_outstanding, s.name AS sector,
                    (SELECT q.close_price FROM stock_quotes q WHERE q.company_id = c.id ORDER BY q.trading_date DESC LIMIT 1) AS last_close
             FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id WHERE c.id IN ($in)"
        ) ?: [];
        $rows = $this->crud->executeCustomQuery(
            "SELECT a.company_id, a.report_id, a.details, r.report_type
             FROM company_report_analyses a
             JOIN (SELECT MAX(id) AS id FROM company_report_analyses WHERE status = 'success' AND company_id IN ($in) GROUP BY report_id) last ON last.id = a.id
             JOIN company_reports r ON r.id = a.report_id
             ORDER BY r.publish_date, r.id"
        ) ?: [];
        $norms = $this->reportNorms($in);
        $reports = [];
        foreach ($rows as $row) {
            $details = json_decode((string) $row['details'], true);
            if (is_array($details['key_financials'] ?? null)) {
                $id = (int) $row['report_id'];
                $reports[(int) $row['company_id']][$norms[$id] ?? ''][] = ['report_id' => $id, 'report_type' => $row['report_type'], 'figures' => $details['key_financials']];
            }
        }
        $result = [];
        foreach ($companies as $company) {
            $id = (int) $company['id'];
            $marketCap = (float) $company['shares_outstanding'] * (float) $company['last_close'];
            $isBank = stripos((string) $company['sector'], 'banque') !== false;
            $result[$id] = [];
            foreach ($reports[$id] ?? [] as $norm => $ofNorm) {
                $result[$id] = array_merge($result[$id], FundamentalAccountLines::lines($ofNorm, $marketCap ?: null, $isBank, (string) $norm));
            }
        }
        return $result;
    }

    /** Norme des rapports dont les lignes enregistrées la portent dans leur nom : « Résultat net (SYSCOHADA) ». */
    private function reportNorms(string $in): array {
        $rows = $this->crud->executeCustomQuery(
            "SELECT v.source_report_id AS id FROM account_line_values v JOIN account_lines l ON l.id = v.line_id
             WHERE l.company_id IN ($in) AND v.source_report_id IS NOT NULL
             GROUP BY v.source_report_id HAVING SUM(l.label LIKE '%(SYSCOHADA)') * 2 > COUNT(*)"
        ) ?: [];
        return array_fill_keys(array_map('intval', array_column($rows, 'id')), 'SYSCOHADA');
    }

    private function in(array $companyIds): string {
        return implode(',', array_map('intval', $companyIds));
    }
}
