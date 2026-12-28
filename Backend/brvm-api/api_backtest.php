<?php
/**
 * API de backtesting — endpoint: api_backtest.php
 *
 *   run     simule une règle sur une entreprise et la compare à « acheter et garder »
 *   market  applique la même règle à toute la cote : une règle qui ne marche que sur un titre relève du hasard
 *
 * Les conditions d'exécution (lendemain, frais, volume, limites de cotation)
 * sont dans class/BacktestEngine.php. « Acheter et garder » subit les mêmes.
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
require_once 'class/BacktestEngine.php';
require_once 'class/MarketAnalytics.php';
AuthGuard::requireAuth();

class BacktestAPI {
    /** En dessous, le résultat est affiché mais signalé comme peu fiable. */
    private const MIN_TRADING_DAYS_FOR_RELIABILITY = 60;
    private const ALLOWED_SMA_PERIODS = ['10', '20', '50', '200'];
    private const DEFAULT_CAPITAL = 1000000;
    /** Hypothèse de frais par ordre (courtage SGI, BRVM, DC/BR, taxe) : à ajuster selon sa SGI. */
    private const DEFAULT_FEE_PERCENT = 1.2;
    private const DEFAULT_PARTICIPATION_PERCENT = 20;

    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest() {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = $input['action'] ?? $_GET['action'] ?? '';

        try {
            switch ($action) {
                case 'run':
                    return $this->run($input);
                case 'market':
                    return $this->market($input);
                default:
                    throw new Exception("Action non reconnue: $action");
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function run(array $input): array {
        $companyId = (int) ($input['company_id'] ?? 0);
        $company = $companyId
            ? $this->crud->find('companies', ['id' => $companyId])
            : $this->crud->find('companies', ['symbol' => $input['symbol'] ?? '']);
        if (empty($company)) {
            throw new Exception("Entreprise non trouvée");
        }
        $companyId = (int) $company[0]['id'];
        $config = $this->config($input);

        $rows = $this->loadRows($config, $companyId)[$companyId] ?? [];
        if (count($rows) < 2) {
            throw new Exception("Historique insuffisant sur cette période (minimum 2 séances).");
        }
        $dividends = (new MarketAnalytics($this->crud))->dividends($config['start_date'], $config['end_date'])[$companyId] ?? [];
        $result = $this->simulate($rows, $dividends, $config);

        $trades = $result['strategy']['trades'];
        $winning = count(array_filter($trades, function ($t) { return $t['return_percent'] > 0; }));
        $curve = [];
        foreach ($result['strategy']['curve'] as $i => $point) {
            $curve[] = [
                'date' => $point['date'],
                'strategy_equity_base100' => round($point['equity'], 2),
                'buy_hold_equity_base100' => round($result['buy_hold']['curve'][$i]['equity'], 2),
            ];
        }

        return ['success' => true, 'data' => [
            'company_id' => $companyId,
            'symbol' => $company[0]['symbol'],
            'name' => $company[0]['name'],
            'rule' => $config['rule'],
            'rule_params' => $config['rule_params'],
            'start_date' => $config['start_date'],
            'end_date' => $config['end_date'],
            'execution' => $config['execution'],
            'trading_days' => count($rows),
            'insufficient_history' => count($rows) < self::MIN_TRADING_DAYS_FOR_RELIABILITY,
            'min_trading_days_for_reliability' => self::MIN_TRADING_DAYS_FOR_RELIABILITY,
            'equity_curve' => $curve,
            'trades' => $trades,
            'total_trades' => count($trades),
            'winning_trades' => $winning,
            'win_rate_percent' => $trades ? round($winning / count($trades) * 100, 1) : null,
            'avg_trade_return_percent' => $trades ? round(array_sum(array_column($trades, 'return_percent')) / count($trades), 2) : null,
            'strategy_return_percent' => $result['strategy']['return_percent'],
            'buy_hold_return_percent' => $result['buy_hold']['return_percent'],
            'fees_percent' => $result['strategy']['fees_percent'],
            'dividends_percent' => $result['strategy']['dividends_percent'],
            'delayed_sessions' => $result['strategy']['delayed_sessions'],
            'open_position' => $result['strategy']['open_position'],
        ]];
    }

    private function market(array $input): array {
        $config = $this->config($input);
        $dividends = (new MarketAnalytics($this->crud))->dividends($config['start_date'], $config['end_date']);
        $companies = [];
        foreach ($this->crud->executeCustomQuery('SELECT id, symbol, name FROM companies WHERE active = 1') ?: [] as $c) {
            $companies[(int) $c['id']] = $c;
        }

        $result = [];
        foreach ($this->loadRows($config) as $companyId => $rows) {
            if (!isset($companies[$companyId]) || count($rows) < self::MIN_TRADING_DAYS_FOR_RELIABILITY) {
                continue;
            }
            $simulation = $this->simulate($rows, $dividends[$companyId] ?? [], $config);
            $strategy = $simulation['strategy'];
            $result[] = [
                'company_id' => $companyId,
                'symbol' => $companies[$companyId]['symbol'],
                'name' => $companies[$companyId]['name'],
                'trades' => count($strategy['trades']) + ($strategy['open_position'] ? 1 : 0),
                'strategy_return_percent' => $strategy['return_percent'],
                'buy_hold_return_percent' => $simulation['buy_hold']['return_percent'],
                'excess_percent' => round($strategy['return_percent'] - $simulation['buy_hold']['return_percent'], 2),
                'fees_percent' => $strategy['fees_percent'],
            ];
        }
        usort($result, function ($a, $b) { return $b['excess_percent'] <=> $a['excess_percent']; });
        $better = count(array_filter($result, function ($r) { return $r['excess_percent'] > 0; }));

        return ['success' => true, 'data' => [
            'rows' => $result,
            'companies' => count($result),
            'beats_buy_hold' => $better,
            'median_strategy_percent' => MarketAnalytics::median(array_column($result, 'strategy_return_percent')),
            'median_buy_hold_percent' => MarketAnalytics::median(array_column($result, 'buy_hold_return_percent')),
            'start_date' => $config['start_date'],
            'end_date' => $config['end_date'],
            'execution' => $config['execution'],
        ]];
    }

    private function config(array $input): array {
        $rule = $input['rule'] ?? 'signal_score';
        if (!in_array($rule, ['signal_score', 'golden_cross'], true)) {
            throw new Exception("Règle non reconnue: $rule (attendu: signal_score ou golden_cross)");
        }
        $fast = (string) ($input['fast_sma'] ?? '10');
        $slow = (string) ($input['slow_sma'] ?? '20');
        $fast = in_array($fast, self::ALLOWED_SMA_PERIODS, true) ? $fast : '10';
        $slow = in_array($slow, self::ALLOWED_SMA_PERIODS, true) ? $slow : '20';
        if ($rule === 'golden_cross' && $fast === $slow) {
            throw new Exception("Les deux moyennes mobiles doivent être de périodes différentes");
        }
        return [
            'rule' => $rule,
            'rule_params' => $rule === 'golden_cross'
                ? ['fast_sma' => $fast, 'slow_sma' => $slow]
                : ['buy_threshold' => (int) ($input['buy_threshold'] ?? 1), 'sell_threshold' => (int) ($input['sell_threshold'] ?? -1)],
            'start_date' => $input['start_date'] ?? date('Y-m-d', strtotime('-365 days')),
            'end_date' => $input['end_date'] ?? date('Y-m-d'),
            'execution' => [
                'capital' => max(10000, (float) ($input['capital'] ?? self::DEFAULT_CAPITAL)),
                'fee_percent' => max(0, min(10, (float) ($input['fee_percent'] ?? self::DEFAULT_FEE_PERCENT))),
                'participation_percent' => max(1, min(100, (float) ($input['participation_percent'] ?? self::DEFAULT_PARTICIPATION_PERCENT))),
            ],
        ];
    }

    /** @return array<int, array> séances par entreprise, ordre chronologique */
    private function loadRows(array $config, ?int $companyId = null): array {
        $rows = $this->crud->executeCustomQuery("
            SELECT sq.company_id, sq.trading_date, sq.open_price, sq.close_price, sq.volume, sq.variation_percent,
                   ti.rsi_14, ti.macd_line, ti.macd_signal, ti.sma_10, ti.sma_20, ti.sma_50, ti.sma_200, ti.bb_upper, ti.bb_lower
            FROM stock_quotes sq
            LEFT JOIN technical_indicators ti ON ti.company_id = sq.company_id AND ti.trading_date = sq.trading_date
            WHERE sq.trading_date >= ? AND sq.trading_date <= ?" . ($companyId ? ' AND sq.company_id = ?' : '') . "
            ORDER BY sq.company_id, sq.trading_date",
            array_merge([$config['start_date'], $config['end_date']], $companyId ? [$companyId] : [])) ?: [];
        $byCompany = [];
        foreach ($rows as $row) {
            $byCompany[(int) $row['company_id']][] = $row;
        }
        return $byCompany;
    }

    private function simulate(array $rows, array $dividends, array $config): array {
        $signals = $config['rule'] === 'golden_cross'
            ? $this->crossSignals($rows, 'sma_' . $config['rule_params']['fast_sma'], 'sma_' . $config['rule_params']['slow_sma'])
            : $this->scoreSignals($rows, $config['rule_params']['buy_threshold'], $config['rule_params']['sell_threshold']);

        $sessions = [];
        foreach ($rows as $i => $row) {
            $sessions[] = [
                'date' => $row['trading_date'],
                'open' => (float) $row['open_price'],
                'close' => (float) $row['close_price'],
                'volume' => (float) $row['volume'],
                'variation' => $row['variation_percent'] !== null ? (float) $row['variation_percent'] : null,
                'signal' => $signals[$i],
            ];
        }
        $hold = $sessions;
        foreach ($hold as $i => $session) {
            $hold[$i]['signal'] = $i === 0 ? 'buy' : null;
        }
        return [
            'strategy' => BacktestEngine::simulate($sessions, $dividends, $config['execution']),
            'buy_hold' => BacktestEngine::simulate($hold, $dividends, $config['execution']),
        ];
    }

    private function scoreSignals(array $rows, int $buyThreshold, int $sellThreshold): array {
        $signals = [];
        foreach ($rows as $row) {
            $score = $this->computeScore($row);
            $signals[] = $score === null ? null : ($score >= $buyThreshold ? 'buy' : ($score <= $sellThreshold ? 'sell' : null));
        }
        return $signals;
    }

    /** Achat au croisement haussier de la moyenne rapide sur la lente, vente au croisement baissier. */
    private function crossSignals(array $rows, string $fast, string $slow): array {
        $signals = [];
        $previous = null;
        foreach ($rows as $row) {
            $signal = null;
            if ($row[$fast] !== null && $row[$slow] !== null) {
                $sign = (float) $row[$fast] <=> (float) $row[$slow];
                if ($sign !== 0) {
                    if ($previous !== null && $sign !== $previous) {
                        $signal = $sign > 0 ? 'buy' : 'sell';
                    }
                    $previous = $sign;
                }
            }
            $signals[] = $signal;
        }
        return $signals;
    }

    /**
     * Score composite -2..+2 — dupliqué de api_signals.php::buildSignal()
     * (voir note en tête de fichier), sans le contexte liquidité/ATR (pas
     * nécessaire pour rejouer une règle mécanique jour par jour).
     */
    private function computeScore($row) {
        $sum = 0;
        $count = 0;

        if ($row['rsi_14'] !== null) {
            $rsi = (float) $row['rsi_14'];
            $sum += $rsi < 30 ? 1 : ($rsi > 70 ? -1 : 0);
            $count++;
        }

        if ($row['macd_line'] !== null && $row['macd_signal'] !== null) {
            $macdLine = (float) $row['macd_line'];
            $macdSignal = (float) $row['macd_signal'];
            $sum += $macdLine > $macdSignal ? 1 : ($macdLine < $macdSignal ? -1 : 0);
            $count++;
        }

        $sma = $row['sma_20'] !== null ? $row['sma_20'] : $row['sma_10'];
        if ($sma !== null && $row['close_price'] !== null) {
            $close = (float) $row['close_price'];
            $smaValue = (float) $sma;
            $sum += $close > $smaValue ? 1 : ($close < $smaValue ? -1 : 0);
            $count++;
        }

        if ($row['bb_upper'] !== null && $row['bb_lower'] !== null && $row['close_price'] !== null) {
            $close = (float) $row['close_price'];
            if ($close < (float) $row['bb_lower']) {
                $sum += 1;
            } elseif ($close > (float) $row['bb_upper']) {
                $sum -= 1;
            }
            $count++;
        }

        if ($count === 0) {
            return null;
        }

        return max(-2, min(2, (int) round(($sum / $count) * 2)));
    }
}

// Exécution
$api = new BacktestAPI();
$response = $api->handleRequest();
echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
