<?php
require_once __DIR__ . '/MarketAnalytics.php';
require_once __DIR__ . '/CompanyTagRules.php';

/**
 * Recalcule les étiquettes d'entreprise qui suivent les données : charge ce
 * dont les règles ont besoin, puis écrit seulement les différences. Appelé
 * une fois par jour par le cron et à la demande depuis l'application.
 */
class CompanyTagService {
    private $crud;

    public function __construct(DynamiqueCrud $crud) {
        $this->crud = $crud;
    }

    private function rows($sql, $params = []) {
        return $this->crud->executeCustomQuery($sql, $params) ?: [];
    }

    /** @return array<string, array<int, string>|null> code d'étiquette => sociétés voulues (null = règle indécidable) */
    public function desired(): array {
        $profiles = [];
        foreach ($this->rows(
            "SELECT c.id, s.name AS sector, c.listing_status, c.is_seasonal, c.parent_group_name, c.is_trading_company, p.cyclicality_level, p.commodity_reference
             FROM companies c
             LEFT JOIN sectors s ON s.id = c.sector_id
             LEFT JOIN company_cyclicality_profile p ON p.company_id = c.id
             WHERE c.active = 1"
        ) as $row) {
            $profiles[(int) $row['id']] = $row;
        }
        $desired = $profiles ? CompanyTagRules::fromProfiles($profiles) : [];

        $analytics = new MarketAnalytics($this->crud);
        $desired['peu_liquide'] = CompanyTagRules::illiquid(array_intersect_key($analytics->liquidity(), $profiles));

        $yields = [];
        foreach ($analytics->officialValuation() as $companyId => $valuation) {
            $yields[$companyId] = $valuation['yield'];
        }
        $paidYears = [];
        foreach ($this->rows("SELECT company_id, YEAR(payment_date) AS y FROM company_dividends WHERE net_amount > 0 GROUP BY company_id, YEAR(payment_date)") as $row) {
            $paidYears[(int) $row['company_id']][] = (int) $row['y'];
        }
        $desired['rendement'] = CompanyTagRules::incomeStocks($yields, $paidYears, (int) date('Y'));

        $reports = $this->reportsByCompany(array_keys($profiles));
        $desired['retournement'] = CompanyTagRules::turnarounds($reports);
        $desired['croissance'] = CompanyTagRules::growers($reports);
        return $desired;
    }

    /**
     * Chiffres clés des rapports analysés, du plus récent au plus ancien.
     * Quand un rapport a plusieurs analyses, la plus récente passe d'abord :
     * c'est elle que retient CompanyTagRules::annualExercises().
     */
    private function reportsByCompany(array $companyIds): array {
        $result = [];
        $active = array_flip($companyIds);
        foreach ($this->rows(
            "SELECT a.company_id, a.details
             FROM company_report_analyses a JOIN company_reports r ON r.id = a.report_id
             WHERE a.status = 'success'
             ORDER BY a.company_id, r.publish_date DESC, a.id DESC"
        ) as $row) {
            $companyId = (int) $row['company_id'];
            $details = json_decode((string) $row['details'], true);
            $financials = is_array($details) ? ($details['key_financials'] ?? null) : null;
            if (!isset($active[$companyId]) || !is_array($financials)) {
                continue;
            }
            $result[$companyId][] = [
                'period_end_date' => $financials['period_end_date'] ?? null,
                'revenue' => $financials['revenue'] ?? null,
                'revenue_prior_year' => $financials['revenue_prior_year'] ?? null,
                'net_income' => $financials['net_income'] ?? null,
                'net_income_prior_year' => $financials['net_income_prior_year'] ?? null,
            ];
        }
        return $result;
    }

    /**
     * @return array{added: int, updated: int, removed: int, skipped: string[], tags: array<string, array{added: int, updated: int, removed: int}>}
     */
    public function recompute(): array {
        $desired = $this->desired();
        $summary = ['added' => 0, 'updated' => 0, 'removed' => 0, 'skipped' => [], 'tags' => []];
        $tagIds = [];
        foreach ($this->rows("SELECT id, code FROM company_tags") as $row) {
            $tagIds[$row['code']] = (int) $row['id'];
        }
        $pdo = $this->crud->getPdo();
        $insert = $pdo->prepare("INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source) VALUES (?, ?, ?, 'auto')");
        $update = $pdo->prepare("UPDATE company_tag_links SET note = ? WHERE company_id = ? AND tag_id = ? AND source = 'auto'");
        $delete = $pdo->prepare("DELETE FROM company_tag_links WHERE company_id = ? AND tag_id = ? AND source = 'auto'");

        foreach ($desired as $code => $companies) {
            if (!isset($tagIds[$code])) {
                continue;
            }
            if ($companies === null) {
                $summary['skipped'][] = $code;
                continue;
            }
            $existing = [];
            foreach ($this->rows("SELECT company_id, source, note FROM company_tag_links WHERE tag_id = ?", [$tagIds[$code]]) as $row) {
                $existing[(int) $row['company_id']] = $row;
            }
            $plan = CompanyTagRules::plan($companies, $existing);
            foreach ($plan['add'] as $companyId => $note) {
                $insert->execute([$companyId, $tagIds[$code], mb_substr($note, 0, 500)]);
            }
            foreach ($plan['update'] as $companyId => $note) {
                $update->execute([mb_substr($note, 0, 500), $companyId, $tagIds[$code]]);
            }
            foreach ($plan['remove'] as $companyId) {
                $delete->execute([$companyId, $tagIds[$code]]);
            }
            $counts = ['added' => count($plan['add']), 'updated' => count($plan['update']), 'removed' => count($plan['remove'])];
            $summary['tags'][$code] = $counts;
            foreach ($counts as $key => $value) {
                $summary[$key] += $value;
            }
        }
        return $summary;
    }
}
