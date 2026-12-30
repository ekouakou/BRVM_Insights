<?php
require_once __DIR__ . '/MarketAnalytics.php';
require_once __DIR__ . '/TechnicalIndicatorsCalculator.php';

/**
 * Règles des alertes de prix automatiques : fonctions pures, sans base de
 * données, testées dans tests/run.php.
 *
 * Une règle se lit sur la série de cours d'une société et dit si une séance
 * donnée la déclenche. Les règles qui décrivent un état durable (titre 20 %
 * sous son plus haut, par exemple) ont un `quiet` : elles ne se déclenchent
 * que si elles étaient fausses pendant les `quiet` séances précédentes, pour
 * ne pas répéter la même alerte chaque jour.
 *
 * Compatible PHP 7.4.
 */
class PriceAlertRules {
    /** Séances d'une année de bourse, et recul minimal pour parler de plus haut ou de plus bas. */
    const YEAR_SESSIONS = 250;
    const MIN_YEAR_SESSIONS = 120;
    const WEEK_SESSIONS = 5;
    const VOLUME_SESSIONS = 20;
    const AVERAGE_SESSIONS = 50;
    /** Valeur échangée minimale d'un volume anormal : 3 fois 10 titres n'apprend rien. */
    const VOLUME_MIN_TURNOVER = 1000000;

    /** Dans l'ordre d'importance, repris par la notification. `min`/`max` bornent le seuil modifiable à l'écran. */
    const RULES = [
        'decline_streak' => ['label' => 'Baisses successives', 'direction' => 'baisse', 'threshold' => 3, 'unit' => 'séances', 'min' => 2, 'max' => 20, 'quiet' => 0,
            'description' => 'Clôtures de plus en plus basses, séance après séance. Une séance sans aucun échange ne compte pas et n’interrompt pas la série.'],
        'session_drop' => ['label' => 'Forte baisse en une séance', 'direction' => 'baisse', 'threshold' => 5, 'unit' => '%', 'min' => 1, 'max' => 7.5, 'quiet' => 0,
            'description' => 'Baisse du jour au moins égale au seuil. La BRVM limite la variation d’une séance à 7,5 %.'],
        'week_drop' => ['label' => 'Forte baisse sur 5 séances', 'direction' => 'baisse', 'threshold' => 10, 'unit' => '%', 'min' => 2, 'max' => 40, 'quiet' => 5,
            'description' => 'Recul cumulé sur les 5 dernières séances.'],
        'year_low' => ['label' => 'Plus bas sur un an', 'direction' => 'baisse', 'threshold' => null, 'unit' => null, 'quiet' => 5,
            'description' => 'Clôture sous toutes celles des 250 séances précédentes (120 au minimum).'],
        'drawdown' => ['label' => 'Loin du plus haut sur un an', 'direction' => 'baisse', 'threshold' => 20, 'unit' => '%', 'min' => 5, 'max' => 80, 'quiet' => 5,
            'description' => 'Écart avec la plus haute clôture des 250 dernières séances, au moment où il franchit le seuil.'],
        'average_break_down' => ['label' => 'Passage sous la moyenne 50 séances', 'direction' => 'baisse', 'threshold' => null, 'unit' => null, 'quiet' => 5,
            'description' => 'La clôture passe sous la moyenne des 50 dernières séances, après au moins 5 séances au-dessus.'],
        'oversold' => ['label' => 'Titre survendu', 'direction' => 'baisse', 'threshold' => 30, 'unit' => 'RSI', 'min' => 5, 'max' => 45, 'quiet' => 5,
            'description' => 'RSI sur 14 séances sous le seuil : la baisse récente est inhabituellement rapide. Ce n’est pas un signal d’achat à lui seul.'],
        'rise_streak' => ['label' => 'Hausses successives', 'direction' => 'hausse', 'threshold' => 3, 'unit' => 'séances', 'min' => 2, 'max' => 20, 'quiet' => 0,
            'description' => 'Clôtures de plus en plus hautes, séance après séance. Une séance sans aucun échange ne compte pas et n’interrompt pas la série.'],
        'session_rise' => ['label' => 'Forte hausse en une séance', 'direction' => 'hausse', 'threshold' => 5, 'unit' => '%', 'min' => 1, 'max' => 7.5, 'quiet' => 0,
            'description' => 'Hausse du jour au moins égale au seuil. La BRVM limite la variation d’une séance à 7,5 %.'],
        'week_rise' => ['label' => 'Forte hausse sur 5 séances', 'direction' => 'hausse', 'threshold' => 10, 'unit' => '%', 'min' => 2, 'max' => 40, 'quiet' => 5,
            'description' => 'Progression cumulée sur les 5 dernières séances.'],
        'year_high' => ['label' => 'Plus haut sur un an', 'direction' => 'hausse', 'threshold' => null, 'unit' => null, 'quiet' => 5,
            'description' => 'Clôture au-dessus de toutes celles des 250 séances précédentes (120 au minimum).'],
        'average_break_up' => ['label' => 'Passage au-dessus de la moyenne 50 séances', 'direction' => 'hausse', 'threshold' => null, 'unit' => null, 'quiet' => 5,
            'description' => 'La clôture passe au-dessus de la moyenne des 50 dernières séances, après au moins 5 séances en dessous.'],
        'overbought' => ['label' => 'Titre suracheté', 'direction' => 'hausse', 'threshold' => 70, 'unit' => 'RSI', 'min' => 55, 'max' => 95, 'quiet' => 5,
            'description' => 'RSI sur 14 séances au-dessus du seuil : la hausse récente est inhabituellement rapide. Ce n’est pas un signal de vente à lui seul.'],
        'volume_spike' => ['label' => 'Volume anormal', 'direction' => 'neutre', 'threshold' => 5, 'unit' => 'fois', 'min' => 2, 'max' => 50, 'quiet' => 0,
            'description' => 'Volume rapporté au volume médian des 20 séances précédentes, pour au moins 1 million de FCFA échangés.'],
    ];

    /**
     * @param array{dates: string[], closes: float[], volumes: int[], variations: array<int, ?float>, dividends?: array} $series cours par séance, ajustés des divisions
     * @param array<string, ?float> $thresholds règle activée => seuil
     * @param int $i séance examinée
     * @return array<string, string> règle déclenchée => message
     */
    public static function evaluate(array $series, array $thresholds, int $i): array {
        if (!isset($series['rsi'])) {
            $series['rsi'] = TechnicalIndicatorsCalculator::rsiSeries($series['closes']);
        }
        $fired = [];
        foreach ($thresholds as $rule => $threshold) {
            $message = self::check($rule, $threshold, $series, $i);
            for ($back = 1; $message !== null && $back <= self::RULES[$rule]['quiet']; $back++) {
                if (self::check($rule, $threshold, $series, $i - $back) !== null) {
                    $message = null;
                }
            }
            if ($message !== null) {
                $fired[$rule] = $message;
            }
        }
        return $fired;
    }

    /** Message si la règle est vraie à la séance $i, sinon null (y compris quand l'historique est trop court). */
    private static function check(string $rule, ?float $threshold, array $s, int $i): ?string {
        if ($i < 1) {
            return null;
        }
        $closes = $s['closes'];
        $close = $closes[$i];
        switch ($rule) {
            case 'decline_streak':
            case 'rise_streak':
                $sign = $rule === 'decline_streak' ? -1 : 1;
                list($count, $from) = self::streak($s, $i, $sign);
                return $count >= $threshold
                    ? "$count séances de " . ($sign < 0 ? 'baisse' : 'hausse') . " d’affilée : " . self::move($s, $from, $i)
                    : null;

            case 'session_drop':
            case 'session_rise':
                $variation = $s['variations'][$i];
                if ($variation === null || ($rule === 'session_drop' ? -$variation : $variation) < $threshold) {
                    return null;
                }
                return self::percent($variation) . ' en une séance, à ' . self::fr($close) . ' FCFA' . self::dividendNote($s, $i - 1, $i);

            case 'week_drop':
            case 'week_rise':
                $from = $i - self::WEEK_SESSIONS;
                if ($from < 0) {
                    return null;
                }
                $change = self::change($closes[$from], $close);
                return ($rule === 'week_drop' ? -$change : $change) >= $threshold
                    ? 'En ' . self::WEEK_SESSIONS . ' séances : ' . self::move($s, $from, $i)
                    : null;

            case 'year_low':
            case 'year_high':
                $previous = self::before($closes, $i, self::YEAR_SESSIONS);
                if (count($previous) < self::MIN_YEAR_SESSIONS) {
                    return null;
                }
                $low = $rule === 'year_low';
                $record = $low ? min($previous) : max($previous);
                return ($low ? $close < $record : $close > $record)
                    ? 'Plus ' . ($low ? 'bas' : 'haut') . ' des ' . count($previous) . ' dernières séances : ' . self::fr($close) . ' FCFA (précédent : ' . self::fr($record) . ')'
                    : null;

            case 'drawdown':
                $previous = self::before($closes, $i, self::YEAR_SESSIONS);
                if (count($previous) < self::MIN_YEAR_SESSIONS) {
                    return null;
                }
                $high = max($previous);
                $change = self::change($high, $close);
                return -$change >= $threshold
                    ? self::fr(-$change, 2) . ' % sous le plus haut des ' . count($previous) . ' dernières séances (' . self::fr($high) . ' → ' . self::fr($close) . ' FCFA)'
                    : null;

            case 'average_break_down':
            case 'average_break_up':
                // Moyenne terminée à la séance examinée, comme la moyenne mobile affichée ailleurs.
                $window = self::before($closes, $i + 1, self::AVERAGE_SESSIONS);
                if (count($window) < self::AVERAGE_SESSIONS) {
                    return null;
                }
                $average = array_sum($window) / count($window);
                $down = $rule === 'average_break_down';
                return ($down ? $close < $average : $close > $average)
                    ? 'Passe ' . ($down ? 'sous' : 'au-dessus de') . ' sa moyenne ' . self::AVERAGE_SESSIONS . ' séances : ' . self::fr($close) . ' FCFA contre ' . self::fr($average)
                    : null;

            case 'oversold':
            case 'overbought':
                $rsi = $s['rsi'][$i] ?? null;
                if ($rsi === null || ($rule === 'oversold' ? $rsi > $threshold : $rsi < $threshold)) {
                    return null;
                }
                return ($rule === 'oversold' ? 'Survendu' : 'Suracheté') . ' : RSI à ' . self::fr($rsi, 1) . ', cours ' . self::fr($close) . ' FCFA';

            case 'volume_spike':
                $previous = self::before($s['volumes'], $i, self::VOLUME_SESSIONS);
                $median = count($previous) < self::VOLUME_SESSIONS ? null : MarketAnalytics::median($previous);
                $volume = $s['volumes'][$i];
                if (!$median || $volume * $close < self::VOLUME_MIN_TURNOVER || $volume / $median < $threshold) {
                    return null;
                }
                return self::fr($volume) . ' titres échangés, ' . self::fr($volume / $median, 1) . ' fois le volume habituel'
                    . ($s['variations'][$i] !== null ? ' ; cours ' . self::percent($s['variations'][$i]) : '');
        }
        throw new InvalidArgumentException("Règle inconnue : $rule");
    }

    /**
     * Séances consécutives dans le même sens finissant en $i.
     * @return array{0: int, 1: int} nombre de séances, et séance de départ (juste avant la première variation)
     */
    private static function streak(array $s, int $i, int $sign): array {
        $count = 0;
        $from = $i;
        for ($k = $i; $k >= 1; $k--) {
            $change = $s['closes'][$k] - $s['closes'][$k - 1];
            // La séance examinée doit elle-même bouger : pas d'alerte répétée un jour sans échange.
            if ($change == 0 && $s['volumes'][$k] <= 0 && $k < $i) {
                continue;
            }
            if ($change * $sign <= 0) {
                break;
            }
            $count++;
            $from = $k - 1;
        }
        return [$count, $from];
    }

    /** Les $length valeurs qui précèdent la position $i (moins si la série est plus courte). */
    private static function before(array $values, int $i, int $length): array {
        $start = max(0, $i - $length);
        return array_slice($values, $start, $i - $start);
    }

    private static function move(array $s, int $from, int $to): string {
        return self::percent(self::change($s['closes'][$from], $s['closes'][$to])) . ' depuis le ' . date('d/m', strtotime($s['dates'][$from]))
            . ' (' . self::fr($s['closes'][$from]) . ' → ' . self::fr($s['closes'][$to]) . ' FCFA)' . self::dividendNote($s, $from, $to);
    }

    /** Un dividende versé dans l'intervalle explique une partie de la baisse. */
    private static function dividendNote(array $s, int $from, int $to): string {
        if ($s['closes'][$to] >= $s['closes'][$from]) {
            return '';
        }
        $paid = 0.0;
        foreach ($s['dividends'] ?? [] as $dividend) {
            if ($dividend['date'] > $s['dates'][$from] && $dividend['date'] <= $s['dates'][$to]) {
                $paid += $dividend['amount'];
            }
        }
        return $paid > 0 ? ', dividende de ' . self::fr($paid) . ' FCFA versé entre-temps' : '';
    }

    private static function change(float $from, float $to): float {
        return $from > 0 ? round(($to / $from - 1) * 100, 4) : 0.0;
    }

    private static function percent(float $value): string {
        return ($value > 0 ? '+' : ($value < 0 ? '−' : '')) . self::fr(abs($value), 2) . ' %';
    }

    private static function fr(float $value, int $decimals = 0): string {
        return number_format($value, $decimals, ',', ' ');
    }
}
