<?php
/**
 * Performance nette de positions réellement achetées : frais d'achat et de
 * vente, dividendes nets encaissés, impôt éventuel sur la plus-value, et
 * comparaison avec le même argent placé aux mêmes dates dans l'indice.
 */
class PortfolioPerformance {
    /**
     * @param array<int, array{company_id: int, symbol: string, name: string, quantity: float, price: float, date: ?string, close: ?float}> $positions
     * @param array<int, array<int, array{date: string, amount: float}>> $dividends par entreprise, nets et ajustés des divisions
     * @param array<int, array{date: string, value: float}> $index indice, ordre chronologique
     * @param array{fee_percent: float, capital_gain_tax_percent: float} $options
     */
    public static function compute(array $positions, array $dividends, array $index, array $options): array {
        $fee = $options['fee_percent'] / 100;
        $tax = $options['capital_gain_tax_percent'] / 100;
        $rows = [];
        $total = ['invested' => 0.0, 'net_value' => 0.0, 'dividends' => 0.0, 'fees' => 0.0, 'tax' => 0.0];
        $compared = ['invested' => 0.0, 'result' => 0.0, 'index_value' => 0.0];

        foreach ($positions as $p) {
            if ($p['close'] === null || $p['quantity'] <= 0 || $p['price'] <= 0) {
                continue;
            }
            $purchase = $p['quantity'] * $p['price'];
            $invested = $purchase * (1 + $fee);
            $gross = $p['quantity'] * $p['close'];
            $afterFees = $gross * (1 - $fee);
            $capitalTax = max(0, $afterFees - $invested) * $tax;
            $received = 0.0;
            foreach ($p['date'] !== null ? ($dividends[$p['company_id']] ?? []) : [] as $dividend) {
                if ($dividend['date'] > $p['date']) {
                    $received += $dividend['amount'] * $p['quantity'];
                }
            }
            $netValue = $afterFees - $capitalTax;
            $result = $netValue + $received;

            $indexReturn = $p['date'] !== null ? self::indexReturn($index, $p['date']) : null;
            if ($indexReturn !== null) {
                $compared['invested'] += $invested;
                $compared['result'] += $result;
                $compared['index_value'] += $invested * (1 + $indexReturn / 100);
            }

            $rows[] = [
                'company_id' => $p['company_id'],
                'symbol' => $p['symbol'],
                'name' => $p['name'],
                'quantity' => $p['quantity'],
                'purchase_date' => $p['date'],
                'purchase_price' => $p['price'],
                'close_price' => $p['close'],
                'invested' => round($invested, 2),
                'net_value' => round($netValue, 2),
                'dividends' => round($received, 2),
                'fees' => round($purchase * $fee + $gross * $fee, 2),
                'tax' => round($capitalTax, 2),
                'net_gain' => round($result - $invested, 2),
                'net_return_percent' => round(($result / $invested - 1) * 100, 2),
                'price_return_percent' => round(($p['close'] / $p['price'] - 1) * 100, 2),
                // Cours à partir duquel vendre ne fait rien perdre, dividendes déjà encaissés compris.
                'break_even_price' => round(max(0, $invested - $received) / ($p['quantity'] * (1 - $fee)), 2),
                'index_return_percent' => $indexReturn,
            ];
            $total['invested'] += $invested;
            $total['net_value'] += $netValue;
            $total['dividends'] += $received;
            $total['fees'] += $purchase * $fee + $gross * $fee;
            $total['tax'] += $capitalTax;
        }

        $gain = $total['net_value'] + $total['dividends'] - $total['invested'];
        return [
            'positions' => $rows,
            'totals' => array_map(function ($v) { return round($v, 2); }, $total) + [
                'net_gain' => round($gain, 2),
                'net_return_percent' => $total['invested'] > 0 ? round($gain / $total['invested'] * 100, 2) : null,
            ],
            // Comparaison limitée aux positions achetées depuis le début de l'indice : même périmètre des deux côtés.
            'benchmark' => $compared['invested'] > 0 ? [
                'portfolio_return_percent' => round(($compared['result'] / $compared['invested'] - 1) * 100, 2),
                'index_return_percent' => round(($compared['index_value'] / $compared['invested'] - 1) * 100, 2),
                'invested' => round($compared['invested'], 2),
            ] : null,
        ];
    }

    /** Performance de l'indice depuis la dernière valeur connue à la date d'achat ; null si l'indice n'existait pas. */
    private static function indexReturn(array $index, string $date): ?float {
        $start = null;
        foreach ($index as $point) {
            if ($point['date'] > $date) {
                break;
            }
            $start = $point['value'];
        }
        return $start ? round((end($index)['value'] / $start - 1) * 100, 2) : null;
    }
}
