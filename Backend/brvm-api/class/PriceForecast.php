<?php
/**
 * Prévision de cours par « cas semblables », sans IA et sans base de données.
 *
 * Chaque séance est décrite par trois repères tirés du cours : sa place face
 * à sa moyenne des 50 dernières séances, son élan sur 20 séances et son RSI.
 * La prévision à une date est ce qui s'est passé, dans le passé de la même
 * société, après les séances qui portaient les mêmes repères : part des
 * hausses et part des baisses.
 *
 * La fourchette ne dépend pas de ces repères : elle vient de l'agitation
 * récente du cours (volatilité sur 20 séances), multipliée par l'ampleur que
 * les mouvements passés ont eue face à cette agitation. Sa largeur se règle
 * toute seule : trop souvent dépassée, elle s'élargit ; trop large, elle se
 * resserre, pour contenir le cours 60 % du temps.
 *
 * Rien n'est annoncé sans avoir été rejoué : evaluate() refait la prévision à
 * chaque séance passée avec les seules données connues ce jour-là, puis la
 * compare à ce qui s'est produit. La fiabilité affichée vient de là.
 *
 * Les horizons sont en jours de calendrier : l'historique ancien vient des
 * bulletins officiels et n'a pas toutes les séances.
 *
 * Compatible PHP 7.4.
 */
class PriceForecast {
    /** Horizon => jours de calendrier. */
    const HORIZONS = ['1s' => 7, '1m' => 30, '3m' => 91];
    /** Séances d'historique exigées avant la première prévision. */
    const MIN_HISTORY = 120;
    /** En dessous, les cas semblables sont trop rares : on prend tout le passé de la société. */
    const MIN_CASES = 25;
    /** Part des cas qu'il faut pour annoncer une hausse ou une baisse. */
    const CALL_SHARE = 0.55;
    /** Poids du comportement général de la société face aux cas semblables (en nombre de cas). */
    const PRIOR_CASES = 10;
    /** Part du temps où la fourchette doit contenir le cours. */
    const COVERAGE = 0.6;
    /** Pas du réglage de la largeur après chaque prévision notée, et bornes de la part laissée de chaque côté. */
    const TAIL_STEP = 0.01;
    const TAIL_MIN = 0.02;
    const TAIL_MAX = 0.45;
    /** Plancher de volatilité par séance : un titre immobile 20 séances peut quand même bouger. */
    const MIN_VOLATILITY = 0.004;
    /** Prévisions notées exigées pour juger la méthode. */
    const MIN_CALLS = 20;

    /** Moyenne des $n dernières valeurs jusqu'à l'indice $i inclus, ou null. */
    private static function mean(array $values, int $i, int $n): ?float {
        if ($i + 1 < $n) {
            return null;
        }
        return array_sum(array_slice($values, $i + 1 - $n, $n)) / $n;
    }

    /** RSI simple sur 14 variations, ou null. */
    private static function rsi(array $closes, int $i): ?float {
        if ($i < 14) {
            return null;
        }
        $gain = 0.0;
        $loss = 0.0;
        for ($k = $i - 13; $k <= $i; $k++) {
            $d = $closes[$k] - $closes[$k - 1];
            if ($d > 0) {
                $gain += $d;
            } else {
                $loss -= $d;
            }
        }
        if ($gain + $loss == 0.0) {
            return 50.0;
        }
        return 100.0 * $gain / ($gain + $loss);
    }

    /**
     * Les repères d'une séance, ou null tant que l'historique est trop court.
     * @return array{key:string,trend:float,momentum:float,rsi:float}|null
     */
    public static function features(array $closes, int $i): ?array {
        $average = self::mean($closes, $i, 50);
        $rsi = self::rsi($closes, $i);
        if ($average === null || $rsi === null || $i < 20 || $closes[$i - 20] <= 0 || $average <= 0) {
            return null;
        }
        $trend = ($closes[$i] / $average - 1) * 100;
        $momentum = ($closes[$i] / $closes[$i - 20] - 1) * 100;
        $zone = $rsi < 35 ? 'bas' : ($rsi > 65 ? 'haut' : 'milieu');
        return [
            'key' => ($trend >= 0 ? 'dessus' : 'dessous') . '|' . ($momentum > 0 ? 'monte' : 'recule') . '|' . $zone,
            'trend' => round($trend, 2),
            'momentum' => round($momentum, 2),
            'rsi' => round($rsi, 1),
        ];
    }

    /**
     * Pour chaque séance, la variation jusqu'à la dernière séance connue à l'horizon.
     * @param string[] $dates croissantes, AAAA-MM-JJ
     * @return array<int, array{end:int,ret:float}> indice de départ => fin et variation (fraction)
     */
    public static function outcomes(array $dates, array $closes, int $days): array {
        $n = count($dates);
        $stamps = array_map('strtotime', $dates);
        // Une séance trop loin avant l'échéance ne dit pas ce que valait le cours à l'échéance.
        $tolerance = max(4, (int) round($days * 0.2)) * 86400;
        $out = [];
        $j = 0;
        for ($i = 0; $i < $n; $i++) {
            $target = $stamps[$i] + $days * 86400;
            if ($j < $i) {
                $j = $i;
            }
            while ($j + 1 < $n && $stamps[$j + 1] <= $target) {
                $j++;
            }
            // L'échéance doit être passée : il faut une séance après elle, ou qu'elle tombe sur la dernière.
            $reached = $j + 1 < $n || $stamps[$j] >= $target;
            if ($j > $i && $reached && $stamps[$j] >= $target - $tolerance && $closes[$i] > 0) {
                $out[$i] = ['end' => $j, 'ret' => $closes[$j] / $closes[$i] - 1];
            }
        }
        return $out;
    }

    /** Centile d'une liste triée (interpolation linéaire). */
    public static function quantile(array $sorted, float $q): float {
        $n = count($sorted);
        if ($n === 1) {
            return $sorted[0];
        }
        $pos = $q * ($n - 1);
        $low = (int) floor($pos);
        $high = min($n - 1, $low + 1);
        return $sorted[$low] + ($sorted[$high] - $sorted[$low]) * ($pos - $low);
    }

    /** Écart type des 20 dernières variations (logarithmiques) jusqu'à l'indice $i, ou null. */
    private static function volatility(array $closes, int $i): ?float {
        if ($i < 20) {
            return null;
        }
        $returns = [];
        for ($k = $i - 19; $k <= $i; $k++) {
            if ($closes[$k] <= 0 || $closes[$k - 1] <= 0) {
                return null;
            }
            $returns[] = log($closes[$k] / $closes[$k - 1]);
        }
        $mean = array_sum($returns) / 20;
        $sum = 0.0;
        foreach ($returns as $r) {
            $sum += ($r - $mean) ** 2;
        }
        return sqrt($sum / 19);
    }

    /** Ampleur attendue sur l'horizon, en fraction du cours : volatilité par séance × racine du nombre de séances. */
    public static function scale(array $closes, int $i, int $days): ?float {
        $volatility = self::volatility($closes, $i);
        return $volatility === null ? null : max($volatility, self::MIN_VOLATILITY) * sqrt($days * 5 / 7);
    }

    /** Insère dans une liste triée. */
    private static function insert(array &$sorted, float $value): void {
        $low = 0;
        $high = count($sorted);
        while ($low < $high) {
            $mid = ($low + $high) >> 1;
            if ($sorted[$mid] < $value) {
                $low = $mid + 1;
            } else {
                $high = $mid;
            }
        }
        array_splice($sorted, $low, 0, [$value]);
    }

    /**
     * Le sens annoncé d'après les cas semblables.
     * @param int[] $state [cas, hausses, baisses] des séances aux mêmes repères
     * @param int[] $all   [cas, hausses, baisses] de tout le passé connu
     * @return array{direction:string,up:float,down:float,cases:int,similar:bool}
     */
    public static function direction(array $state, array $all): array {
        $similar = $state[0] >= self::MIN_CASES;
        $used = $similar ? $state : $all;
        // Peu de cas : on se rapproche du comportement général de la société.
        $up = ($used[1] + $all[1] / $all[0] * self::PRIOR_CASES) / ($used[0] + self::PRIOR_CASES);
        $down = ($used[2] + $all[2] / $all[0] * self::PRIOR_CASES) / ($used[0] + self::PRIOR_CASES);
        return [
            'direction' => $up >= self::CALL_SHARE ? 'hausse' : ($down >= self::CALL_SHARE ? 'baisse' : 'neutre'),
            'up' => $up,
            'down' => $down,
            'cases' => $used[0],
            'similar' => $similar,
        ];
    }

    /**
     * Rejoue la méthode sur tout l'historique, puis prévoit depuis la dernière séance.
     * @return array{current:?array,features:?array,backtest:array,past:array}
     */
    public static function evaluate(array $dates, array $closes, int $days): array {
        $n = count($dates);
        $outcomes = self::outcomes($dates, $closes, $days);
        $features = [];
        $scales = [];
        for ($i = 0; $i < $n; $i++) {
            $features[$i] = self::features($closes, $i);
            $scales[$i] = self::scale($closes, $i, $days);
        }
        // Ce qui devient connu à la séance t : les variations dont l'échéance tombe ce jour-là.
        $byEnd = [];
        foreach ($outcomes as $i => $o) {
            if ($features[$i] !== null && $scales[$i] !== null) {
                $byEnd[$o['end']][] = $i;
            }
        }
        $byState = [];
        $all = [0, 0, 0];
        $ratios = [];
        $tail = (1 - self::COVERAGE) / 2;
        $pending = [];
        $calls = 0;
        $hits = 0;
        $naive = 0;
        $inside = 0;
        $scored = 0;
        $past = [];
        $current = null;
        for ($t = 0; $t < $n; $t++) {
            foreach ($byEnd[$t] ?? [] as $i) {
                $ret = $outcomes[$i]['ret'];
                if (isset($pending[$i])) {
                    // La prévision faite à la séance i peut être notée.
                    $forecast = $pending[$i];
                    unset($pending[$i]);
                    $scored++;
                    $ok = $ret >= $forecast['low'] && $ret <= $forecast['high'];
                    $inside += $ok ? 1 : 0;
                    $tail = min(self::TAIL_MAX, max(self::TAIL_MIN, $tail + self::TAIL_STEP * ((1 - self::COVERAGE) - ($ok ? 0 : 1))));
                    $hit = null;
                    if ($forecast['direction'] !== 'neutre') {
                        $calls++;
                        $hit = $forecast['direction'] === 'hausse' ? $ret > 0 : $ret < 0;
                        $hits += $hit ? 1 : 0;
                        // Repère : annoncer toujours le sens le plus fréquent connu ce jour-là pour la société.
                        $naive += ($forecast['majority_up'] ? $ret > 0 : $ret < 0) ? 1 : 0;
                    }
                    $past[] = [
                        'date' => $dates[$i],
                        'end_date' => $dates[$t],
                        'close' => $closes[$i],
                        'direction' => $forecast['direction'],
                        'low' => round($closes[$i] * (1 + $forecast['low']), 2),
                        'high' => round($closes[$i] * (1 + $forecast['high']), 2),
                        'actual' => $closes[$t],
                        'actual_percent' => round($ret * 100, 2),
                        'hit' => $hit,
                        'inside' => $ok,
                    ];
                }
                $key = $features[$i]['key'];
                if (!isset($byState[$key])) {
                    $byState[$key] = [0, 0, 0];
                }
                foreach ([&$byState[$key], &$all] as &$counts) {
                    $counts[0]++;
                    $counts[1] += $ret > 0 ? 1 : 0;
                    $counts[2] += $ret < 0 ? 1 : 0;
                }
                unset($counts);
                self::insert($ratios, $ret / $scales[$i]);
            }
            if ($features[$t] === null || $scales[$t] === null || $t + 1 < self::MIN_HISTORY || $all[0] < self::MIN_CASES) {
                continue;
            }
            $last = $t === $n - 1;
            if (!$last && !isset($outcomes[$t])) {
                continue;
            }
            $forecast = self::direction($byState[$features[$t]['key']] ?? [0, 0, 0], $all);
            $forecast['low'] = max(-0.95, self::quantile($ratios, $tail) * $scales[$t]);
            $forecast['mid'] = max(-0.95, self::quantile($ratios, 0.5) * $scales[$t]);
            $forecast['high'] = self::quantile($ratios, 1 - $tail) * $scales[$t];
            $forecast['majority_up'] = $all[1] >= $all[2];
            if ($last) {
                $current = $forecast;
            }
            if (isset($outcomes[$t])) {
                $pending[$t] = $forecast;
            }
        }
        usort($past, function ($a, $b) {
            return strcmp($a['date'], $b['date']);
        });
        $hitRate = $calls > 0 ? $hits / $calls * 100 : null;
        $naiveRate = $calls > 0 ? $naive / $calls * 100 : null;
        if ($calls < self::MIN_CALLS) {
            $verdict = 'insuffisant';
        } elseif ($hitRate >= 55 && $hitRate >= $naiveRate + 5) {
            $verdict = 'utile';
        } elseif ($hitRate >= 50 && $hitRate >= $naiveRate - 5) {
            $verdict = 'moyenne';
        } else {
            $verdict = 'faible';
        }
        return [
            'current' => $current,
            'features' => $n > 0 ? $features[$n - 1] : null,
            'backtest' => [
                'evaluations' => $scored,
                'calls' => $calls,
                'hit_rate' => $hitRate === null ? null : round($hitRate, 1),
                'naive_rate' => $naiveRate === null ? null : round($naiveRate, 1),
                'coverage' => $scored > 0 ? round($inside / $scored * 100, 1) : null,
                'verdict' => $verdict,
            ],
            'past' => $past,
        ];
    }
}
