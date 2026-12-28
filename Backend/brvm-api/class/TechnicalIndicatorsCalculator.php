<?php
/**
 * Calcule les indicateurs techniques quotidiens et les persiste dans la table
 * `technical_indicators`, pour éviter de tout recalculer à la volée à chaque
 * appel API et permettre l'historisation / le backtesting.
 *
 * api_technical_indicators.php (calcul à la volée) utilise les mêmes formules ;
 * le RSI et le lissage de l'ADX y viennent directement de cette classe.
 */
class TechnicalIndicatorsCalculator {
    private $crud;

    /** Nombre max de cotations historiques chargées (suffisant pour SMA200) */
    private const MAX_HISTORY = 260;

    public function __construct(DynamiqueCrud $crud) {
        $this->crud = $crud;
    }

    /**
     * Calcule et persiste les indicateurs pour une entreprise à une date donnée.
     *
     * @return bool true si les indicateurs ont été calculés (même partiellement)
     */
    public function computeAndPersist($companyId, $tradingDate) {
        $quotes = $this->getHistoricalQuotes($companyId, $tradingDate, self::MAX_HISTORY);

        if (count($quotes) < 2) {
            return false; // Pas assez d'historique pour calculer quoi que ce soit d'utile
        }

        $indicators = ['company_id' => $companyId, 'trading_date' => $tradingDate]
            + $this->computeSeriesIndicators($quotes)
            + [
                'obv' => $this->computeOBV($companyId, $quotes),
                'vwap' => $this->computeVWAP($companyId, $tradingDate),
            ];

        // Retirer les valeurs null pour ne pas écraser d'anciennes valeurs avec du vide
        // lors d'un merge, mais les garder pour un premier insert (colonnes nullable).
        $existing = $this->crud->find('technical_indicators', [
            'company_id' => $companyId,
            'trading_date' => $tradingDate
        ]);

        if (!empty($existing)) {
            $this->crud->merge('technical_indicators', $indicators, [
                'company_id' => $companyId,
                'trading_date' => $tradingDate
            ]);
        } else {
            $this->crud->persist('technical_indicators', $indicators);
        }

        return true;
    }

    /**
     * Recalcule tous les indicateurs d'une entreprise en mémoire, après un
     * import d'historique ou une division d'actions. $from limite la réécriture
     * aux séances à partir de cette date (les précédentes n'en dépendent pas).
     *
     * @return int nombre de séances recalculées
     */
    public function rebuildCompany(int $companyId, ?string $from = null): int {
        $quotes = $this->getHistoricalQuotes($companyId, '9999-12-31', 100000);
        $vwaps = [];
        $rows = $this->crud->executeCustomQuery('
            SELECT DATE(quote_datetime) AS day, SUM(price * volume) / NULLIF(SUM(volume), 0) AS vwap
            FROM intraday_quotes WHERE company_id = ? GROUP BY DATE(quote_datetime)', [$companyId]) ?: [];
        foreach ($rows as $row) {
            $vwaps[$row['day']] = $row['vwap'];
        }

        $pdo = $this->crud->getPdo();
        $columns = ['sma_10', 'sma_20', 'sma_50', 'sma_200', 'ema_10', 'ema_20', 'rsi_14', 'macd_line', 'macd_signal', 'macd_histogram',
            'bb_upper', 'bb_middle', 'bb_lower', 'atr_14', 'adx_14', 'stoch_k', 'stoch_d', 'roc_12', 'obv', 'vwap'];
        $insert = $pdo->prepare('INSERT INTO technical_indicators (company_id, trading_date, ' . implode(', ', $columns) . ')
            VALUES (?, ?' . str_repeat(', ?', count($columns)) . ')');

        $pdo->beginTransaction();
        $pdo->prepare('DELETE FROM technical_indicators WHERE company_id = ? AND trading_date >= ?')->execute([$companyId, $from ?? '0001-01-01']);
        $obv = 0.0;
        $count = 0;
        foreach ($quotes as $i => $quote) {
            $close = (float) $quote['close_price'];
            $previous = $i > 0 ? (float) $quotes[$i - 1]['close_price'] : null;
            $obv += $previous === null ? (float) $quote['volume'] : ($close <=> $previous) * (float) $quote['volume'];
            if ($i < 1 || ($from !== null && $quote['trading_date'] < $from)) {
                continue;
            }
            $start = max(0, $i + 1 - self::MAX_HISTORY);
            $values = $this->computeSeriesIndicators(array_slice($quotes, $start, $i + 1 - $start));
            $values['obv'] = round($obv, 4);
            $vwap = $vwaps[$quote['trading_date']] ?? null;
            $values['vwap'] = $vwap !== null ? round($vwap / (float) $quote['split_factor'], 4) : null;
            $row = [$companyId, $quote['trading_date']];
            foreach ($columns as $column) {
                $row[] = $values[$column];
            }
            $insert->execute($row);
            $count++;
        }
        $pdo->commit();
        return $count;
    }

    /** Indicateurs qui ne dépendent que de la série de cours (tout sauf OBV et VWAP). */
    private function computeSeriesIndicators(array $quotes): array {
        $closes = array_map('floatval', array_column($quotes, 'close_price'));
        $bollinger = $this->computeBollinger($closes, 20, 2);
        $macd = $this->computeMACD($closes, 12, 26, 9);
        $stochastic = $this->computeStochastic($quotes, 14, 3);

        return [
            'sma_10' => $this->computeSMA($closes, 10),
            'sma_20' => $this->computeSMA($closes, 20),
            'sma_50' => $this->computeSMA($closes, 50),
            'sma_200' => $this->computeSMA($closes, 200),
            'ema_10' => $this->computeEMA($closes, 10),
            'ema_20' => $this->computeEMA($closes, 20),
            'rsi_14' => $this->computeRSI($closes, 14),
            'macd_line' => $macd['line'],
            'macd_signal' => $macd['signal'],
            'macd_histogram' => $macd['histogram'],
            'bb_upper' => $bollinger['upper'],
            'bb_middle' => $bollinger['middle'],
            'bb_lower' => $bollinger['lower'],
            'atr_14' => $this->computeATR($quotes, 14),
            'adx_14' => $this->computeADX($quotes, 14),
            'stoch_k' => $stochastic['k'],
            'stoch_d' => $stochastic['d'],
            'roc_12' => $this->computeROC($closes, 12),
        ];
    }

    /**
     * Récupère l'historique de cotations (ordre chronologique croissant)
     */
    private function getHistoricalQuotes($companyId, $endDate, $limit) {
        $sql = "
            SELECT trading_date, close_price, high_price, low_price, volume, split_factor
            FROM stock_quotes
            WHERE company_id = ?
            AND trading_date <= ?
            ORDER BY trading_date DESC
            LIMIT ?
        ";

        $quotes = $this->crud->executeCustomQuery($sql, [$companyId, $endDate, $limit]);

        return array_reverse($quotes ?: []);
    }

    private function computeSMA(array $closes, $period) {
        if (count($closes) < $period) {
            return null;
        }
        $slice = array_slice($closes, -$period);
        return round(array_sum($slice) / $period, 4);
    }

    /**
     * EMA finale de la série (seedée par la SMA des $period premières valeurs,
     * comme dans api_technical_indicators.php::calculateEMA)
     */
    private function computeEMA(array $closes, $period) {
        if (count($closes) < $period) {
            return null;
        }

        $multiplier = 2 / ($period + 1);
        $ema = array_sum(array_slice($closes, 0, $period)) / $period;

        for ($i = $period; $i < count($closes); $i++) {
            $ema = ($closes[$i] - $ema) * $multiplier + $ema;
        }

        return round($ema, 4);
    }

    /**
     * RSI final, lissage de Wilder : c'est la définition d'origine, celle des
     * plateformes de marché, et les seuils 30/70 sont calibrés dessus. Une
     * moyenne simple des 14 derniers écarts oscille bien plus et franchit ces
     * seuils trop souvent.
     */
    private function computeRSI(array $closes, $period = 14) {
        $series = self::rsiSeries($closes, $period);
        return $series ? round(end($series), 4) : null;
    }

    /**
     * RSI de Wilder pour chaque cours à partir de l'index $period.
     * Un titre resté figé sur toute la fenêtre vaut 50 : sans échange, le
     * lissage garderait indéfiniment le dernier niveau atteint, et un titre
     * illiquide resterait « survendu » pendant des semaines.
     *
     * @param float[] $closes ordre chronologique
     * @return float[] indexé comme $closes, à partir de $period
     */
    public static function rsiSeries(array $closes, int $period = 14): array {
        $closes = array_values($closes);
        $n = count($closes);
        if ($period < 1 || $n < $period + 1) {
            return [];
        }
        $avgGain = 0.0;
        $avgLoss = 0.0;
        $flat = 0;
        $series = [];
        for ($i = 1; $i < $n; $i++) {
            $change = $closes[$i] - $closes[$i - 1];
            $gain = $change > 0 ? $change : 0.0;
            $loss = $change < 0 ? -$change : 0.0;
            $flat = $change == 0 ? $flat + 1 : 0;
            if ($i <= $period) {
                $avgGain += $gain / $period;
                $avgLoss += $loss / $period;
                if ($i < $period) {
                    continue;
                }
            } else {
                $avgGain = ($avgGain * ($period - 1) + $gain) / $period;
                $avgLoss = ($avgLoss * ($period - 1) + $loss) / $period;
            }
            if ($flat >= $period || ($avgGain == 0 && $avgLoss == 0)) {
                $series[$i] = 50.0;
            } elseif ($avgLoss == 0) {
                $series[$i] = 100.0;
            } else {
                $series[$i] = 100 - 100 / (1 + $avgGain / $avgLoss);
            }
        }
        return $series;
    }

    /**
     * Série complète d'EMA (une valeur par point à partir de l'index $period-1)
     */
    private function computeEMASeries(array $closes, $period) {
        if (count($closes) < $period) {
            return [];
        }

        $multiplier = 2 / ($period + 1);
        $series = [];
        $ema = array_sum(array_slice($closes, 0, $period)) / $period;
        $series[] = $ema;

        for ($i = $period; $i < count($closes); $i++) {
            $ema = ($closes[$i] - $ema) * $multiplier + $ema;
            $series[] = $ema;
        }

        return $series; // aligné sur les index [period-1 .. count($closes)-1] de $closes
    }

    private function computeMACD(array $closes, $fastPeriod = 12, $slowPeriod = 26, $signalPeriod = 9) {
        $result = ['line' => null, 'signal' => null, 'histogram' => null];

        if (count($closes) < $slowPeriod) {
            return $result;
        }

        $fastSeries = $this->computeEMASeries($closes, $fastPeriod);
        $slowSeries = $this->computeEMASeries($closes, $slowPeriod);

        // Aligner les deux séries sur la fin (slowSeries commence plus tard)
        $offset = count($fastSeries) - count($slowSeries);
        $macdLine = [];
        for ($i = 0; $i < count($slowSeries); $i++) {
            $macdLine[] = $fastSeries[$i + $offset] - $slowSeries[$i];
        }

        if (count($macdLine) < $signalPeriod) {
            $result['line'] = round(end($macdLine), 4);
            return $result;
        }

        $signalSeries = $this->computeEMASeries($macdLine, $signalPeriod);

        $line = end($macdLine);
        $signal = end($signalSeries);

        $result['line'] = round($line, 4);
        $result['signal'] = round($signal, 4);
        $result['histogram'] = round($line - $signal, 4);

        return $result;
    }

    private function computeBollinger(array $closes, $period = 20, $stdDevMultiplier = 2) {
        $result = ['upper' => null, 'middle' => null, 'lower' => null];

        if (count($closes) < $period) {
            return $result;
        }

        $slice = array_slice($closes, -$period);
        $middle = array_sum($slice) / $period;

        $variance = 0;
        foreach ($slice as $price) {
            $variance += ($price - $middle) ** 2;
        }
        $stdDev = sqrt($variance / $period);

        $result['middle'] = round($middle, 4);
        $result['upper'] = round($middle + ($stdDevMultiplier * $stdDev), 4);
        $result['lower'] = round($middle - ($stdDevMultiplier * $stdDev), 4);

        return $result;
    }

    /**
     * ATR final (moyenne de Wilder), à partir des cotations (high/low/close)
     */
    private function computeATR(array $quotes, $period = 14) {
        if (count($quotes) < $period + 1) {
            return null;
        }

        $trueRanges = [];
        for ($i = 1; $i < count($quotes); $i++) {
            $high = (float) $quotes[$i]['high_price'];
            $low = (float) $quotes[$i]['low_price'];
            $prevClose = (float) $quotes[$i - 1]['close_price'];

            $trueRanges[] = max(
                $high - $low,
                abs($high - $prevClose),
                abs($low - $prevClose)
            );
        }

        if (count($trueRanges) < $period) {
            return null;
        }

        $atr = array_sum(array_slice($trueRanges, 0, $period)) / $period;

        for ($i = $period; $i < count($trueRanges); $i++) {
            $atr = (($atr * ($period - 1)) + $trueRanges[$i]) / $period;
        }

        return round($atr, 4);
    }

    /**
     * ADX final (force de tendance, 0-100) : lissage de Wilder sur +DM/-DM/TR,
     * puis sur le DX. Même formule que api_technical_indicators.php::calculateADX().
     */
    private function computeADX(array $quotes, $period = 14) {
        $count = count($quotes);
        if ($count < $period * 2 + 1) {
            return null;
        }

        $plusDM = [];
        $minusDM = [];
        $trueRanges = [];
        for ($i = 1; $i < $count; $i++) {
            $high = (float) $quotes[$i]['high_price'];
            $low = (float) $quotes[$i]['low_price'];
            $prevHigh = (float) $quotes[$i - 1]['high_price'];
            $prevLow = (float) $quotes[$i - 1]['low_price'];
            $prevClose = (float) $quotes[$i - 1]['close_price'];

            $upMove = $high - $prevHigh;
            $downMove = $prevLow - $low;
            $plusDM[] = ($upMove > $downMove && $upMove > 0) ? $upMove : 0;
            $minusDM[] = ($downMove > $upMove && $downMove > 0) ? $downMove : 0;
            $trueRanges[] = max($high - $low, abs($high - $prevClose), abs($low - $prevClose));
        }

        if (count($plusDM) < $period * 2) {
            return null;
        }

        $smoothedPlusDM = array_sum(array_slice($plusDM, 0, $period));
        $smoothedMinusDM = array_sum(array_slice($minusDM, 0, $period));
        $smoothedTR = array_sum(array_slice($trueRanges, 0, $period));

        $dxValues = [];
        for ($i = $period; $i < count($plusDM); $i++) {
            $smoothedPlusDM = $smoothedPlusDM - ($smoothedPlusDM / $period) + $plusDM[$i];
            $smoothedMinusDM = $smoothedMinusDM - ($smoothedMinusDM / $period) + $minusDM[$i];
            $smoothedTR = $smoothedTR - ($smoothedTR / $period) + $trueRanges[$i];

            $plusDI = $smoothedTR != 0 ? ($smoothedPlusDM / $smoothedTR) * 100 : 0;
            $minusDI = $smoothedTR != 0 ? ($smoothedMinusDM / $smoothedTR) * 100 : 0;
            $diSum = $plusDI + $minusDI;
            $dxValues[] = $diSum != 0 ? (abs($plusDI - $minusDI) / $diSum) * 100 : 0;
        }

        if (count($dxValues) < $period) {
            return null;
        }

        return round(self::wilderAverage($dxValues, $period), 4);
    }

    /**
     * Moyenne de Wilder : moyenne simple des $period premières valeurs, puis
     * lissage (précédent × (n-1) + valeur) / n. L'ADX est ce lissage appliqué
     * au DX ; une moyenne simple des 14 derniers DX réagit par à-coups.
     */
    public static function wilderAverage(array $values, int $period): ?float {
        $values = array_values($values);
        if ($period < 1 || count($values) < $period) {
            return null;
        }
        $average = array_sum(array_slice($values, 0, $period)) / $period;
        for ($i = $period; $i < count($values); $i++) {
            $average = ($average * ($period - 1) + $values[$i]) / $period;
        }
        return $average;
    }

    /**
     * Oscillateur stochastique final (%K sur $periodK jours, %D = moyenne
     * mobile $periodD jours de %K) — même formule que
     * api_technical_indicators.php::calculateStochastic().
     */
    private function computeStochastic(array $quotes, $periodK = 14, $periodD = 3) {
        $result = ['k' => null, 'd' => null];
        $count = count($quotes);
        if ($count < $periodK) {
            return $result;
        }

        $kValues = [];
        for ($i = $periodK - 1; $i < $count; $i++) {
            $highestHigh = -INF;
            $lowestLow = INF;
            for ($j = 0; $j < $periodK; $j++) {
                $high = (float) $quotes[$i - $j]['high_price'];
                $low = (float) $quotes[$i - $j]['low_price'];
                if ($high > $highestHigh) $highestHigh = $high;
                if ($low < $lowestLow) $lowestLow = $low;
            }
            $close = (float) $quotes[$i]['close_price'];
            $range = $highestHigh - $lowestLow;
            $kValues[] = $range != 0 ? (($close - $lowestLow) / $range) * 100 : 50;
        }

        $result['k'] = round(end($kValues), 4);

        if (count($kValues) >= $periodD) {
            $result['d'] = round(array_sum(array_slice($kValues, -$periodD)) / $periodD, 4);
        }

        return $result;
    }

    /**
     * Rate of Change final (%) — cours actuel vs cours il y a $period jours,
     * même formule que api_technical_indicators.php::calculateROC().
     */
    private function computeROC(array $closes, $period = 12) {
        $count = count($closes);
        if ($count < $period + 1) {
            return null;
        }

        $current = $closes[$count - 1];
        $past = $closes[$count - 1 - $period];
        if ($past == 0) {
            return null;
        }

        return round((($current - $past) / $past) * 100, 4);
    }

    /**
     * On-Balance Volume — cumul incrémental (aujourd'hui = hier + volume
     * signé du jour) plutôt qu'un recalcul depuis le début de la fenêtre
     * d'historique à chaque appel : la valeur ABSOLUE de l'OBV est
     * arbitraire (dépend du point de départ), seule sa tendance a un sens,
     * donc autant garder une continuité jour après jour plutôt que de la
     * faire sauter à chaque recalcul sur une fenêtre glissante différente.
     * Amorcée au volume du jour si aucune valeur précédente n'existe encore
     * pour cette entreprise (premier jour calculé).
     */
    private function computeOBV($companyId, array $quotes) {
        $count = count($quotes);
        if ($count < 1) {
            return null;
        }

        $today = $quotes[$count - 1];
        $todayVolume = (float) ($today['volume'] ?? 0);

        if ($count < 2) {
            return round($todayVolume, 4);
        }

        $yesterday = $quotes[$count - 2];
        $previous = $this->crud->find('technical_indicators', [
            'company_id' => $companyId,
            'trading_date' => $yesterday['trading_date'],
        ]);
        $previousObv = (!empty($previous) && $previous[0]['obv'] !== null)
            ? (float) $previous[0]['obv']
            : null;

        if ($previousObv === null) {
            // Pas de valeur persistée la veille (premier calcul pour cette
            // entreprise, ou trou de synchro) : on repart du volume du jour
            // comme nouveau point de départ, comme le ferait un OBV "day 0".
            return round($todayVolume, 4);
        }

        $todayClose = (float) $today['close_price'];
        $yesterdayClose = (float) $yesterday['close_price'];

        if ($todayClose > $yesterdayClose) {
            return round($previousObv + $todayVolume, 4);
        }
        if ($todayClose < $yesterdayClose) {
            return round($previousObv - $todayVolume, 4);
        }
        return round($previousObv, 4);
    }

    /**
     * VWAP du jour — calculé à partir des relevés intrajournaliers
     * (intraday_quotes) de CETTE journée uniquement, donc réinitialisé
     * chaque jour par construction (contrairement à l'implémentation ad-hoc
     * de api_technical_indicators.php, qui cumule sur toute la fenêtre
     * demandée sans jamais repartir de zéro — bug connu corrigé ici).
     * Retourne null si aucun relevé intrajournalier n'existe pour ce jour
     * (ex. avant que le cron intrajournalier n'ait tourné).
     */
    private function computeVWAP($companyId, $tradingDate) {
        $sql = "
            SELECT price, volume
            FROM intraday_quotes
            WHERE company_id = ?
            AND DATE(quote_datetime) = ?
            ORDER BY quote_datetime ASC
        ";
        $ticks = $this->crud->executeCustomQuery($sql, [$companyId, $tradingDate]) ?: [];

        if (empty($ticks)) {
            return null;
        }

        $cumulativePV = 0.0;
        $cumulativeVolume = 0.0;
        foreach ($ticks as $tick) {
            $price = (float) $tick['price'];
            $volume = (float) $tick['volume'];
            $cumulativePV += $price * $volume;
            $cumulativeVolume += $volume;
        }

        if ($cumulativeVolume <= 0) {
            return null;
        }

        return round($cumulativePV / $cumulativeVolume, 4);
    }
}
