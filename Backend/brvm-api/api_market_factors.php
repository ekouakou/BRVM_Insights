<?php
/**
 * Facteurs externes qui pèsent sur les cours — endpoint: api_market_factors.php
 *
 *   overview   chaque facteur (dernier niveau, variations, série mensuelle) et l'exposition des sociétés
 *   company    facteurs d'une société, avec la pression actuelle et la corrélation observée
 *   history    historique d'un facteur : statistiques, comparaison au cours d'une société, articles par mois
 *   news       actualité financière, filtrable par société ou par facteur (with_content : avec le texte enregistré)
 *   article    un article et son texte enregistré
 *   article_update   {id, content?, is_partial?, symbols?} : texte corrigé à la main, sociétés rattachées
 *   article_refetch  {id, overwrite_manual?} : relève à nouveau le texte sur le site d'origine
 *   refresh    relève les sources (dollar, matières premières, taux BCEAO, fils d'actualité)
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
require_once 'class/MarketFactorAnalytics.php';
require_once 'class/MarketFactorsScraper.php';
require_once 'class/MarketNewsScraper.php';
AuthGuard::requireAuth();

class MarketFactorsAPI {
    /** Mois de série renvoyés pour les graphes. */
    private const SERIES_MONTHS = 36;

    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest(): array {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        try {
            switch ($input['action'] ?? '') {
                case 'overview':
                    return ['success' => true, 'data' => $this->overview()];
                case 'company':
                    return ['success' => true, 'data' => $this->company((int) ($input['company_id'] ?? 0))];
                case 'sector':
                    return ['success' => true, 'data' => $this->sector(
                        (int) ($input['company_id'] ?? 0),
                        max(1, min(1000, (int) ($input['news_limit'] ?? 30))),
                        !empty($input['with_content'])
                    )];
                case 'history':
                    return ['success' => true, 'data' => $this->history(
                        (string) ($input['factor_code'] ?? ''),
                        (int) ($input['company_id'] ?? 0),
                        max(0, min(600, (int) ($input['months'] ?? 0)))
                    )];
                case 'news':
                    return ['success' => true, 'data' => $this->news(
                        (int) ($input['company_id'] ?? 0),
                        max(1, min(1000, (int) ($input['limit'] ?? 60))),
                        (string) ($input['factor_code'] ?? ''),
                        !empty($input['with_content'])
                    )];
                case 'article':
                    return ['success' => true, 'data' => $this->article((int) ($input['id'] ?? 0))];
                case 'article_update':
                    return $this->articleUpdate($input);
                case 'article_refetch':
                    return $this->articleRefetch($input);
                case 'refresh':
                    set_time_limit(180);
                    return ['success' => true, 'data' => $this->refresh()];
                default:
                    throw new Exception('Action non reconnue: ' . ($input['action'] ?? ''));
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    /** Relevé à la demande : facteurs, fils d'actualité, puis le texte des articles tout juste trouvés. */
    private function refresh(): array {
        $news = new MarketNewsScraper($this->crud);
        $results = (new MarketFactorsScraper($this->crud))->syncAll() + $news->syncFeeds();
        $results['texte_articles'] = $news->syncArticleContents(10);
        return $results;
    }

    /** @return array<int, array> facteur (id) => ligne, avec 'monthly' ('AAAA-MM' => valeur) et 'latest' */
    private function factors(): array {
        $factors = array_column($this->crud->executeCustomQuery('SELECT * FROM market_factors ORDER BY FIELD(category, "taux", "change", "matiere_premiere"), name') ?: [], null, 'id');
        $rows = $this->crud->executeCustomQuery('SELECT factor_id, value_date, value FROM market_factor_values ORDER BY factor_id, value_date') ?: [];
        $values = [];
        foreach ($rows as $row) {
            $values[(int) $row['factor_id']][] = ['date' => $row['value_date'], 'value' => (float) $row['value']];
        }
        foreach ($factors as $id => &$factor) {
            $series = $values[(int) $id] ?? [];
            $factor['values'] = $series;
            $factor['latest'] = $series ? end($series) : null;
            $factor['monthly'] = $factor['frequency'] === 'decision' ? [] : MarketFactorAnalytics::monthlyAverages($series);
        }
        unset($factor);
        return $factors;
    }

    /** Série mensuelle utile à l'investisseur de la zone : en FCFA pour les matières premières cotées en dollars. */
    private static function xofSeries(array $factor, array $usdXof): array {
        return $factor['category'] === 'matiere_premiere' ? MarketFactorAnalytics::toXof($factor['monthly'], $usdXof) : $factor['monthly'];
    }

    private static function usdXof(array $factors): array {
        foreach ($factors as $factor) {
            if ($factor['code'] === 'USD_XOF') {
                return $factor['monthly'];
            }
        }
        return [];
    }

    private function exposures(?int $companyId = null): array {
        $where = 'c.active = 1' . ($companyId ? ' AND c.id = ?' : '');
        $params = $companyId ? [$companyId] : [];
        $companyRows = $this->crud->executeCustomQuery(
            "SELECT x.company_id, x.factor_id, x.role, x.direction, x.rationale, c.symbol, c.name
             FROM company_market_factors x JOIN companies c ON c.id = x.company_id
             WHERE $where ORDER BY c.symbol",
            $params
        ) ?: [];
        $sectorRows = $this->crud->executeCustomQuery(
            "SELECT c.id AS company_id, s.factor_id, s.role, s.direction, s.rationale, c.symbol, c.name
             FROM companies c
             JOIN sector_market_factors s ON s.sector_id = c.sector_id
             WHERE $where ORDER BY c.symbol",
            $params
        ) ?: [];

        // Les expositions spécifiques à une société priment sur celles de son secteur.
        $merged = [];
        foreach ($sectorRows as $row) {
            $merged[$row['company_id'] . ':' . $row['factor_id']] = $row;
        }
        foreach ($companyRows as $row) {
            $merged[$row['company_id'] . ':' . $row['factor_id']] = $row;
        }
        return array_values($merged);
    }

    /** @return array<int, array<string, float>> société => ['AAAA-MM' => cours moyen] */
    private function stockMonthly(array $companyIds): array {
        if (!$companyIds) {
            return [];
        }
        $rows = $this->crud->executeCustomQuery(
            'SELECT company_id, DATE_FORMAT(trading_date, "%Y-%m") AS month, AVG(close_price) AS close
             FROM stock_quotes WHERE company_id IN (' . implode(',', array_map('intval', $companyIds)) . ')
             GROUP BY company_id, month ORDER BY month'
        ) ?: [];
        $result = [];
        foreach ($rows as $row) {
            $result[(int) $row['company_id']][$row['month']] = (float) $row['close'];
        }
        return $result;
    }

    private function describeExposures(array $exposures, array $factors, array $counts): array {
        $usdXof = self::usdXof($factors);
        $stocks = $this->stockMonthly(array_unique(array_column($exposures, 'company_id')));
        $result = [];
        foreach ($exposures as $exposure) {
            $factor = $factors[$exposure['factor_id']] ?? null;
            if ($factor === null) {
                continue;
            }
            $series = self::xofSeries($factor, $usdXof);
            $change3m = MarketFactorAnalytics::changePercent($series, 3);
            $sensitivity = MarketFactorAnalytics::sensitivity($stocks[(int) $exposure['company_id']] ?? [], $series);
            $direction = (int) $exposure['direction'];
            $pressure = $factor['frequency'] === 'decision'
                ? MarketFactorAnalytics::ratePressure(MarketFactorAnalytics::rateChange($factor['values'], date('Y-m-d')), $direction)
                : MarketFactorAnalytics::pressure($change3m, $direction);
            $result[] = [
                'company_id' => (int) $exposure['company_id'],
                'symbol' => $exposure['symbol'],
                'company_name' => $exposure['name'],
                'factor_code' => $factor['code'],
                'factor_name' => $factor['name'],
                'role' => $exposure['role'],
                'direction' => $direction,
                'rationale' => $exposure['rationale'],
                'change_3m_percent' => $change3m,
                'change_12m_percent' => MarketFactorAnalytics::changePercent($series, 12),
                'pressure' => $pressure,
                'correlation' => $sensitivity['lags'][0],
                'best_lag' => $sensitivity['best_lag'],
                'best_correlation' => $sensitivity['best_lag'] !== null ? $sensitivity['lags'][$sensitivity['best_lag']] : null,
                'company_news_count' => $counts['companies'][(int) $exposure['company_id']] ?? 0,
                'factor_news_count' => $counts['factors'][$factor['code']] ?? 0,
            ];
        }
        return $result;
    }

    private function overview(): array {
        $factors = $this->factors();
        $usdXof = self::usdXof($factors);
        $counts = $this->newsCounts();
        $list = [];
        foreach ($factors as $factor) {
            $list[] = self::factorRow($factor, $usdXof, $counts);
        }
        return ['factors' => $list, 'exposures' => $this->describeExposures($this->exposures(), $factors, $counts)];
    }

    /** Un facteur tel que l'API le renvoie : dernier niveau, variations, série des graphes. */
    private static function factorRow(array $factor, array $usdXof, array $counts): array {
        $monthly = $factor['monthly'];
        $xof = self::xofSeries($factor, $usdXof);
        $series = [];
        foreach (array_slice($monthly, -self::SERIES_MONTHS, null, true) as $month => $value) {
            $series[] = ['month' => $month, 'value' => round($value, 4), 'value_xof' => isset($xof[$month]) ? round($xof[$month], 2) : null];
        }
        return [
            'code' => $factor['code'],
            'name' => $factor['name'],
            'category' => $factor['category'],
            'unit' => $factor['unit'],
            'frequency' => $factor['frequency'],
            'source_name' => $factor['source_name'],
            'description' => $factor['description'],
            'last_value' => $factor['latest'] ? $factor['latest']['value'] : null,
            'last_date' => $factor['latest'] ? $factor['latest']['date'] : null,
            'last_synced_at' => $factor['last_synced_at'],
            'change_1m_percent' => MarketFactorAnalytics::changePercent($monthly, 1),
            'change_3m_percent' => MarketFactorAnalytics::changePercent($monthly, 3),
            'change_12m_percent' => MarketFactorAnalytics::changePercent($monthly, 12),
            // Ce que voit une société qui vend ou achète en FCFA.
            'change_3m_xof_percent' => MarketFactorAnalytics::changePercent($xof, 3),
            'change_12m_xof_percent' => MarketFactorAnalytics::changePercent($xof, 12),
            'series' => $series,
            // Taux : l'historique des décisions, pas une série mensuelle.
            'decisions' => $factor['frequency'] === 'decision' ? $factor['values'] : [],
            'news_count' => $counts['factors'][$factor['code']] ?? 0,
        ];
    }

    /**
     * Facteurs de marché du secteur d'activité d'une société : ce qui pèse sur
     * tout son métier, ce qui pèse sur chacune de ses concurrentes cotées, et
     * la presse du secteur.
     */
    private function sector(int $companyId, int $newsLimit, bool $withContent): array {
        if ($companyId <= 0) {
            throw new Exception("ID de l'entreprise requis");
        }
        $rows = $this->crud->executeCustomQuery(
            'SELECT c.id, c.symbol, c.name, c.sector_id, s.name AS sector_name FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id WHERE c.id = ?',
            [$companyId]
        ) ?: [];
        if (!$rows) {
            throw new Exception('Entreprise introuvable');
        }
        $company = $rows[0];
        $base = ['company' => ['company_id' => (int) $company['id'], 'symbol' => $company['symbol'], 'name' => $company['name']]];
        if ($company['sector_id'] === null) {
            return $base + ['sector' => null, 'factors' => [], 'peers' => [], 'exposures' => [], 'news' => []];
        }
        $sectorId = (int) $company['sector_id'];
        $factors = $this->factors();
        $usdXof = self::usdXof($factors);
        $counts = $this->newsCounts();

        $list = [];
        $links = $this->crud->executeCustomQuery(
            'SELECT x.factor_id, x.role, x.direction, x.rationale FROM sector_market_factors x JOIN market_factors f ON f.id = x.factor_id
             WHERE x.sector_id = ? ORDER BY FIELD(f.category, "taux", "change", "matiere_premiere"), f.name',
            [$sectorId]
        ) ?: [];
        foreach ($links as $link) {
            $factor = $factors[$link['factor_id']] ?? null;
            if ($factor === null) {
                continue;
            }
            $direction = (int) $link['direction'];
            $row = self::factorRow($factor, $usdXof, $counts);
            if ($factor['frequency'] === 'decision') {
                $points = MarketFactorAnalytics::rateChange($factor['values'], date('Y-m-d'));
                $pressure = MarketFactorAnalytics::ratePressure($points, $direction);
            } else {
                $points = null;
                $pressure = MarketFactorAnalytics::pressure(MarketFactorAnalytics::changePercent(self::xofSeries($factor, $usdXof), 3), $direction);
            }
            $list[] = $row + ['role' => $link['role'], 'direction' => $direction, 'rationale' => $link['rationale'], 'change_3m_points' => $points, 'pressure' => $pressure];
        }

        $peers = $this->crud->executeCustomQuery('SELECT id, symbol, name FROM companies WHERE sector_id = ? AND active = 1 ORDER BY symbol', [$sectorId]) ?: [];
        $peerIds = array_map('intval', array_column($peers, 'id'));
        $exposures = array_values(array_filter($this->exposures(), function ($exposure) use ($peerIds) {
            return in_array((int) $exposure['company_id'], $peerIds, true);
        }));
        $described = $this->describeExposures($exposures, $factors, $counts);

        return $base + [
            'sector' => ['id' => $sectorId, 'name' => $company['sector_name']],
            'factors' => $list,
            'peers' => array_map(function ($peer) {
                return ['company_id' => (int) $peer['id'], 'symbol' => $peer['symbol'], 'name' => $peer['name']];
            }, $peers),
            'exposures' => $described,
            'news' => $this->sectorNews($sectorId, array_values(array_unique(array_merge(array_column($list, 'code'), array_column($described, 'factor_code')))), $newsLimit, $withContent),
        ];
    }

    /**
     * Presse du secteur : articles rattachés à l'une de ses sociétés, ou dont
     * le titre parle d'un facteur du secteur. Le texte n'est chargé que pour
     * les articles retenus.
     */
    private function sectorNews(int $sectorId, array $factorCodes, int $limit, bool $withContent): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT n.id, n.source, n.title, n.url, n.published_at, n.content_status, x.char_count, x.is_partial, x.is_manual, x.updated_at, x.stored_at,
                    (SELECT GROUP_CONCAT(c.symbol ORDER BY c.symbol) FROM market_news_companies nc JOIN companies c ON c.id = nc.company_id WHERE nc.news_id = n.id) AS symbols,
                    EXISTS (SELECT 1 FROM market_news_companies nc JOIN companies c ON c.id = nc.company_id WHERE nc.news_id = n.id AND c.sector_id = ?) AS in_sector
             FROM market_news n LEFT JOIN market_news_contents x ON x.news_id = n.id
             ORDER BY COALESCE(n.published_at, n.fetched_at) DESC, n.id DESC LIMIT ' . self::FACTOR_NEWS_SCAN,
            [$sectorId]
        ) ?: [];
        $rows = array_slice(array_values(array_filter($rows, function ($row) use ($factorCodes) {
            return (int) $row['in_sector'] === 1 || array_intersect($factorCodes, MarketNewsScraper::matchFactors($row['title']));
        })), 0, $limit);
        if ($withContent && $rows) {
            $ids = array_map('intval', array_column($rows, 'id'));
            $contents = array_column($this->crud->executeCustomQuery('SELECT news_id, content FROM market_news_contents WHERE news_id IN (' . implode(',', $ids) . ')') ?: [], 'content', 'news_id');
            foreach ($rows as &$row) {
                $row['content'] = $contents[$row['id']] ?? null;
            }
            unset($row);
        }
        return array_map(function ($row) use ($withContent) {
            return self::newsRow($row, $withContent);
        }, $rows);
    }

    private function company(int $companyId): array {
        if ($companyId <= 0) {
            throw new Exception("ID de l'entreprise requis");
        }
        return [
            'exposures' => $this->describeExposures($this->exposures($companyId), $this->factors(), $this->newsCounts()),
            'news' => $this->news($companyId, 15),
        ];
    }

    private function history(string $factorCode, int $companyId, int $months): array {
        $factors = $this->factors();
        $factor = null;
        foreach ($factors as $candidate) {
            if ($candidate['code'] === $factorCode) {
                $factor = $candidate;
            }
        }
        if ($factor === null) {
            throw new Exception('Facteur inconnu : ' . $factorCode);
        }
        $base = [
            'factor' => ['code' => $factor['code'], 'name' => $factor['name'], 'category' => $factor['category'], 'unit' => $factor['unit'], 'frequency' => $factor['frequency'], 'source_name' => $factor['source_name']],
            'decisions' => $factor['frequency'] === 'decision' ? $factor['values'] : [],
            'news_by_month' => $this->newsByMonth($factorCode),
        ];
        if ($factor['frequency'] === 'decision') {
            return $base + ['series' => [], 'stats' => null, 'stats_unit' => $factor['unit'], 'company' => null];
        }

        // Matières premières : tout est jugé en FCFA, ce que paie ou encaisse une société de la zone.
        $inXof = $factor['category'] === 'matiere_premiere';
        $native = MarketFactorAnalytics::window($factor['monthly'], $months);
        $xof = MarketFactorAnalytics::window(self::xofSeries($factor, self::usdXof($factors)), $months);
        $reference = $inXof ? $xof : $native;

        $company = null;
        $allStock = [];
        $stock = [];
        if ($companyId > 0) {
            $row = $this->crud->executeCustomQuery('SELECT id, symbol, name FROM companies WHERE id = ?', [$companyId]);
            if ($row) {
                $allStock = $this->stockMonthly([$companyId])[$companyId] ?? [];
                $stock = array_intersect_key($allStock, $reference);
                $sensitivity = MarketFactorAnalytics::sensitivity($allStock, $inXof ? self::xofSeries($factor, self::usdXof($factors)) : $factor['monthly']);
                $company = [
                    'company_id' => (int) $row[0]['id'],
                    'symbol' => $row[0]['symbol'],
                    'name' => $row[0]['name'],
                    'stats' => MarketFactorAnalytics::seriesStats($stock),
                    'lags' => $sensitivity['lags'],
                    'best_lag' => $sensitivity['best_lag'],
                ];
            }
        }
        // Base 100 au premier mois où les deux séries existent : avant, la comparaison n'a pas de sens.
        // Pour le cours du titre, on prolonge jusqu'au dernier mois disponible (ex: mois en cours avant publication Pink Sheet).
        $common = array_keys(array_intersect_key($reference, $stock));
        $stockForIndex = $common
            ? array_filter($allStock, function ($m) use ($common) { return $m >= $common[0]; }, ARRAY_FILTER_USE_KEY)
            : [];
        $factorIndex = $common ? MarketFactorAnalytics::rebase($reference, $common[0]) : [];
        $stockIndex = $common ? MarketFactorAnalytics::rebase($stockForIndex, $common[0]) : [];

        $allMonths = array_unique(array_merge(array_keys($native), array_keys($stockForIndex)));
        sort($allMonths);

        $series = [];
        foreach ($allMonths as $month) {
            $series[] = [
                'month' => $month,
                'value' => isset($native[$month]) ? round($native[$month], 4) : null,
                'value_xof' => isset($xof[$month]) ? round($xof[$month], 2) : null,
                'stock' => isset($stockForIndex[$month]) ? round($stockForIndex[$month], 2) : null,
                'factor_index' => $common && $month >= $common[0] ? ($factorIndex[$month] ?? null) : null,
                'stock_index' => $common && $month >= $common[0] ? ($stockIndex[$month] ?? null) : null,
            ];
        }
        return $base + [
            'series' => $series,
            'stats' => MarketFactorAnalytics::seriesStats($reference),
            'stats_unit' => $inXof ? 'FCFA' . str_replace('USD', '', $factor['unit']) : $factor['unit'],
            'company' => $company,
        ];
    }

    /** @return array<int, array{month: string, count: int}> articles parlant du facteur, par mois de parution */
    private function newsByMonth(string $factorCode): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT title, DATE_FORMAT(COALESCE(published_at, fetched_at), "%Y-%m") AS month FROM market_news ORDER BY COALESCE(published_at, fetched_at) DESC, id DESC LIMIT ' . self::FACTOR_NEWS_SCAN
        ) ?: [];
        $counts = [];
        foreach ($rows as $row) {
            if (in_array($factorCode, MarketNewsScraper::matchFactors($row['title']), true)) {
                $counts[$row['month']] = ($counts[$row['month']] ?? 0) + 1;
            }
        }
        ksort($counts);
        $result = [];
        foreach ($counts as $month => $count) {
            $result[] = ['month' => $month, 'count' => $count];
        }
        return $result;
    }

    /** Articles récents parmi lesquels on cherche ceux d'un facteur : le sujet se lit dans le titre. */
    private const FACTOR_NEWS_SCAN = 2000;

    private function news(int $companyId, int $limit, string $factorCode = '', bool $withContent = false): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT n.id, n.source, n.title, n.url, n.published_at, n.content_status, x.char_count, x.is_partial, x.is_manual, x.updated_at, x.stored_at' . ($withContent ? ', x.content' : '') . ',
                    (SELECT GROUP_CONCAT(c.symbol ORDER BY c.symbol) FROM market_news_companies nc JOIN companies c ON c.id = nc.company_id WHERE nc.news_id = n.id) AS symbols
             FROM market_news n LEFT JOIN market_news_contents x ON x.news_id = n.id' . ($companyId > 0 ? ' JOIN market_news_companies f ON f.news_id = n.id AND f.company_id = ?' : '') . '
             ORDER BY COALESCE(n.published_at, n.fetched_at) DESC, n.id DESC LIMIT ' . ($factorCode !== '' ? self::FACTOR_NEWS_SCAN : (int) $limit),
            $companyId > 0 ? [$companyId] : []
        ) ?: [];
        if ($factorCode !== '') {
            $rows = array_slice(array_values(array_filter($rows, function ($row) use ($factorCode) {
                return in_array($factorCode, MarketNewsScraper::matchFactors($row['title']), true);
            })), 0, $limit);
        }
        return array_map(function ($row) use ($withContent) {
            return self::newsRow($row, $withContent);
        }, $rows);
    }

    /** Un article tel que l'API le renvoie ; le texte n'est joint que sur demande. */
    private static function newsRow(array $row, bool $withContent): array {
        $item = [
            'id' => (int) $row['id'],
            'source' => $row['source'],
            'title' => $row['title'],
            'url' => $row['url'],
            'published_at' => $row['published_at'],
            'symbols' => $row['symbols'] !== null && $row['symbols'] !== '' ? explode(',', $row['symbols']) : [],
            'factors' => MarketNewsScraper::matchFactors($row['title']),
            // Texte gardé en copie : le lien peut cesser de fonctionner si le site retire l'article.
            'content_status' => $row['content_status'],
            'has_content' => $row['char_count'] !== null,
            'content_chars' => $row['char_count'] !== null ? (int) $row['char_count'] : null,
            'is_partial' => (int) ($row['is_partial'] ?? 0) === 1,
            'content_stored_at' => $row['stored_at'] ?? null,
            'is_manual' => (int) ($row['is_manual'] ?? 0) === 1,
            'content_updated_at' => $row['updated_at'] ?? null,
        ];
        if ($withContent) {
            $item['content'] = $row['content'] ?? null;
        }
        return $item;
    }

    /**
     * Correction manuelle d'un article : son texte (collé par l'utilisateur) et,
     * si « symbols » est fourni, la liste des sociétés auxquelles il est rattaché.
     */
    private function articleUpdate(array $input): array {
        $id = (int) ($input['id'] ?? 0);
        if (!$id) {
            throw new Exception('id requis');
        }
        $news = new MarketNewsScraper($this->crud);
        if (array_key_exists('content', $input)) {
            $content = (string) $input['content'];
            if (strlen($content) > 2097152) {
                throw new Exception('Texte trop long (2 Mo au maximum)');
            }
            $news->updateArticle($id, $content, !empty($input['is_partial']));
        } else {
            $this->article($id); // lève « Article introuvable » si besoin
        }
        if (array_key_exists('symbols', $input)) {
            if (!is_array($input['symbols'])) {
                throw new Exception('symbols doit être une liste de codes');
            }
            $news->setArticleCompanies($id, $input['symbols']);
        }
        return ['success' => true, 'data' => $this->article($id)];
    }

    /** Nouveau relevé du texte sur le site d'origine. La copie existante est gardée si la page ne livre plus rien. */
    private function articleRefetch(array $input): array {
        $id = (int) ($input['id'] ?? 0);
        if (!$id) {
            throw new Exception('id requis');
        }
        $result = (new MarketNewsScraper($this->crud))->refreshArticle($id, !empty($input['overwrite_manual']));
        return ['success' => true, 'data' => ['result' => $result, 'article' => $this->article($id)]];
    }

    /** Un article avec son texte enregistré. */
    private function article(int $id): array {
        $rows = $this->crud->executeCustomQuery(
            'SELECT n.id, n.source, n.title, n.url, n.published_at, n.content_status, n.content_error, x.char_count, x.is_partial, x.is_manual, x.updated_at, x.stored_at, x.content,
                    (SELECT GROUP_CONCAT(c.symbol ORDER BY c.symbol) FROM market_news_companies nc JOIN companies c ON c.id = nc.company_id WHERE nc.news_id = n.id) AS symbols
             FROM market_news n LEFT JOIN market_news_contents x ON x.news_id = n.id WHERE n.id = ?',
            [$id]
        ) ?: [];
        if (!$rows) {
            throw new Exception('Article introuvable');
        }
        $item = self::newsRow($rows[0], true);
        $item['content_error'] = $rows[0]['content_error'];
        return $item;
    }

    /** @return array{factors: array<string, int>, companies: array<int, int>} nombre d'articles par facteur et par société */
    private function newsCounts(): array {
        $factors = [];
        $titles = $this->crud->executeCustomQuery('SELECT title FROM market_news ORDER BY COALESCE(published_at, fetched_at) DESC, id DESC LIMIT ' . self::FACTOR_NEWS_SCAN) ?: [];
        foreach ($titles as $row) {
            foreach (MarketNewsScraper::matchFactors($row['title']) as $code) {
                $factors[$code] = ($factors[$code] ?? 0) + 1;
            }
        }
        $companies = [];
        foreach ($this->crud->executeCustomQuery('SELECT company_id, COUNT(*) AS n FROM market_news_companies GROUP BY company_id') ?: [] as $row) {
            $companies[(int) $row['company_id']] = (int) $row['n'];
        }
        return ['factors' => $factors, 'companies' => $companies];
    }
}

$api = new MarketFactorsAPI();
echo json_encode($api->handleRequest(), JSON_UNESCAPED_UNICODE);
