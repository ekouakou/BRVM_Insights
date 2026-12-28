<?php
/**
 * Calculs sur les facteurs externes (matières premières, dollar, taux) et
 * leur lien avec les cours. Sans base de données ni réseau.
 *
 * Tout est ramené au mois : la Banque mondiale publie des moyennes
 * mensuelles, on compare donc à la moyenne mensuelle des cours.
 */
class MarketFactorAnalytics {
    /** Parité fixe du FCFA (UEMOA) avec l'euro. */
    public const XOF_PER_EUR = 655.957;
    /** En dessous, une corrélation mensuelle ne veut rien dire. */
    public const MIN_MONTHS = 12;
    /** Variation sur 3 mois en deçà de laquelle le facteur est jugé stable (%). */
    public const NEUTRAL_BAND = 5.0;
    public const MAX_LAG = 3;

    /**
     * @param array<int, array{date: string, value: float}> $rows
     * @return array<string, float> 'AAAA-MM' => moyenne, trié
     */
    public static function monthlyAverages(array $rows): array {
        $sums = [];
        foreach ($rows as $row) {
            $month = substr($row['date'], 0, 7);
            $sums[$month][] = (float) $row['value'];
        }
        ksort($sums);
        return array_map(function ($values) { return array_sum($values) / count($values); }, $sums);
    }

    /** Prix en dollars converti en FCFA, mois par mois ; les mois sans taux de change sont écartés. */
    public static function toXof(array $monthlyUsd, array $monthlyUsdXof): array {
        $result = [];
        foreach ($monthlyUsd as $month => $value) {
            if (isset($monthlyUsdXof[$month])) {
                $result[$month] = $value * $monthlyUsdXof[$month];
            }
        }
        return $result;
    }

    public static function addMonths(string $month, int $offset): string {
        $index = (int) substr($month, 0, 4) * 12 + (int) substr($month, 5, 2) - 1 + $offset;
        return sprintf('%04d-%02d', intdiv($index, 12), $index % 12 + 1);
    }

    /** Variation (%) du dernier mois connu par rapport à $months mois plus tôt, null si ce mois manque. */
    public static function changePercent(array $monthly, int $months): ?float {
        if (!$monthly) {
            return null;
        }
        ksort($monthly);
        $lastMonth = array_key_last($monthly);
        $past = $monthly[self::addMonths($lastMonth, -$months)] ?? null;
        if ($past === null || $past <= 0) {
            return null;
        }
        return round(($monthly[$lastMonth] / $past - 1) * 100, 2);
    }

    /** @return array<string, float> variation (%) de chaque mois sur le mois précédent, quand il existe */
    public static function monthlyReturns(array $monthly): array {
        $result = [];
        foreach ($monthly as $month => $value) {
            $previous = $monthly[self::addMonths($month, -1)] ?? null;
            if ($previous !== null && $previous > 0) {
                $result[$month] = ($value / $previous - 1) * 100;
            }
        }
        return $result;
    }

    /**
     * Corrélation entre la variation du titre au mois M et celle du facteur
     * au mois M - $lag.
     * @return array{r: float, n: int, significant: bool}|null
     */
    public static function correlation(array $stockReturns, array $factorReturns, int $lag = 0): ?array {
        $x = [];
        $y = [];
        foreach ($stockReturns as $month => $value) {
            $factorMonth = self::addMonths($month, -$lag);
            if (isset($factorReturns[$factorMonth])) {
                $x[] = $factorReturns[$factorMonth];
                $y[] = $value;
            }
        }
        $n = count($x);
        if ($n < self::MIN_MONTHS) {
            return null;
        }
        $meanX = array_sum($x) / $n;
        $meanY = array_sum($y) / $n;
        $sxy = $sxx = $syy = 0.0;
        for ($i = 0; $i < $n; $i++) {
            $sxy += ($x[$i] - $meanX) * ($y[$i] - $meanY);
            $sxx += ($x[$i] - $meanX) ** 2;
            $syy += ($y[$i] - $meanY) ** 2;
        }
        if ($sxx <= 0 || $syy <= 0) {
            return null;
        }
        $r = $sxy / sqrt($sxx * $syy);
        // Quatre décalages sont essayés : le seuil est relevé d'autant (t ≈ 2,7
        // au lieu de 2,1), sinon un décalage sur quatre « réussit » par hasard.
        $t = abs($r) >= 1 ? INF : abs($r) * sqrt(($n - 2) / (1 - $r * $r));
        return ['r' => round($r, 2), 'n' => $n, 'significant' => $t >= 2.7];
    }

    /**
     * Corrélations pour chaque décalage de 0 à MAX_LAG mois, et la plus forte.
     * @return array{lags: array<int, array{r: float, n: int, significant: bool}|null>, best_lag: ?int}
     */
    public static function sensitivity(array $stockMonthly, array $factorMonthly): array {
        $stockReturns = self::monthlyReturns($stockMonthly);
        $factorReturns = self::monthlyReturns($factorMonthly);
        $lags = [];
        $best = null;
        for ($lag = 0; $lag <= self::MAX_LAG; $lag++) {
            $lags[$lag] = self::correlation($stockReturns, $factorReturns, $lag);
            if ($lags[$lag] !== null && ($best === null || abs($lags[$lag]['r']) > abs($lags[$best]['r']))) {
                $best = $lag;
            }
        }
        return ['lags' => $lags, 'best_lag' => $best];
    }

    /**
     * Sens de la pression qu'exerce l'évolution récente d'un facteur sur une société.
     * @param int $direction +1 la hausse du facteur est favorable, -1 défavorable, 0 sens incertain
     * @return string favorable | defavorable | neutre | a_surveiller | inconnu
     */
    public static function pressure(?float $change3m, int $direction): string {
        if ($change3m === null) {
            return 'inconnu';
        }
        if (abs($change3m) < self::NEUTRAL_BAND) {
            return 'neutre';
        }
        if ($direction === 0) {
            return 'a_surveiller';
        }
        return $change3m * $direction > 0 ? 'favorable' : 'defavorable';
    }

    /**
     * Mouvement récent d'un taux fixé par décision (BCEAO), en points : écart
     * entre le taux en vigueur et celui d'il y a $months mois.
     * @param array<int, array{date: string, value: float}> $decisions triées par date croissante
     * @return float|null 0.0 = inchangé ; null si l'on ignore le taux d'il y a $months mois
     */
    public static function rateChange(array $decisions, string $today, int $months = 3): ?float {
        if (!$decisions) {
            return null;
        }
        $since = date('Y-m-d', strtotime("$today -$months months"));
        $before = null;
        foreach ($decisions as $decision) {
            if ($decision['date'] <= $since) {
                $before = (float) $decision['value'];
            }
        }
        if ($before === null) {
            return null;
        }
        $last = end($decisions);
        return round((float) $last['value'] - $before, 4);
    }

    /** Pression d'un taux : tout mouvement compte, il n'y a pas de bruit sur une décision. */
    public static function ratePressure(?float $changePoints, int $direction): string {
        if ($changePoints === null) {
            return 'inconnu';
        }
        if (abs($changePoints) < 0.0001) {
            return 'neutre';
        }
        if ($direction === 0) {
            return 'a_surveiller';
        }
        return $changePoints * $direction > 0 ? 'favorable' : 'defavorable';
    }

    /** Les $months derniers mois de la série (0 = tout). */
    public static function window(array $monthly, int $months): array {
        ksort($monthly);
        return $months > 0 ? array_slice($monthly, -$months, null, true) : $monthly;
    }

    /**
     * Résumé d'une série mensuelle : niveaux extrêmes, place du dernier niveau
     * dans la période, ampleur des mouvements.
     * @return array<string, mixed>|null null en dessous de 3 mois
     */
    public static function seriesStats(array $monthly): ?array {
        ksort($monthly);
        $n = count($monthly);
        if ($n < 3) {
            return null;
        }
        $months = array_keys($monthly);
        $values = array_values($monthly);
        $last = end($values);
        $minIndex = array_search(min($values), $values, true);
        $maxIndex = array_search(max($values), $values, true);
        $below = count(array_filter($values, function ($v) use ($last) { return $v < $last; }));

        $returns = self::monthlyReturns($monthly);
        $volatility = null;
        if (count($returns) >= 6) {
            $mean = array_sum($returns) / count($returns);
            $variance = array_sum(array_map(function ($r) use ($mean) { return ($r - $mean) ** 2; }, $returns)) / (count($returns) - 1);
            $volatility = round(sqrt($variance) * sqrt(12), 1);
        }
        $best = $returns ? array_search(max($returns), $returns, true) : null;
        $worst = $returns ? array_search(min($returns), $returns, true) : null;

        // Plus forte baisse depuis un sommet, et le sommet dont on est parti.
        $peak = $values[0];
        $peakIndex = 0;
        $drawdown = 0.0;
        $drawdownPeak = 0;
        $drawdownTrough = 0;
        foreach ($values as $i => $value) {
            if ($value > $peak) {
                $peak = $value;
                $peakIndex = $i;
            }
            if ($peak > 0 && $value / $peak - 1 < $drawdown) {
                $drawdown = $value / $peak - 1;
                $drawdownPeak = $peakIndex;
                $drawdownTrough = $i;
            }
        }

        return [
            'months' => $n,
            'first_month' => $months[0],
            'last_month' => $months[$n - 1],
            'last' => $last,
            'mean' => array_sum($values) / $n,
            'min' => ['value' => $values[$minIndex], 'month' => $months[$minIndex]],
            'max' => ['value' => $values[$maxIndex], 'month' => $months[$maxIndex]],
            // Part des mois où le niveau était plus bas : 90 = proche du plus haut de la période.
            'percentile' => (int) round($below / ($n - 1) * 100),
            'change_percent' => $values[0] > 0 ? round(($last / $values[0] - 1) * 100, 1) : null,
            'volatility_percent' => $volatility,
            'best_month' => $best !== null ? ['month' => $best, 'percent' => round($returns[$best], 1)] : null,
            'worst_month' => $worst !== null ? ['month' => $worst, 'percent' => round($returns[$worst], 1)] : null,
            'max_drawdown' => $drawdown < 0
                ? ['percent' => round($drawdown * 100, 1), 'peak_month' => $months[$drawdownPeak], 'trough_month' => $months[$drawdownTrough]]
                : null,
        ];
    }

    /** Série ramenée à 100 au mois $baseMonth ; vide si ce mois manque. */
    public static function rebase(array $monthly, string $baseMonth): array {
        $base = $monthly[$baseMonth] ?? null;
        if ($base === null || $base <= 0) {
            return [];
        }
        return array_map(function ($value) use ($base) { return round($value / $base * 100, 2); }, $monthly);
    }
}
