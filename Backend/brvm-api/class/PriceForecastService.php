<?php
/**
 * Charge les cours et calcule les prévisions de class/PriceForecast.php.
 *
 * Cours : stock_quotes (déjà ajustés des divisions de titres), complétés vers
 * le passé par les clôtures des bulletins officiels (bulletin_stock_metrics),
 * ramenées au même pied en les divisant par les divisions survenues depuis.
 * Lecture seule : rien n'est enregistré.
 *
 * Compatible PHP 7.4.
 */
require_once __DIR__ . '/PriceForecast.php';

class PriceForecastService {
    /** Séances regardées pour juger la liquidité. */
    const LIQUIDITY_SESSIONS = 60;
    /** Part de séances sans échange à partir de laquelle la valeur est dite peu liquide. */
    const ILLIQUID_SHARE = 0.25;
    /** Séances renvoyées pour le graphique. */
    const CHART_SESSIONS = 260;
    /** Prévisions passées renvoyées dans le détail. */
    const PAST_ROWS = 60;

    private $pdo;

    public function __construct($crud) {
        $this->pdo = $crud->getPdo();
    }

    /** @return array<int, array{dates:string[],closes:float[],volumes:array,first_quote:?string}> */
    private function series(?int $companyId): array {
        $where = $companyId ? ' AND company_id = ' . (int) $companyId : '';
        $series = [];
        $quotes = $this->pdo->query("SELECT company_id, trading_date, close_price, volume FROM stock_quotes WHERE close_price > 0$where ORDER BY company_id, trading_date");
        foreach ($quotes as $q) {
            $id = (int) $q['company_id'];
            if (!isset($series[$id])) {
                $series[$id] = ['dates' => [], 'closes' => [], 'volumes' => [], 'first_quote' => $q['trading_date']];
            }
            $series[$id]['dates'][] = $q['trading_date'];
            $series[$id]['closes'][] = (float) $q['close_price'];
            $series[$id]['volumes'][] = (int) $q['volume'];
        }
        $splits = [];
        foreach ($this->pdo->query('SELECT company_id, effective_date, ratio FROM stock_splits') as $s) {
            $splits[(int) $s['company_id']][] = [$s['effective_date'], (float) $s['ratio']];
        }
        $older = [];
        $rows = $this->pdo->query("SELECT company_id, publish_date, close_price FROM bulletin_stock_metrics WHERE company_id IS NOT NULL AND close_price > 0$where ORDER BY company_id, publish_date");
        foreach ($rows as $b) {
            $id = (int) $b['company_id'];
            if (isset($series[$id]) && $b['publish_date'] >= $series[$id]['first_quote']) {
                continue;
            }
            $close = (float) $b['close_price'];
            foreach ($splits[$id] ?? [] as $split) {
                if ($b['publish_date'] < $split[0] && $split[1] > 0) {
                    $close /= $split[1];
                }
            }
            $older[$id]['dates'][] = $b['publish_date'];
            $older[$id]['closes'][] = $close;
        }
        foreach ($older as $id => $o) {
            if (!isset($series[$id])) {
                continue;
            }
            $series[$id]['dates'] = array_merge($o['dates'], $series[$id]['dates']);
            $series[$id]['closes'] = array_merge($o['closes'], $series[$id]['closes']);
        }
        return $series;
    }

    private function companies(?int $companyId): array {
        $where = $companyId ? ' AND c.id = ' . (int) $companyId : '';
        return $this->pdo->query("SELECT c.id AS company_id, c.symbol, c.name, s.name AS sector_name FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id WHERE c.active = 1$where ORDER BY c.symbol")->fetchAll(PDO::FETCH_ASSOC);
    }

    /** Une prévision en cours et en pourcentage, prête à afficher. */
    private static function shape(?array $forecast, float $close): ?array {
        if ($forecast === null) {
            return null;
        }
        return [
            'direction' => $forecast['direction'],
            'up_percent' => round($forecast['up'] * 100, 1),
            'down_percent' => round($forecast['down'] * 100, 1),
            'low' => round($close * (1 + $forecast['low']), 2),
            'mid' => round($close * (1 + $forecast['mid']), 2),
            'high' => round($close * (1 + $forecast['high']), 2),
            'low_percent' => round($forecast['low'] * 100, 2),
            'mid_percent' => round($forecast['mid'] * 100, 2),
            'high_percent' => round($forecast['high'] * 100, 2),
            'cases' => $forecast['cases'],
            'similar' => $forecast['similar'],
        ];
    }

    /** Part des dernières séances sans aucun échange. */
    private static function idleShare(array $volumes): ?float {
        $recent = array_slice($volumes, -self::LIQUIDITY_SESSIONS);
        if (count($recent) < 20) {
            return null;
        }
        $idle = count(array_filter($recent, function ($v) {
            return $v <= 0;
        }));
        return $idle / count($recent);
    }

    private function row(array $company, ?array $serie, bool $withPast): array {
        $row = [
            'company_id' => (int) $company['company_id'],
            'symbol' => $company['symbol'],
            'name' => $company['name'],
            'sector_name' => $company['sector_name'],
            'close' => null,
            'close_date' => null,
            'sessions' => $serie ? count($serie['dates']) : 0,
            'history_start' => $serie ? $serie['dates'][0] : null,
            'features' => null,
            'idle_percent' => null,
            'illiquid' => false,
            'horizons' => [],
            'missing' => null,
        ];
        if (!$serie || count($serie['dates']) < PriceForecast::MIN_HISTORY) {
            $row['missing'] = 'Historique de cours trop court pour prévoir';
            return $row;
        }
        $n = count($serie['dates']);
        $close = $serie['closes'][$n - 1];
        $row['close'] = $close;
        $row['close_date'] = $serie['dates'][$n - 1];
        $idle = self::idleShare($serie['volumes']);
        $row['idle_percent'] = $idle === null ? null : round($idle * 100, 1);
        $row['illiquid'] = $idle !== null && $idle >= self::ILLIQUID_SHARE;
        foreach (PriceForecast::HORIZONS as $code => $days) {
            $result = PriceForecast::evaluate($serie['dates'], $serie['closes'], $days);
            $row['features'] = $result['features'];
            $entry = ['days' => $days, 'forecast' => self::shape($result['current'], $close), 'backtest' => $result['backtest']];
            if ($withPast) {
                $entry['past'] = array_slice($result['past'], -self::PAST_ROWS);
            }
            $row['horizons'][$code] = $entry;
        }
        return $row;
    }

    /** Toute la cote, les trois horizons. */
    public function overview(): array {
        $series = $this->series(null);
        $rows = [];
        $lastDate = null;
        foreach ($this->companies(null) as $company) {
            $row = $this->row($company, $series[(int) $company['company_id']] ?? null, false);
            if ($row['close_date'] !== null && ($lastDate === null || $row['close_date'] > $lastDate)) {
                $lastDate = $row['close_date'];
            }
            $rows[] = $row;
        }
        return ['session_date' => $lastDate, 'method' => self::method(), 'companies' => $rows];
    }

    /** Une société : prévisions, cours récents pour le graphique, prévisions passées face au réel. */
    public function detail(int $companyId): array {
        $companies = $this->companies($companyId);
        if (!$companies) {
            throw new Exception('Société introuvable');
        }
        $series = $this->series($companyId);
        $serie = $series[$companyId] ?? null;
        $row = $this->row($companies[0], $serie, true);
        $chart = [];
        if ($serie) {
            $from = max(0, count($serie['dates']) - self::CHART_SESSIONS);
            for ($i = $from; $i < count($serie['dates']); $i++) {
                $chart[] = ['date' => $serie['dates'][$i], 'close' => $serie['closes'][$i]];
            }
        }
        return ['method' => self::method(), 'company' => $row, 'closes' => $chart];
    }

    /** Les réglages de la méthode, pour que l'écran les dise sans les recopier. */
    private static function method(): array {
        return [
            'horizons' => PriceForecast::HORIZONS,
            'call_share_percent' => PriceForecast::CALL_SHARE * 100,
            'range_coverage_percent' => PriceForecast::COVERAGE * 100,
            'min_cases' => PriceForecast::MIN_CASES,
            'min_calls' => PriceForecast::MIN_CALLS,
            'illiquid_percent' => self::ILLIQUID_SHARE * 100,
        ];
    }
}
