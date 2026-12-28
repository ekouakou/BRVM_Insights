<?php
/**
 * Données jour par jour de l'écran Classements, pour son export Markdown/PDF.
 *
 * Les classements de l'écran (api_quotes.php volume_ranking et
 * performance_ranking, api_order_book.php ranking) donnent UN chiffre par
 * entreprise sur toute la période. Ici : une ligne par entreprise et par
 * séance, sans plafond, pour savoir quand chaque mouvement a eu lieu.
 *
 * Action :
 *   daily {start_date, end_date} → {
 *     quotes      cotation de chaque séance (cours, variation, volume, valeur)
 *     flow        échanges relevés en séance : volume, part acheteuse / vendeuse
 *                 (sens ESTIMÉ, voir ExecutionFlowBuilder), prix extrêmes relevés
 *     hourly      les mêmes échanges cumulés par heure de la journée
 *     book        carnet de fin de séance publié au bulletin officiel
 *     indices     BRVM Composite, séance par séance
 *     dividends, splits, meetings   ce qui peut expliquer un mouvement
 *     companies, index_series, factors, factor_values, rate_before, company_factors,
 *     sector_factors, valuation, news   le contexte de marché : indices de la BRVM,
 *                 matières premières, dollar, taux, PER et rendement officiels, presse
 *     holidays    fermetures connues, pour distinguer un jour férié d'une séance absente
 *   }
 *
 * stock_quotes.high_price / low_price ne sont PAS renvoyés : aucune source ne
 * les publie, ils valent toujours l'ouverture ou la clôture.
 *
 * Endpoint: api_rankings_daily.php
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'config.php';
require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
AuthGuard::requireAuth();

class RankingsDailyAPI {
    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest() {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = $input['action'] ?? '';
        try {
            if ($action !== 'daily') {
                throw new Exception("Action non reconnue: $action");
            }
            return $this->daily($input);
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function requiredDate($value, $label) {
        $date = is_string($value) ? DateTime::createFromFormat('Y-m-d', $value) : false;
        if (!$date || $date->format('Y-m-d') !== $value) {
            throw new Exception("$label requise (format attendu : AAAA-MM-JJ)");
        }
        return $value;
    }

    /** Lignes de la requête, colonnes numériques converties : PDO les rend en texte. */
    private function rows($sql, array $params, array $ints, array $floats = []) {
        $rows = $this->crud->executeCustomQuery($sql, $params);
        if ($rows === false) {
            throw new Exception('Lecture des données impossible');
        }
        foreach ($rows as &$row) {
            foreach ($ints as $key) {
                $row[$key] = $row[$key] !== null ? (int) $row[$key] : null;
            }
            foreach ($floats as $key) {
                $row[$key] = $row[$key] !== null ? (float) $row[$key] : null;
            }
        }
        unset($row);
        return $rows;
    }

    private function daily($input) {
        $start = $this->requiredDate($input['start_date'] ?? null, 'Date de début');
        $end = $this->requiredDate($input['end_date'] ?? null, 'Date de fin');
        if ($start > $end) {
            throw new Exception('La date de début doit précéder la date de fin');
        }
        $period = [$start, $end];

        $quotes = $this->rows(
            "SELECT q.company_id, q.trading_date AS date, q.open_price AS open, q.close_price AS close,
                    q.variation_percent, q.volume, q.turnover
             FROM stock_quotes q JOIN companies c ON c.id = q.company_id AND c.active = 1
             WHERE q.trading_date BETWEEN ? AND ?
             ORDER BY q.trading_date, q.company_id",
            $period, ['company_id', 'volume'], ['open', 'close', 'variation_percent', 'turnover']
        );

        // En titres ET en valeur : additionnés entre entreprises, les titres ne décrivent que les actions
        // à quelques dizaines de francs (Ecobank ETI fait les trois quarts des titres échangés de la cote).
        $sides = "SUM(f.executed_volume) AS executed_volume,
                  SUM(CASE WHEN f.pressure_side = 'achat' THEN f.executed_volume ELSE 0 END) AS buy_volume,
                  SUM(CASE WHEN f.pressure_side = 'vente' THEN f.executed_volume ELSE 0 END) AS sell_volume,
                  SUM(COALESCE(f.executed_value, 0)) AS executed_value,
                  SUM(CASE WHEN f.pressure_side = 'achat' THEN COALESCE(f.executed_value, 0) ELSE 0 END) AS buy_value,
                  SUM(CASE WHEN f.pressure_side = 'vente' THEN COALESCE(f.executed_value, 0) ELSE 0 END) AS sell_value";
        $flow = $this->rows(
            "SELECT f.company_id, f.trading_date AS date, $sides,
                    MIN(LEAST(f.price_start, f.price_end)) AS low_seen,
                    MAX(GREATEST(f.price_start, f.price_end)) AS high_seen
             FROM intraday_execution_flow f
             WHERE f.trading_date BETWEEN ? AND ?
             GROUP BY f.company_id, f.trading_date",
            $period, ['company_id', 'executed_volume', 'buy_volume', 'sell_volume'], ['low_seen', 'high_seen', 'executed_value', 'buy_value', 'sell_value']
        );

        // Heure du début de l'intervalle relevé ; le fixing de clôture est compté à part (hour = null).
        $hourly = $this->rows(
            "SELECT f.company_id, IF(f.is_closing_auction = 1, NULL, HOUR(f.interval_start)) AS hour, $sides,
                    COUNT(DISTINCT f.trading_date) AS days
             FROM intraday_execution_flow f
             WHERE f.trading_date BETWEEN ? AND ?
             GROUP BY f.company_id, hour",
            $period, ['company_id', 'hour', 'executed_volume', 'buy_volume', 'sell_volume', 'days'], ['executed_value', 'buy_value', 'sell_value']
        );

        $book = $this->rows(
            "SELECT company_id, DATE(snapshot_datetime) AS date, AVG(bid_residual_qty) AS bid_qty,
                    AVG(ask_residual_qty) AS ask_qty, AVG(spread_percent) AS spread_percent
             FROM order_book_snapshots
             WHERE DATE(snapshot_datetime) BETWEEN ? AND ?
             GROUP BY company_id, DATE(snapshot_datetime)",
            $period, ['company_id', 'bid_qty', 'ask_qty'], ['spread_percent']
        );

        $indices = $this->rows(
            "SELECT v.trading_date AS date, v.close_value AS value, v.variation_percent
             FROM index_values v JOIN market_indices i ON i.id = v.index_id
             WHERE i.code = 'BRVM-COMPOSITE' AND v.trading_date BETWEEN ? AND ?
             ORDER BY v.trading_date",
            $period, [], ['value', 'variation_percent']
        );

        // Les facteurs sont lus depuis treize mois avant le début : de quoi mesurer leur évolution sur un an.
        $factorsFrom = date('Y-m-d', strtotime($start . ' -400 days'));
        // Premier et dernier relevé officiel de PER et de rendement de la période, par entreprise.
        $valuation = $this->rows(
            "SELECT m.company_id, m.trading_date AS date, m.per, m.yield_net_percent
             FROM stock_daily_metrics m
             JOIN (SELECT company_id, MIN(trading_date) AS a, MAX(trading_date) AS b FROM stock_daily_metrics
                   WHERE trading_date BETWEEN ? AND ? GROUP BY company_id) t
               ON t.company_id = m.company_id AND m.trading_date IN (t.a, t.b)
             ORDER BY m.company_id, m.trading_date",
            $period, ['company_id'], ['per', 'yield_net_percent']
        );

        return ['success' => true, 'data' => [
            'companies' => $this->rows(
                'SELECT c.id AS company_id, c.symbol, c.name, c.sector_id, s.name AS sector
                 FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id WHERE c.active = 1 ORDER BY c.symbol',
                [], ['company_id', 'sector_id']
            ),
            // Tous les indices publiés, sauf les doublons d'import qui n'ont qu'une valeur.
            'index_series' => $this->rows(
                "SELECT i.code, i.name, v.trading_date AS date, v.close_value AS value, v.variation_percent
                 FROM index_values v JOIN market_indices i ON i.id = v.index_id
                 WHERE v.trading_date BETWEEN ? AND ?
                   AND i.id IN (SELECT index_id FROM index_values GROUP BY index_id HAVING COUNT(*) > 5)
                 ORDER BY i.code, v.trading_date",
                $period, [], ['value', 'variation_percent']
            ),
            'factors' => $this->rows(
                'SELECT id AS factor_id, code, name, category, unit, frequency, source_name FROM market_factors ORDER BY category, name',
                [], ['factor_id']
            ),
            'factor_values' => $this->rows(
                'SELECT factor_id, value_date AS date, value FROM market_factor_values WHERE value_date BETWEEN ? AND ? ORDER BY factor_id, value_date',
                [$factorsFrom, $end], ['factor_id'], ['value']
            ),
            // Dernière décision de taux connue avant la fenêtre : le taux en vigueur à son début.
            'rate_before' => $this->rows(
                "SELECT v.factor_id, v.value_date AS date, v.value FROM market_factor_values v
                 JOIN market_factors f ON f.id = v.factor_id AND f.frequency = 'decision'
                 WHERE v.value_date = (SELECT MAX(value_date) FROM market_factor_values WHERE factor_id = v.factor_id AND value_date < ?)",
                [$factorsFrom], ['factor_id'], ['value']
            ),
            'company_factors' => $this->rows(
                'SELECT company_id, factor_id, role, direction, rationale FROM company_market_factors',
                [], ['company_id', 'factor_id', 'direction']
            ),
            'sector_factors' => $this->rows(
                'SELECT sector_id, factor_id, role, direction, rationale FROM sector_market_factors',
                [], ['sector_id', 'factor_id', 'direction']
            ),
            'valuation' => $valuation,
            // company_ids : entreprises citées, séparées par des virgules ; null = article de marché général.
            'news' => $this->rows(
                "SELECT n.id, DATE(n.published_at) AS date, n.source, n.title, n.url,
                        (SELECT GROUP_CONCAT(l.company_id) FROM market_news_companies l WHERE l.news_id = n.id) AS company_ids
                 FROM market_news n
                 WHERE n.published_at >= ? AND n.published_at < DATE_ADD(?, INTERVAL 1 DAY)
                 ORDER BY n.published_at DESC",
                $period, ['id']
            ),
            'period' => ['start_date' => $start, 'end_date' => $end],
            'quotes' => $quotes,
            'flow' => $flow,
            'hourly' => $hourly,
            'book' => $book,
            'indices' => $indices,
            'dividends' => $this->rows(
                'SELECT company_id, payment_date AS date, net_amount FROM company_dividends WHERE payment_date BETWEEN ? AND ? ORDER BY payment_date',
                $period, ['company_id'], ['net_amount']
            ),
            'splits' => $this->rows(
                'SELECT company_id, effective_date AS date, ratio FROM stock_splits WHERE effective_date BETWEEN ? AND ? ORDER BY effective_date',
                $period, ['company_id'], ['ratio']
            ),
            // La même assemblée est annoncée par plusieurs bulletins successifs.
            'meetings' => $this->rows(
                "SELECT DISTINCT company_id, event_date AS date FROM market_bulletin_corporate_actions
                 WHERE action_type = 'assemblee_generale' AND company_id IS NOT NULL AND event_date BETWEEN ? AND ?
                 ORDER BY event_date",
                $period, ['company_id']
            ),
            'holidays' => $this->rows(
                'SELECT holiday_date AS date FROM market_holidays WHERE holiday_date BETWEEN ? AND ? ORDER BY holiday_date',
                $period, []
            ),
        ]];
    }
}

// Exécution. Pas de JSON_PRETTY_PRINT : deux ans de séances font plus de 20 000 lignes.
$api = new RankingsDailyAPI();
echo json_encode($api->handleRequest(), JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
