<?php
/**
 * Simulation d'une règle d'achat/vente dans les conditions de la BRVM.
 *
 *  - le signal est connu à la clôture : l'ordre part à la séance SUIVANTE, au cours d'ouverture ;
 *  - frais prélevés à l'achat et à la vente ;
 *  - aucun ordre exécuté sans échange, ni à l'achat d'un titre bloqué à la
 *    hausse, ni à la vente d'un titre bloqué à la baisse (limite de ±7,5 %) ;
 *  - on n'absorbe qu'une part du volume du jour : un gros ordre s'étale sur plusieurs séances ;
 *  - dividendes nets encaissés tant que le titre est détenu.
 *
 * La vente à découvert n'est pas simulée : elle n'existe pas à la BRVM pour un particulier.
 */
class BacktestEngine {
    /** Les cours étant arrondis au pas de cotation, une séance « à la limite » affiche entre 7,0 et 7,5 %. */
    public const LIMIT_PERCENT = 7.0;

    /**
     * @param array<int, array{date: string, open: float, close: float, volume: float, variation: ?float, signal: ?string}> $sessions
     * @param array<int, array{date: string, amount: float}> $dividends
     * @param array{capital: float, fee_percent: float, participation_percent: float} $options
     */
    public static function simulate(array $sessions, array $dividends, array $options): array {
        $capital = $options['capital'];
        $fee = $options['fee_percent'] / 100;
        $participation = $options['participation_percent'] / 100;

        $cash = $capital;
        $shares = 0;
        $order = null;
        $trade = null;
        $trades = [];
        $curve = [];
        $fees = 0.0;
        $dividendCash = 0.0;
        $delayed = 0;
        $nextDividend = 0;

        foreach ($sessions as $session) {
            while ($nextDividend < count($dividends) && $dividends[$nextDividend]['date'] <= $session['date']) {
                if ($shares > 0) {
                    $received = $shares * $dividends[$nextDividend]['amount'];
                    $cash += $received;
                    $dividendCash += $received;
                    $trade['dividends'] += $received;
                }
                $nextDividend++;
            }

            if ($order !== null) {
                $price = $session['open'];
                $available = (int) floor($session['volume'] * $participation);
                if ($price <= 0 || $available < 1 || self::isBlocked($session, $order)) {
                    $delayed++;
                } elseif ($order === 'buy') {
                    $quantity = min($available, (int) floor($cash / ($price * (1 + $fee))));
                    if ($quantity > 0) {
                        $cost = $quantity * $price;
                        $cash -= $cost * (1 + $fee);
                        $fees += $cost * $fee;
                        $shares += $quantity;
                        $trade = $trade ?? ['entry_date' => $session['date'], 'bought' => 0, 'cost' => 0.0, 'sold' => 0, 'proceeds' => 0.0, 'dividends' => 0.0];
                        $trade['bought'] += $quantity;
                        $trade['cost'] += $cost;
                    }
                    if ($quantity < $available) {
                        $order = null; // plus rien à acheter
                    }
                } else {
                    $quantity = min($available, $shares);
                    $proceeds = $quantity * $price;
                    $cash += $proceeds * (1 - $fee);
                    $fees += $proceeds * $fee;
                    $shares -= $quantity;
                    $trade['sold'] += $quantity;
                    $trade['proceeds'] += $proceeds;
                    if ($shares === 0) {
                        $trades[] = self::closeTrade($trade, $session['date'], $fee);
                        $trade = null;
                        $order = null;
                    }
                }
            }

            $curve[] = ['date' => $session['date'], 'equity' => ($cash + $shares * $session['close']) / $capital * 100];

            // Le signal du jour n'agit qu'à partir de la séance suivante.
            if ($session['signal'] === 'buy') {
                // Un achat en cours de vente partielle attend la fin de la vente.
                $order = $order === 'sell' ? $order : ($trade === null || $order === 'buy' ? 'buy' : $order);
            } elseif ($session['signal'] === 'sell') {
                $order = $shares > 0 ? 'sell' : null;
            }
        }

        return [
            'trades' => $trades,
            'curve' => $curve,
            'return_percent' => $curve ? round(end($curve)['equity'] - 100, 2) : null,
            'fees_percent' => round($fees / $capital * 100, 2),
            'dividends_percent' => round($dividendCash / $capital * 100, 2),
            'delayed_sessions' => $delayed,
            'open_position' => $trade === null ? null : [
                'entry_date' => $trade['entry_date'],
                'entry_price' => round($trade['cost'] / $trade['bought'], 2),
            ],
        ];
    }

    /** Titre ouvert à sa limite et resté dessus : l'ordre du mauvais côté ne trouve pas de contrepartie. */
    private static function isBlocked(array $session, string $order): bool {
        if ($session['variation'] === null || abs($session['open'] - $session['close']) > 0.001 * $session['close']) {
            return false;
        }
        return $order === 'buy' ? $session['variation'] >= self::LIMIT_PERCENT : $session['variation'] <= -self::LIMIT_PERCENT;
    }

    private static function closeTrade(array $trade, string $date, float $fee): array {
        $paid = $trade['cost'] * (1 + $fee);
        $received = $trade['proceeds'] * (1 - $fee) + $trade['dividends'];
        return [
            'entry_date' => $trade['entry_date'],
            'entry_price' => round($trade['cost'] / $trade['bought'], 2),
            'exit_date' => $date,
            'exit_price' => round($trade['proceeds'] / $trade['sold'], 2),
            'return_percent' => round(($received / $paid - 1) * 100, 2),
        ];
    }
}
