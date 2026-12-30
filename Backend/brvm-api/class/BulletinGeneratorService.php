<?php
/**
 * Bulletin « reconstitué » pour un jour sans Bulletin Officiel de la Cote
 * (BOC) mis à disposition par la BRVM : recompose les sections calculables
 * depuis les cotations déjà en base (stock_quotes, index_values,
 * synchronisées en continu par BRVMSyncService, indépendamment du PDF
 * officiel), sans jamais inventer les sections qui n'existent QUE dans le
 * PDF (marché obligataire, OPCVM, avis/communiqués, assemblées, carnet
 * d'ordres...) — elles sont listées en avertissement plutôt qu'omises en
 * silence.
 *
 * PER et rendement net ne sont pas recalculés depuis les états financiers
 * (companies.shares_outstanding n'a pas d'historique, voir le commentaire
 * de la migration 024_bulletin_stock_metrics.sql) : on reprend le dernier
 * PER/rendement net officiel connu (table bulletin_stock_metrics, extrait
 * d'un vrai BOC) et on le ramène au cours du jour généré, en supposant BNPA
 * et dividende net inchangés depuis — exactement l'hypothèse que fait la
 * BRVM elle-même entre deux publications de résultats.
 *
 * Lecture seule : ne crée jamais de ligne dans market_bulletins, le résultat
 * n'est pas persisté (voir api_bulletin_generate.php).
 */
class BulletinGeneratorService {
    /** Sections d'un BOC réel qui n'ont aucune donnée source hors du PDF officiel. */
    const UNAVAILABLE_SECTIONS = [
        "Marché obligataire (cotations non synchronisées en continu)",
        "OPCVM / valeurs liquidatives",
        "Avis et communiqués (NOTICES / RELEASES)",
        "Assemblées générales à venir",
        "Carnet d'ordres non exécutés",
    ];

    private $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    public function build(string $date): array {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            throw new Exception("Date invalide: $date");
        }

        $existing = $this->row('SELECT id, title FROM market_bulletins WHERE publish_date = ?', [$date]);

        $quotes = $this->rows(
            'SELECT sq.company_id, c.symbol, c.name, s.name AS sector_name, c.shares_outstanding,
                    sq.previous_close, sq.open_price, sq.close_price, sq.variation_percent, sq.volume, sq.turnover
             FROM stock_quotes sq
             INNER JOIN companies c ON c.id = sq.company_id
             LEFT JOIN sectors s ON s.id = c.sector_id
             WHERE sq.trading_date = ?
             ORDER BY s.name, c.symbol',
            [$date]
        );

        if (!$quotes) {
            throw new Exception("Aucune cotation enregistrée pour le $date — rien à reconstituer. Synchronise d'abord les cours de cette séance.");
        }

        $metricsByCompany = [];
        foreach ($this->latestMetricsBefore($date) as $m) {
            $metricsByCompany[(int) $m['company_id']] = $m;
        }

        $rows = [];
        $gains = 0;
        $losses = 0;
        $flat = 0;
        $capitalization = 0.0;
        $volume = 0;
        $turnover = 0.0;

        foreach ($quotes as $q) {
            $close = (float) $q['close_price'];
            [$per, $yieldPercent] = $this->projectMetrics($metricsByCompany[(int) $q['company_id']] ?? null, $close);

            $variation = $q['variation_percent'] !== null ? (float) $q['variation_percent'] : null;
            if ($variation !== null) {
                if ($variation > 0) {
                    $gains++;
                } elseif ($variation < 0) {
                    $losses++;
                } else {
                    $flat++;
                }
            }

            $volume += (int) $q['volume'];
            $turnover += (float) $q['turnover'];
            if ($q['shares_outstanding']) {
                $capitalization += (float) $q['shares_outstanding'] * $close;
            }

            $rows[] = [
                'sector' => $q['sector_name'] ?: 'Non classé',
                'symbol' => $q['symbol'],
                'name' => $q['name'],
                'previous_close' => (float) $q['previous_close'],
                'open' => (float) $q['open_price'],
                'close' => $close,
                'variation_percent' => $variation,
                'volume' => (int) $q['volume'],
                'turnover' => (float) $q['turnover'],
                'per' => $per,
                'yield_net_percent' => $yieldPercent,
            ];
        }

        return [
            'date' => $date,
            'already_official' => $existing !== null,
            'official_title' => $existing['title'] ?? null,
            'indices' => $this->indices($date),
            'summary' => [
                'capitalization' => $capitalization,
                'volume' => $volume,
                'turnover' => $turnover,
                'count' => count($rows),
                'gains' => $gains,
                'losses' => $losses,
                'flat' => $flat,
            ],
            'top_gains' => $this->topMovers($rows, true),
            'top_losses' => $this->topMovers($rows, false),
            'rows' => $rows,
            'unavailable_sections' => self::UNAVAILABLE_SECTIONS,
        ];
    }

    /** Dernière ligne bulletin_stock_metrics connue de chaque société, avant $date (donc issue d'un vrai BOC). */
    private function latestMetricsBefore(string $date): array {
        return $this->rows(
            'SELECT bsm.company_id, bsm.close_price AS ref_close, bsm.per AS ref_per, bsm.yield_net_percent AS ref_yield
             FROM bulletin_stock_metrics bsm
             INNER JOIN (
                 SELECT company_id, MAX(publish_date) AS max_date
                 FROM bulletin_stock_metrics
                 WHERE company_id IS NOT NULL AND publish_date < ?
                 GROUP BY company_id
             ) latest ON latest.company_id = bsm.company_id AND latest.max_date = bsm.publish_date',
            [$date]
        );
    }

    /** PER = cours / BNPA et rendement = dividende net / cours, BNPA et dividende déduits du dernier BOC connu. */
    private function projectMetrics(?array $ref, float $close): array {
        if (!$ref || $close <= 0 || (float) $ref['ref_close'] <= 0) {
            return [null, null];
        }

        $per = null;
        if ($ref['ref_per'] !== null && (float) $ref['ref_per'] > 0) {
            $impliedEps = (float) $ref['ref_close'] / (float) $ref['ref_per'];
            if ($impliedEps > 0) {
                $per = round($close / $impliedEps, 2);
            }
        }

        $yieldPercent = null;
        if ($ref['ref_yield'] !== null) {
            $impliedDividend = (float) $ref['ref_yield'] / 100 * (float) $ref['ref_close'];
            $yieldPercent = round($impliedDividend / $close * 100, 2);
        }

        return [$per, $yieldPercent];
    }

    private function indices(string $date): array {
        return $this->rows(
            "SELECT mi.code, mi.name, iv.close_value, iv.variation_percent
             FROM index_values iv
             INNER JOIN market_indices mi ON mi.id = iv.index_id
             WHERE iv.trading_date = ?
             ORDER BY mi.code",
            [$date]
        );
    }

    /** Cinq plus fortes hausses (desc=true) ou baisses (desc=false), triées par ampleur. */
    private function topMovers(array $rows, bool $gainers): array {
        $filtered = array_values(array_filter($rows, function ($r) use ($gainers) {
            $v = $r['variation_percent'];
            return $v !== null && ($gainers ? $v > 0 : $v < 0);
        }));
        usort($filtered, function ($a, $b) use ($gainers) {
            return $gainers
                ? $b['variation_percent'] <=> $a['variation_percent']
                : $a['variation_percent'] <=> $b['variation_percent'];
        });
        return array_slice($filtered, 0, 5);
    }

    private function rows(string $sql, array $params = []): array {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    private function row(string $sql, array $params = []): ?array {
        $found = $this->rows($sql, $params);
        return $found[0] ?? null;
    }
}
