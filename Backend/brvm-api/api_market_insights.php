<?php
/**
 * Analyses propres à la BRVM — endpoint: api_market_insights.php
 *
 *   key_figures         cours, PER, rendement et capitalisation de chaque titre (cartes d'entreprise)
 *   valuation_overview  PER et rendement actuels de chaque titre face à son passé et à son secteur
 *   valuation_history   séries quotidiennes d'une entreprise, avec la médiane du secteur
 *   limit_streaks       séances à la limite de ±7,5 %, séries en cours et suites observées
 *   liquidity_exit      nombre de séances pour revendre un montant donné
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
require_once 'class/MarketAnalytics.php';
require_once 'class/BacktestEngine.php';
AuthGuard::requireAuth();

class MarketInsightsAPI {
    /** En dessous, une position dans l'historique n'a pas de sens. */
    private const MIN_HISTORY = 60;

    private $crud;
    private $analytics;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
        $this->analytics = new MarketAnalytics($this->crud);
    }

    public function handleRequest(): array {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        try {
            switch ($input['action'] ?? '') {
                case 'key_figures':
                    return ['success' => true, 'data' => $this->keyFigures()];
                case 'valuation_overview':
                    return ['success' => true, 'data' => $this->valuationOverview()];
                case 'valuation_history':
                    return ['success' => true, 'data' => $this->valuationHistory((int) ($input['company_id'] ?? 0))];
                case 'limit_streaks':
                    return ['success' => true, 'data' => $this->limitStreaks(max(20, min(600, (int) ($input['sessions'] ?? 250))))];
                case 'liquidity_exit':
                    return ['success' => true, 'data' => $this->liquidityExit(
                        max(1, (float) ($input['amount'] ?? 1000000)),
                        max(1, min(100, (float) ($input['participation_percent'] ?? 20)))
                    )];
                default:
                    throw new Exception('Action non reconnue: ' . ($input['action'] ?? ''));
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function companies(): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT c.id, c.symbol, c.name, s.name AS sector FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id WHERE c.active = 1 ORDER BY c.symbol'
        ) ?: [];
        return array_column($rows, null, 'id');
    }

    /** Situe une valeur dans une série : part des séances où elle était plus basse (0-100). */
    private static function position(?float $current, array $history): ?array {
        if ($current === null || count($history) < self::MIN_HISTORY) {
            return null;
        }
        $below = count(array_filter($history, function ($v) use ($current) { return $v < $current; }));
        return [
            'percentile' => (int) round($below / count($history) * 100),
            'median' => round(MarketAnalytics::median($history), 2),
            'min' => round(min($history), 2),
            'max' => round(max($history), 2),
            'sessions' => count($history),
        ];
    }

    /**
     * Capitalisation calculée au dernier cours : companies.market_cap n'est
     * renseignée qu'à la saisie de la fiche et ne suit pas les cotations.
     */
    private function keyFigures(): array {
        $official = $this->analytics->officialValuation();
        $rows = $this->crud->executeCustomQuery(
            'SELECT c.id, c.shares_outstanding, q.trading_date, q.close_price, q.variation_percent, q.updated_at
             FROM companies c
             LEFT JOIN stock_quotes q ON q.company_id = c.id
                AND q.trading_date = (SELECT MAX(trading_date) FROM stock_quotes WHERE company_id = c.id)
             WHERE c.active = 1 ORDER BY c.symbol'
        ) ?: [];
        return array_map(function ($row) use ($official) {
            $v = $official[(int) $row['id']] ?? null;
            $close = $row['close_price'] > 0 ? (float) $row['close_price'] : null;
            return [
                'company_id' => (int) $row['id'],
                'close_price' => $close,
                'variation_percent' => $row['variation_percent'] !== null ? round((float) $row['variation_percent'], 2) : null,
                'quote_date' => $row['trading_date'],
                'quote_updated_at' => $row['updated_at'],
                'market_cap' => $close !== null && $row['shares_outstanding'] > 0 ? $close * (float) $row['shares_outstanding'] : null,
                'per' => $v['per'] ?? null,
                'sector_per' => isset($v['sector_per']) ? round($v['sector_per'], 2) : null,
                'yield_percent' => isset($v['yield']) ? round($v['yield'], 2) : null,
                'valuation_date' => $v['date'] ?? null,
            ];
        }, $rows);
    }

    private function valuationOverview(): array {
        $official = $this->analytics->officialValuation();
        $history = [];
        foreach ($this->crud->executeCustomQuery('SELECT company_id, per, yield_net_percent FROM stock_daily_metrics') ?: [] as $row) {
            if ($row['per'] > 0) {
                $history[(int) $row['company_id']]['per'][] = (float) $row['per'];
            }
            if ($row['yield_net_percent'] > 0) {
                $history[(int) $row['company_id']]['yield'][] = (float) $row['yield_net_percent'];
            }
        }

        $rows = [];
        foreach ($this->companies() as $id => $company) {
            $v = $official[$id] ?? null;
            if ($v === null) {
                continue;
            }
            $rows[] = [
                'company_id' => (int) $id,
                'symbol' => $company['symbol'],
                'name' => $company['name'],
                'sector' => $company['sector'],
                'per' => $v['per'],
                'per_history' => self::position($v['per'], $history[$id]['per'] ?? []),
                'per_vs_sector_percent' => $v['per'] && $v['sector_per'] ? round(($v['per'] / $v['sector_per'] - 1) * 100, 1) : null,
                'sector_per' => $v['sector_per'],
                'yield_percent' => $v['yield'] !== null ? round($v['yield'], 2) : null,
                'yield_history' => self::position($v['yield'], $history[$id]['yield'] ?? []),
                'sector_yield' => $v['sector_yield'] !== null ? round($v['sector_yield'], 2) : null,
            ];
        }
        $dates = $this->crud->executeCustomQuery('SELECT MIN(trading_date) AS first_date, MAX(trading_date) AS last_date FROM stock_daily_metrics');
        return ['rows' => $rows, 'first_date' => $dates[0]['first_date'] ?? null, 'last_date' => $dates[0]['last_date'] ?? null];
    }

    private function valuationHistory(int $companyId): array {
        $companies = $this->companies();
        if (!isset($companies[$companyId])) {
            throw new Exception('Entreprise non trouvée');
        }
        $rows = $this->crud->executeCustomQuery(
            'SELECT m.company_id, m.trading_date, m.per, m.yield_net_percent FROM stock_daily_metrics m
             JOIN companies c ON c.id = m.company_id
             WHERE m.company_id = ? OR c.sector_id = (SELECT sector_id FROM companies WHERE id = ?)
             ORDER BY m.trading_date',
            [$companyId, $companyId]
        ) ?: [];
        $byDate = [];
        foreach ($rows as $row) {
            $date = $row['trading_date'];
            if ((int) $row['company_id'] === $companyId) {
                $byDate[$date]['own'] = $row;
            }
            if ($row['per'] > 0) {
                $byDate[$date]['per'][] = (float) $row['per'];
            }
            if ($row['yield_net_percent'] > 0) {
                $byDate[$date]['yield'][] = (float) $row['yield_net_percent'];
            }
        }
        $series = [];
        foreach ($byDate as $date => $day) {
            if (!isset($day['own'])) {
                continue;
            }
            $series[] = [
                'date' => $date,
                'per' => $day['own']['per'] > 0 ? (float) $day['own']['per'] : null,
                'yield_percent' => $day['own']['yield_net_percent'] !== null ? round((float) $day['own']['yield_net_percent'], 2) : null,
                'sector_per' => count($day['per'] ?? []) >= 3 ? round(MarketAnalytics::median($day['per']), 2) : null,
                'sector_yield_percent' => count($day['yield'] ?? []) >= 3 ? round(MarketAnalytics::median($day['yield']), 2) : null,
            ];
        }
        return ['symbol' => $companies[$companyId]['symbol'], 'sector' => $companies[$companyId]['sector'], 'series' => $series];
    }

    private function limitStreaks(int $sessions): array {
        $companies = $this->companies();
        $rows = $this->crud->executeCustomQuery(
            'SELECT company_id, trading_date, close_price, volume, variation_percent FROM stock_quotes
             WHERE trading_date >= ? ORDER BY company_id, trading_date',
            [$this->analytics->sessionsAgo($sessions) ?? '9999-12-31']
        ) ?: [];
        $byCompany = [];
        $lastSession = null;
        foreach ($rows as $row) {
            $byCompany[(int) $row['company_id']][] = $row;
            $lastSession = max($lastSession, $row['trading_date']);
        }
        $liquidity = $this->analytics->liquidity();

        $streaks = [];
        $next = ['up' => [], 'down' => []];
        foreach ($byCompany as $id => $days) {
            if (!isset($companies[$id])) {
                continue;
            }
            $count = count($days);
            for ($i = 0; $i < $count; $i++) {
                $direction = self::limitDirection($days[$i]);
                if ($direction === null) {
                    continue;
                }
                $start = $i;
                while ($i + 1 < $count && self::limitDirection($days[$i + 1]) === $direction) {
                    $i++;
                }
                $slice = array_slice($days, $start, $i - $start + 1);
                $after = $i + 1 < $count ? (float) $days[$i + 1]['variation_percent'] : null;
                if ($after !== null) {
                    $next[$direction][] = $after;
                }
                $base = (float) $slice[0]['close_price'] / (1 + $slice[0]['variation_percent'] / 100);
                $median = $liquidity[$id]['avg_volume'] ?? 0;
                $averageVolume = array_sum(array_column($slice, 'volume')) / count($slice);
                $streaks[] = [
                    'company_id' => $id,
                    'symbol' => $companies[$id]['symbol'],
                    'name' => $companies[$id]['name'],
                    'direction' => $direction,
                    'sessions' => count($slice),
                    'start_date' => $slice[0]['trading_date'],
                    'end_date' => end($slice)['trading_date'],
                    'active' => end($slice)['trading_date'] === $lastSession,
                    'cumulative_percent' => round(((float) end($slice)['close_price'] / $base - 1) * 100, 2),
                    'average_volume' => (int) round($averageVolume),
                    'volume_ratio' => $median > 0 ? round($averageVolume / $median, 2) : null,
                    'next_session_percent' => $after,
                ];
            }
        }
        usort($streaks, function ($a, $b) {
            return [$b['active'], $b['end_date'], $b['sessions']] <=> [$a['active'], $a['end_date'], $a['sessions']];
        });
        $summary = [];
        foreach ($next as $direction => $values) {
            $summary[$direction] = [
                'count' => count($values),
                'average_next_percent' => $values ? round(array_sum($values) / count($values), 2) : null,
                'positive_next_percent' => $values ? round(count(array_filter($values, function ($v) { return $v > 0; })) / count($values) * 100, 1) : null,
            ];
        }
        return ['streaks' => $streaks, 'summary' => $summary, 'last_session' => $lastSession, 'sessions' => $sessions];
    }

    private static function limitDirection(array $day): ?string {
        $variation = (float) $day['variation_percent'];
        if ($day['volume'] <= 0 || abs($variation) < BacktestEngine::LIMIT_PERCENT) {
            return null;
        }
        return $variation > 0 ? 'up' : 'down';
    }

    private function liquidityExit(float $amount, float $participation): array {
        $companies = $this->companies();
        $rows = [];
        foreach ($this->analytics->liquidity() as $id => $l) {
            if (!isset($companies[$id])) {
                continue;
            }
            $daily = $l['median_turnover'] * $participation / 100;
            $rows[] = [
                'company_id' => $id,
                'symbol' => $companies[$id]['symbol'],
                'name' => $companies[$id]['name'],
                'median_turnover' => round($l['median_turnover']),
                'avg_turnover' => round($l['avg_turnover']),
                'zero_volume_days' => $l['zero_volume_days'],
                'sessions' => $l['sessions'],
                'liquidity' => $l['label'],
                'days_to_exit' => $daily > 0 ? (int) ceil($amount / $daily) : null,
            ];
        }
        usort($rows, function ($a, $b) { return $b['median_turnover'] <=> $a['median_turnover']; });
        return ['rows' => $rows, 'amount' => $amount, 'participation_percent' => $participation];
    }
}

$api = new MarketInsightsAPI();
echo json_encode($api->handleRequest(), JSON_UNESCAPED_UNICODE);
