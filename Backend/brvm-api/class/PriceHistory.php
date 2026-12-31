<?php
/**
 * Historique des cours de clôture de chaque société, le plus long possible :
 * stock_quotes (déjà ajustés des divisions de titres), complétés vers le
 * passé par les clôtures des bulletins officiels (bulletin_stock_metrics),
 * ramenées au même pied en les divisant par les divisions survenues depuis.
 * Les bulletins anciens n'ont pas toutes les séances. Lecture seule.
 *
 * Compatible PHP 7.4.
 */
class PriceHistory {
    private $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /** @return array<int, array{dates:string[],closes:float[],volumes:array,first_quote:?string}> */
    public function series(?int $companyId): array {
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
}
