<?php
/**
 * Divisions (fractionnements) d'actions.
 *
 * Choix : les cours passés sont réécrits en base dans l'unité actuelle
 * (cours / ratio, volume * ratio), et stock_quotes.split_factor garde le
 * facteur appliqué. Tous les écrans et indicateurs lisent donc une série
 * continue sans avoir à connaître les divisions, et le cours réellement coté
 * reste retrouvable : close_price * split_factor.
 */
class StockSplitService {
    /** En dessous, un écart s'explique par des séances manquantes (±7,5 % par séance), pas par une division. */
    private const MIN_RATIO = 1.8;
    private const TOLERANCE = 0.03;

    private $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /**
     * Compare la clôture précédente au cours de référence du jour (donné par
     * la bourse en unité nouvelle). Retourne 10.0 pour une division par 10,
     * 0.1 pour un regroupement 1 pour 10, null sinon.
     */
    public static function detectRatio(float $previousClose, float $officialPrevious): ?float {
        if ($previousClose <= 0 || $officialPrevious <= 0) {
            return null;
        }
        $ratio = $previousClose / $officialPrevious;
        $inverse = $ratio < 1;
        $magnitude = $inverse ? 1 / $ratio : $ratio;
        $rounded = round($magnitude);
        if ($magnitude < self::MIN_RATIO || abs($magnitude - $rounded) / $rounded > self::TOLERANCE) {
            return null;
        }
        return $inverse ? 1 / $rounded : (float) $rounded;
    }

    /** Facteur à appliquer à un cours coté à $date pour l'exprimer dans l'unité actuelle. */
    public function factorAt(int $companyId, string $date): float {
        $stmt = $this->pdo->prepare('SELECT ratio FROM stock_splits WHERE company_id = ? AND effective_date > ?');
        $stmt->execute([$companyId, $date]);
        return (float) array_product($stmt->fetchAll(PDO::FETCH_COLUMN) ?: [1]);
    }

    /**
     * Enregistre une division et ajuste tout l'historique antérieur.
     * Sans effet si elle est déjà connue. Retourne true si elle a été appliquée.
     */
    public function apply(int $companyId, string $effectiveDate, float $ratio, string $source): bool {
        $this->pdo->beginTransaction();
        try {
            $insert = $this->pdo->prepare('INSERT IGNORE INTO stock_splits (company_id, effective_date, ratio, source) VALUES (?, ?, ?, ?)');
            $insert->execute([$companyId, $effectiveDate, $ratio, $source]);
            if ($insert->rowCount() === 0) {
                $this->pdo->rollBack();
                return false;
            }

            $this->run("UPDATE stock_quotes SET
                    open_price = open_price / :r1, close_price = close_price / :r2,
                    high_price = high_price / :r3, low_price = low_price / :r4,
                    previous_close = previous_close / :r5, variation_value = variation_value / :r6,
                    volume = ROUND(volume * :r7), split_factor = split_factor * :r8
                WHERE company_id = :company AND trading_date < :date", $ratio, 8, $companyId, $effectiveDate);
            $this->run('UPDATE stock_daily_metrics SET reference_price = reference_price / :r1
                WHERE company_id = :company AND trading_date < :date', $ratio, 1, $companyId, $effectiveDate);
            $this->run('UPDATE company_dividends SET net_amount = net_amount / :r1
                WHERE company_id = :company AND payment_date < :date', $ratio, 1, $companyId, $effectiveDate);

            // Positions et alertes saisies dans l'ancienne unité.
            $this->run("UPDATE portfolio_holdings SET quantity = quantity * :r1, average_purchase_price = average_purchase_price / :r2
                WHERE company_id = :company AND status = 'achete' AND COALESCE(purchase_date, DATE(created_at)) < :date AND DATE(created_at) < :entered",
                $ratio, 2, $companyId, $effectiveDate, [':entered' => $effectiveDate]);
            $this->run('UPDATE price_alerts SET target_price = target_price / :r1
                WHERE company_id = :company AND DATE(created_at) < :date', $ratio, 1, $companyId, $effectiveDate);

            $this->adjustIntraday($companyId, $effectiveDate, $ratio);

            $shares = $this->pdo->prepare('UPDATE companies SET shares_outstanding = ROUND(shares_outstanding * ?) WHERE id = ?');
            $shares->execute([$ratio, $companyId]);

            $this->pdo->commit();
            return true;
        } catch (Exception $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    /**
     * Relevés de séance et carnet d'ordres. Une ligne n'est convertie que si son
     * prix est dans l'ancienne unité par rapport à la clôture (déjà ajustée) du
     * même jour : relançable sans risque, et exact le jour même de la division.
     */
    public function adjustIntraday(int $companyId, string $effectiveDate, float $ratio): void {
        $tables = [
            ['intraday_quotes', 'DATE(t.quote_datetime)', 't.price',
                't.price = t.price / :r1, t.bid_price = t.bid_price / :r2, t.ask_price = t.ask_price / :r3, t.volume = ROUND(t.volume * :r4)', 4],
            ['intraday_execution_flow', 't.trading_date', 't.price_end',
                't.price_start = t.price_start / :r1, t.price_end = t.price_end / :r2, t.executed_volume = ROUND(t.executed_volume * :r3)', 3],
            ['order_book_snapshots', 'DATE(t.snapshot_datetime)', 'COALESCE(t.reference_price, t.best_bid_price, t.best_ask_price)',
                't.best_bid_price = t.best_bid_price / :r1, t.best_ask_price = t.best_ask_price / :r2, t.reference_price = t.reference_price / :r3,
                 t.spread_abs = t.spread_abs / :r4, t.bid_residual_qty = ROUND(t.bid_residual_qty * :r5), t.ask_residual_qty = ROUND(t.ask_residual_qty * :r6)', 6],
        ];
        foreach ($tables as list($table, $day, $price, $changes, $ratioCount)) {
            // MySQL évalue les SET de gauche à droite, mais le filtre WHERE porte sur les valeurs d'origine.
            $this->run("UPDATE $table t JOIN stock_quotes q ON q.company_id = t.company_id AND q.trading_date = $day
                SET $changes
                WHERE t.company_id = :company AND $day <= :date AND q.close_price > 0 AND $price > 0
                  AND LN($price / q.close_price) * :direction > :threshold",
                $ratio, $ratioCount, $companyId, $effectiveDate,
                [':direction' => $ratio > 1 ? 1 : -1, ':threshold' => abs(log($ratio)) / 2]);
        }
    }

    private function run(string $sql, float $ratio, int $ratioCount, int $companyId, string $date, array $extra = []): void {
        $params = [':company' => $companyId, ':date' => $date] + $extra;
        for ($i = 1; $i <= $ratioCount; $i++) {
            $params[":r$i"] = $ratio;
        }
        $this->pdo->prepare($sql)->execute($params);
    }
}
