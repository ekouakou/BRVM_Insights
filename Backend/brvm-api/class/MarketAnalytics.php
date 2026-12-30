<?php
require_once __DIR__ . '/ReturnsCalculator.php';

/**
 * Lectures de marché partagées par le screener, les signaux, le score
 * composite, les métriques de risque et le portefeuille. Remplace les copies
 * de ces calculs qui vivaient dans chaque api_*.php.
 */
class MarketAnalytics {
    /** Séances utilisées pour mesurer la liquidité et la volatilité. */
    public const LIQUIDITY_SESSIONS = 30;
    public const VOLATILITY_SESSIONS = 60;
    /** En dessous, une position dans l'historique n'a pas de sens. */
    public const MIN_HISTORY = 60;

    private $crud;

    public function __construct(DynamiqueCrud $crud) {
        $this->crud = $crud;
    }

    /**
     * Classe un titre selon la valeur échangée par jour (FCFA) : 500 titres
     * à 50 FCFA et 500 titres à 35 000 FCFA ne représentent pas la même liquidité.
     */
    public static function liquidityLabel(float $medianTurnover, float $zeroRatio): string {
        if ($zeroRatio > 0.3 || $medianTurnover < 500000) {
            return 'Illiquide';
        }
        if ($medianTurnover < 5000000) {
            return 'Faible';
        }
        return $medianTurnover < 30000000 ? 'Moyenne' : 'Élevée';
    }

    public static function median(array $values): ?float {
        if (!$values) {
            return null;
        }
        sort($values);
        $middle = intdiv(count($values), 2);
        return count($values) % 2 ? (float) $values[$middle] : ($values[$middle - 1] + $values[$middle]) / 2;
    }

    /** Date de la N-ième dernière séance : une fenêtre en séances reste pleine même si la synchro a du retard. */
    public function sessionsAgo(int $sessions, ?string $endDate = null): ?string {
        $rows = $this->crud->executeCustomQuery(
            'SELECT DISTINCT trading_date FROM stock_quotes WHERE trading_date <= ? ORDER BY trading_date DESC LIMIT ?',
            [$endDate ?? date('Y-m-d'), $sessions]
        ) ?: [];
        return $rows ? end($rows)['trading_date'] : null;
    }

    /** @return array<int, array{median_turnover: float, avg_turnover: float, avg_volume: float, zero_volume_days: int, sessions: int, label: string}> */
    public function liquidity(int $sessions = self::LIQUIDITY_SESSIONS, ?string $endDate = null): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT company_id, volume, volume * close_price AS turnover FROM stock_quotes WHERE trading_date >= ? AND trading_date <= ?',
            [$this->sessionsAgo($sessions, $endDate) ?? '9999-12-31', $endDate ?? date('Y-m-d')]
        ) ?: [];
        $byCompany = [];
        foreach ($rows as $row) {
            $byCompany[(int) $row['company_id']]['turnover'][] = (float) $row['turnover'];
            $byCompany[(int) $row['company_id']]['volume'][] = (float) $row['volume'];
        }
        $result = [];
        foreach ($byCompany as $id => $series) {
            $count = count($series['volume']);
            $zero = count(array_filter($series['volume'], function ($v) { return $v <= 0; }));
            $median = self::median($series['turnover']);
            $result[$id] = [
                'median_turnover' => $median,
                'avg_turnover' => array_sum($series['turnover']) / $count,
                'avg_volume' => array_sum($series['volume']) / $count,
                'zero_volume_days' => $zero,
                'sessions' => $count,
                'label' => self::liquidityLabel($median, $zero / $count),
            ];
        }
        return $result;
    }

    /** @return array<int, string> company_id => Illiquide/Faible/Moyenne/Élevée */
    public function liquidityLabels(): array {
        return array_map(function ($row) { return $row['label']; }, $this->liquidity());
    }

    /**
     * Dividendes nets payés sur ]début ; fin], ajustés des divisions.
     * @return array<int, array<int, array{date: string, amount: float}>>
     */
    public function dividends(string $startDate, string $endDate): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT company_id, payment_date, net_amount FROM company_dividends WHERE payment_date > ? AND payment_date <= ? ORDER BY payment_date',
            [$startDate, $endDate]
        ) ?: [];
        $result = [];
        foreach ($rows as $row) {
            $result[(int) $row['company_id']][] = ['date' => $row['payment_date'], 'amount' => (float) $row['net_amount']];
        }
        return $result;
    }

    /**
     * Performance par entreprise sur la période, avec et sans dividendes nets réinvestis.
     * @return array<int, array{price: float, total: float}>
     */
    public function performance(string $startDate, string $endDate): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT company_id, trading_date, close_price FROM stock_quotes WHERE trading_date >= ? AND trading_date <= ? ORDER BY company_id, trading_date',
            [$startDate, $endDate]
        ) ?: [];
        $series = [];
        foreach ($rows as $row) {
            $series[(int) $row['company_id']]['dates'][] = $row['trading_date'];
            $series[(int) $row['company_id']]['closes'][] = (float) $row['close_price'];
        }
        $dividends = $this->dividends($startDate, $endDate);
        $result = [];
        foreach ($series as $id => $s) {
            if ($s['closes'][0] <= 0) {
                continue;
            }
            $total = ReturnsCalculator::totalReturnSeries($s['dates'], $s['closes'], $dividends[$id] ?? []);
            $result[$id] = [
                'price' => round((end($s['closes']) / $s['closes'][0] - 1) * 100, 2),
                'total' => round((end($total) / $total[0] - 1) * 100, 2),
            ];
        }
        return $result;
    }

    /**
     * Performance de l'indice sur la période : BRVM Composite Total Return
     * (dividendes inclus) s'il couvre la période, sinon l'indice prix.
     * @return array{percent: float, code: string}|null
     */
    public function benchmark(string $startDate, string $endDate): ?array {
        $first = $this->crud->executeCustomQuery('SELECT MIN(trading_date) AS d FROM stock_quotes WHERE trading_date >= ?', [$startDate]);
        $firstSession = $first[0]['d'] ?? $startDate;
        foreach (['BRVM-COMPOSITE-TOTAL-RETURN', 'BRVM-COMPOSITE'] as $code) {
            $rows = $this->indexSeries($code, $startDate, $endDate);
            // Tolérance d'une semaine : une valeur manquante en début de période ne disqualifie pas l'indice.
            if (count($rows) >= 2 && $rows[0]['value'] > 0 && strtotime($rows[0]['date']) - strtotime($firstSession) <= 7 * 86400) {
                return ['percent' => round((end($rows)['value'] / $rows[0]['value'] - 1) * 100, 2), 'code' => $code];
            }
        }
        return null;
    }

    /** @return array<int, array{date: string, value: float}> */
    public function indexSeries(string $code, string $startDate, string $endDate): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT iv.trading_date, iv.close_value FROM index_values iv JOIN market_indices mi ON mi.id = iv.index_id
             WHERE mi.code = ? AND iv.trading_date >= ? AND iv.trading_date <= ? ORDER BY iv.trading_date',
            [$code, $startDate, $endDate]
        ) ?: [];
        return array_map(function ($r) { return ['date' => $r['trading_date'], 'value' => (float) $r['close_value']]; }, $rows);
    }

    /**
     * Dernier PER et rendement net officiels (bulletin), avec la médiane du secteur.
     * @return array<int, array{per: ?float, yield: ?float, sector_per: ?float, sector_yield: ?float, date: string}>
     */
    public function officialValuation(): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT m.company_id, m.trading_date, m.per, m.yield_net_percent, c.sector_id
             FROM stock_daily_metrics m JOIN companies c ON c.id = m.company_id
             WHERE m.trading_date = (SELECT MAX(trading_date) FROM stock_daily_metrics) AND c.active = 1'
        ) ?: [];
        $sectors = [];
        foreach ($rows as $row) {
            if ($row['per'] > 0) {
                $sectors[$row['sector_id']]['per'][] = (float) $row['per'];
            }
            if ($row['yield_net_percent'] > 0) {
                $sectors[$row['sector_id']]['yield'][] = (float) $row['yield_net_percent'];
            }
        }
        $result = [];
        foreach ($rows as $row) {
            $sector = $row['sector_id'] !== null ? ($sectors[$row['sector_id']] ?? []) : [];
            $result[(int) $row['company_id']] = [
                'per' => $row['per'] > 0 ? (float) $row['per'] : null,
                'yield' => $row['yield_net_percent'] !== null ? (float) $row['yield_net_percent'] : null,
                // Une médiane sur moins de 3 titres ne représente pas un secteur.
                'sector_per' => count($sector['per'] ?? []) >= 3 ? self::median($sector['per']) : null,
                'sector_yield' => count($sector['yield'] ?? []) >= 3 ? self::median($sector['yield']) : null,
                'date' => $row['trading_date'],
            ];
        }
        return $result;
    }

    /** Situe une valeur dans une série : part des séances où elle était plus basse (0-100). */
    public static function position(?float $current, array $history): ?array {
        if ($current === null || count($history) < self::MIN_HISTORY) {
            return null;
        }
        $below = count(array_filter($history, function ($v) use ($current) { return $v < $current; }));
        return [
            'percentile' => (int) round($below / count($history) * 100),
            'median' => round(self::median($history), 2),
            'min' => round(min($history), 2),
            'max' => round(max($history), 2),
            'sessions' => count($history),
        ];
    }

    /**
     * PER et rendement officiels situés dans le passé de chaque titre.
     * @param array $official résultat de officialValuation()
     * @return array<int, array{per: ?array, yield: ?array}>
     */
    public function valuationPositions(array $official): array {
        $history = [];
        foreach ($this->crud->executeCustomQuery('SELECT company_id, per, yield_net_percent FROM stock_daily_metrics') ?: [] as $row) {
            if ($row['per'] > 0) {
                $history[(int) $row['company_id']]['per'][] = (float) $row['per'];
            }
            if ($row['yield_net_percent'] > 0) {
                $history[(int) $row['company_id']]['yield'][] = (float) $row['yield_net_percent'];
            }
        }
        $result = [];
        foreach ($official as $id => $v) {
            $result[$id] = ['per' => self::position($v['per'], $history[$id]['per'] ?? []), 'yield' => self::position($v['yield'], $history[$id]['yield'] ?? [])];
        }
        return $result;
    }

    /**
     * Stabilité 0-100 : rang inverse de la volatilité récente parmi les titres de la cote (100 = le moins volatil).
     * @return array<int, float>
     */
    public function stabilityScores(): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT company_id, close_price, volume FROM stock_quotes WHERE trading_date >= ? ORDER BY company_id, trading_date',
            [$this->sessionsAgo(self::VOLATILITY_SESSIONS) ?? '9999-12-31']
        ) ?: [];
        $closes = [];
        $traded = [];
        foreach ($rows as $row) {
            $closes[(int) $row['company_id']][] = (float) $row['close_price'];
            $traded[(int) $row['company_id']] = ($traded[(int) $row['company_id']] ?? 0) + ($row['volume'] > 0 ? 1 : 0);
        }
        $volatility = [];
        foreach ($closes as $id => $series) {
            // Un titre qui ne s'échange pas n'est pas « stable », son cours est simplement figé.
            if (count($series) >= 20 && $traded[$id] >= count($series) * 0.7) {
                $volatility[$id] = ReturnsCalculator::stdDev(ReturnsCalculator::dailyLogReturns($series));
            }
        }
        arsort($volatility);
        $scores = [];
        $rank = 0;
        foreach ($volatility as $id => $value) {
            $scores[$id] = count($volatility) > 1 ? round($rank++ / (count($volatility) - 1) * 100, 1) : 50.0;
        }
        return $scores;
    }
}
