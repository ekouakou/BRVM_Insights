<?php
/**
 * Saisonnalité des cours d'une société, sans IA et sans base de données.
 *
 * - Variation de chaque mois de chaque année (clôture de fin de mois face à
 *   celle du mois d'avant) : l'historique mois par mois.
 * - Pour chaque mois du calendrier : combien d'années il a monté, sa variation
 *   médiane, et s'il est « fort » (en hausse au moins 2 années sur 3, médiane
 *   positive), « faible » (l'inverse) ou « mixte ».
 * - Le profil d'une année type : variation moyenne de chaque mois, moins la
 *   tendance de fond (la moyenne des douze mois). Cumulé de janvier à
 *   décembre, il descend puis remonte : son creux est le moment où la société
 *   a généralement été la moins chère dans l'année, son sommet celui où elle a
 *   été la plus chère, tendance de fond mise à part. Sans ce retrait, une
 *   année de forte hausse mettrait toujours le plus bas en janvier.
 * - Pour chaque année complète : le plus bas et le plus haut, pour l'histoire.
 * - test() et windowTest() vérifient si ces périodes se sont répétées : la
 *   saison est calculée avec les seules années d'avant, puis comparée à
 *   l'année suivante.
 *
 * Compatible PHP 7.4.
 */
class PriceSeasonality {
    /** Années exigées pour juger un mois. */
    const MIN_YEARS = 3;
    /** Part des années qui doit aller dans le même sens pour parler de mois fort ou faible. */
    const AGREEMENT = 2 / 3;
    /** Le dernier cours du mois doit tomber dans ses 7 derniers jours : sinon la fin du mois est inconnue. */
    const MONTH_END_DAYS = 7;
    /** Mois de données exigés pour juger le plus bas et le plus haut d'une année. */
    const MIN_MONTHS_IN_YEAR = 10;
    /** Années exigées pour qu'un mois compte dans le profil de l'année type ; en dessous, il compte pour zéro. */
    const MIN_YEARS_IN_PROFILE = 2;

    /**
     * Dernier cours de chaque mois, seulement si ce cours est proche de la fin du mois.
     * @return array<string, float> 'AAAA-MM' => cours
     */
    public static function monthEnds(array $dates, array $closes): array {
        $last = [];
        foreach ($dates as $i => $date) {
            $last[substr($date, 0, 7)] = [$date, (float) $closes[$i]];
        }
        $ends = [];
        foreach ($last as $month => [$date, $close]) {
            $daysInMonth = (int) date('t', strtotime($date));
            if ((int) substr($date, 8, 2) > $daysInMonth - self::MONTH_END_DAYS && $close > 0) {
                $ends[$month] = $close;
            }
        }
        return $ends;
    }

    /** Le mois d'avant, 'AAAA-MM'. */
    private static function previousMonth(string $month): string {
        return date('Y-m', strtotime($month . '-01 -1 month'));
    }

    /**
     * Variation de chaque mois dont on connaît la fin et la fin du mois d'avant.
     * @return array<string, float> 'AAAA-MM' => variation en %
     */
    public static function monthlyReturns(array $monthEnds): array {
        $returns = [];
        foreach ($monthEnds as $month => $close) {
            $before = $monthEnds[self::previousMonth($month)] ?? null;
            if ($before !== null && $before > 0) {
                $returns[$month] = ($close / $before - 1) * 100;
            }
        }
        ksort($returns);
        return $returns;
    }

    public static function median(array $values): ?float {
        if (!$values) {
            return null;
        }
        sort($values);
        $n = count($values);
        return $n % 2 ? $values[intdiv($n, 2)] : ($values[$n / 2 - 1] + $values[$n / 2]) / 2;
    }

    /** Le verdict d'un mois d'après ses variations des années passées. */
    public static function label(array $values): string {
        $n = count($values);
        if ($n < self::MIN_YEARS) {
            return 'insuffisant';
        }
        $up = count(array_filter($values, function ($v) {
            return $v > 0;
        }));
        $down = count(array_filter($values, function ($v) {
            return $v < 0;
        }));
        $median = self::median($values);
        if ($up / $n >= self::AGREEMENT && $median > 0) {
            return 'fort';
        }
        if ($down / $n >= self::AGREEMENT && $median < 0) {
            return 'faible';
        }
        return 'mixte';
    }

    /**
     * Les douze mois du calendrier, d'après les années strictement avant $beforeYear (toutes si null).
     * @param array<string, float> $returns
     */
    public static function months(array $returns, ?int $beforeYear = null): array {
        $byMonth = array_fill(1, 12, []);
        foreach ($returns as $month => $value) {
            $year = (int) substr($month, 0, 4);
            if ($beforeYear !== null && $year >= $beforeYear) {
                continue;
            }
            $byMonth[(int) substr($month, 5, 2)][$year] = $value;
        }
        $out = [];
        foreach ($byMonth as $m => $values) {
            $list = array_values($values);
            $out[$m] = [
                'month' => $m,
                'years' => count($list),
                'up' => count(array_filter($list, function ($v) {
                    return $v > 0;
                })),
                'median' => $list ? round(self::median($list), 2) : null,
                'mean' => $list ? round(array_sum($list) / count($list), 2) : null,
                'best' => $list ? round(max($list), 2) : null,
                'worst' => $list ? round(min($list), 2) : null,
                'label' => self::label($list),
            ];
        }
        return $out;
    }

    /**
     * Plus bas et plus haut de chaque année assez couverte.
     * @return array<int, array{year:int,low:float,low_date:string,high:float,high_date:string,rise_percent:float,low_first:bool,change_percent:?float}>
     */
    public static function yearExtremes(array $dates, array $closes): array {
        $years = [];
        foreach ($dates as $i => $date) {
            $year = (int) substr($date, 0, 4);
            $close = (float) $closes[$i];
            if ($close <= 0) {
                continue;
            }
            if (!isset($years[$year])) {
                $years[$year] = ['months' => [], 'low' => $close, 'low_date' => $date, 'high' => $close, 'high_date' => $date, 'first' => $close, 'last' => $close];
            }
            $y = &$years[$year];
            $y['months'][substr($date, 5, 2)] = true;
            if ($close < $y['low']) {
                $y['low'] = $close;
                $y['low_date'] = $date;
            }
            if ($close > $y['high']) {
                $y['high'] = $close;
                $y['high_date'] = $date;
            }
            $y['last'] = $close;
            unset($y);
        }
        $out = [];
        foreach ($years as $year => $y) {
            if (count($y['months']) < self::MIN_MONTHS_IN_YEAR) {
                continue;
            }
            $out[$year] = [
                'year' => $year,
                'low' => $y['low'],
                'low_date' => $y['low_date'],
                'high' => $y['high'],
                'high_date' => $y['high_date'],
                'rise_percent' => round(($y['high'] / $y['low'] - 1) * 100, 2),
                'low_first' => $y['low_date'] <= $y['high_date'],
                'change_percent' => round(($y['last'] / $y['first'] - 1) * 100, 2),
            ];
        }
        return $out;
    }

    /**
     * L'année type : écart de chaque mois à la tendance de fond, et ce même écart cumulé depuis le début de l'année.
     * @param array $months sortie de months()
     * @return array{drift:float,seasonal:array<int,float>,path:array<int,float>,buy:int,sell:int,gain:float}|null
     *   buy, sell : mois (1 à 12) à la fin duquel acheter, vendre ; gain : écart de cours saisonnier entre les deux, en %
     */
    public static function profile(array $months): ?array {
        $means = [];
        foreach ($months as $m => $month) {
            if ($month['years'] >= self::MIN_YEARS_IN_PROFILE) {
                $means[$m] = $month['mean'];
            }
        }
        if (count($means) < 9) {
            return null;
        }
        $drift = array_sum($means) / count($means);
        $seasonal = [];
        $path = [];
        $level = 0.0;
        for ($m = 1; $m <= 12; $m++) {
            $seasonal[$m] = isset($means[$m]) ? round($means[$m] - $drift, 2) : 0.0;
            $level += $seasonal[$m];
            $path[$m] = round($level, 2);
        }
        // Le point de départ (fin décembre de l'année d'avant) vaut 0 et le chemin y revient : le creux ou le sommet peut être décembre.
        $buy = array_search(min($path), $path, true);
        $sell = array_search(max($path), $path, true);
        return ['drift' => round($drift, 2), 'seasonal' => $seasonal, 'path' => $path, 'buy' => $buy, 'sell' => $sell, 'gain' => round($path[$sell] - $path[$buy], 2)];
    }

    /** Les mois tenus entre la fin du mois d'achat et la fin du mois de vente (en passant d'une année à l'autre si besoin). */
    public static function heldMonths(int $buy, int $sell): array {
        $held = [];
        for ($m = $buy % 12 + 1; ; $m = $m % 12 + 1) {
            $held[] = $m;
            if ($m === $sell) {
                return $held;
            }
        }
    }

    /**
     * La fenêtre d'achat et de vente s'est-elle répétée ? Pour chaque année, la
     * fenêtre est tirée des seules années d'avant, puis on compare la
     * variation moyenne des mois tenus à celle des autres mois de l'année.
     * @return array{years:int,repeated:int,difference:?float}
     */
    public static function windowTest(array $returns): array {
        $years = array_unique(array_map(function ($m) {
            return (int) substr($m, 0, 4);
        }, array_keys($returns)));
        $tested = 0;
        $repeated = 0;
        $differences = [];
        foreach ($years as $year) {
            $profile = self::profile(self::months($returns, $year));
            if ($profile === null || $profile['gain'] <= 0) {
                continue;
            }
            $held = array_flip(self::heldMonths($profile['buy'], $profile['sell']));
            $in = [];
            $out = [];
            for ($m = 1; $m <= 12; $m++) {
                $key = sprintf('%04d-%02d', $year, $m);
                if (isset($returns[$key])) {
                    if (isset($held[$m])) {
                        $in[] = $returns[$key];
                    } else {
                        $out[] = $returns[$key];
                    }
                }
            }
            if (!$in || !$out) {
                continue;
            }
            $difference = array_sum($in) / count($in) - array_sum($out) / count($out);
            $tested++;
            $repeated += $difference > 0 ? 1 : 0;
            $differences[] = $difference;
        }
        return ['years' => $tested, 'repeated' => $repeated, 'difference' => $differences ? round(array_sum($differences) / count($differences), 2) : null];
    }

    /**
     * La saison se répète-t-elle ? Pour chaque année testée, les mois sont jugés
     * avec les seules années d'avant, puis comparés à ce qu'ils ont fait.
     * @return array{fort:array{tests:int,up:int},faible:array{tests:int,down:int},all:array{tests:int,up:int}}
     */
    public static function test(array $returns): array {
        $result = ['fort' => ['tests' => 0, 'up' => 0], 'faible' => ['tests' => 0, 'down' => 0], 'all' => ['tests' => 0, 'up' => 0]];
        $years = array_unique(array_map(function ($m) {
            return (int) substr($m, 0, 4);
        }, array_keys($returns)));
        foreach ($years as $year) {
            $months = self::months($returns, $year);
            for ($m = 1; $m <= 12; $m++) {
                $key = sprintf('%04d-%02d', $year, $m);
                if (!isset($returns[$key])) {
                    continue;
                }
                $value = $returns[$key];
                $result['all']['tests']++;
                $result['all']['up'] += $value > 0 ? 1 : 0;
                if ($months[$m]['label'] === 'fort') {
                    $result['fort']['tests']++;
                    $result['fort']['up'] += $value > 0 ? 1 : 0;
                } elseif ($months[$m]['label'] === 'faible') {
                    $result['faible']['tests']++;
                    $result['faible']['down'] += $value < 0 ? 1 : 0;
                }
            }
        }
        return $result;
    }

    /** Le conseil pour un mois, d'après son verdict : acheter avant un mois fort, vendre avant un mois faible. */
    public static function advice(string $label): string {
        return $label === 'fort' ? 'acheter' : ($label === 'faible' ? 'vendre' : 'attendre');
    }

    /** Le mois sur lequel porte le conseil : le suivant si la fin du mois de la dernière séance est connue, sinon celui-ci. */
    public static function targetMonth(string $lastDate): array {
        $time = strtotime($lastDate);
        $daysInMonth = (int) date('t', $time);
        if ((int) date('j', $time) > $daysInMonth - self::MONTH_END_DAYS) {
            $time = strtotime(date('Y-m-01', $time) . ' +1 month');
        }
        return ['year' => (int) date('Y', $time), 'month' => (int) date('n', $time)];
    }

    /**
     * Le conseil rejoué sur le passé : chaque mois, le conseil tiré des seules
     * années d'avant, puis ce que le cours a fait. « Juste » : une hausse après
     * « acheter », une baisse après « vendre ».
     * @return array<string, array{tests:int,right:int,sum:float}> acheter, vendre, et tous (right = hausses)
     */
    public static function adviceTest(array $returns): array {
        $result = ['acheter' => ['tests' => 0, 'right' => 0, 'sum' => 0.0], 'vendre' => ['tests' => 0, 'right' => 0, 'sum' => 0.0], 'tous' => ['tests' => 0, 'right' => 0, 'sum' => 0.0]];
        $years = array_unique(array_map(function ($m) {
            return (int) substr($m, 0, 4);
        }, array_keys($returns)));
        foreach ($years as $year) {
            $months = self::months($returns, $year);
            for ($m = 1; $m <= 12; $m++) {
                $key = sprintf('%04d-%02d', $year, $m);
                if (!isset($returns[$key])) {
                    continue;
                }
                $value = $returns[$key];
                $result['tous']['tests']++;
                $result['tous']['right'] += $value > 0 ? 1 : 0;
                $result['tous']['sum'] += $value;
                $advice = self::advice($months[$m]['label']);
                if ($advice !== 'attendre') {
                    $result[$advice]['tests']++;
                    $result[$advice]['right'] += ($advice === 'acheter' ? $value > 0 : $value < 0) ? 1 : 0;
                    $result[$advice]['sum'] += $value;
                }
            }
        }
        return $result;
    }
}
