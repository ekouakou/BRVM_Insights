<?php
/**
 * Service de synchronisation BRVM (cotations, entreprises, indices).
 * Mutualise la logique utilisée par cron_sync_brvm.php et api_brvm_sync.php.
 */
require_once __DIR__ . '/StockSplitService.php';
require_once __DIR__ . '/TechnicalIndicatorsCalculator.php';

class BRVMSyncService {
    private $crud;
    private $scraper;

    public function __construct(DynamiqueCrud $crud, BRVMScraperFixed $scraper) {
        $this->crud = $crud;
        $this->scraper = $scraper;
    }

    /**
     * Synchronise les cotations + entreprises depuis le scraper d'actions
     */
    public function syncQuotes() {
        $scrapedData = $this->scraper->scrapeData();

        if (!$scrapedData || empty($scrapedData)) {
            throw new Exception("Aucune donnée récupérée du site BRVM (actions)");
        }

        $stats = ['processed' => 0, 'inserted' => 0, 'updated' => 0, 'failed' => 0, 'errors' => []];
        $today = date('Y-m-d');
        $touchedCompanyIds = [];

        $stale = $this->staleReason($scrapedData, $today);
        if ($stale !== null) {
            $stats['processed'] = count($scrapedData);
            $stats['skipped_reason'] = $stale;
            $stats['touched_company_ids'] = [];
            return $stats;
        }

        foreach ($scrapedData as $row) {
            $stats['processed']++;

            try {
                $companyId = $this->ensureCompanyExists($row);

                if (!$companyId) {
                    $stats['failed']++;
                    $stats['errors'][] = "Impossible de créer/trouver l'entreprise: " . ($row['Symbole'] ?? 'UNKNOWN');
                    continue;
                }

                $quoteData = $this->prepareQuoteData($row, $companyId, $today);
                $this->applySplitIfAny((int) $companyId, $quoteData);

                $existing = $this->crud->find('stock_quotes', [
                    'company_id' => $companyId,
                    'trading_date' => $today
                ]);

                if (!empty($existing)) {
                    $result = $this->crud->merge('stock_quotes', $quoteData, [
                        'company_id' => $companyId,
                        'trading_date' => $today
                    ]);
                    if ($result !== false) {
                        $stats['updated']++;
                    } else {
                        $stats['failed']++;
                    }
                } else {
                    $result = $this->crud->persist('stock_quotes', $quoteData);
                    if ($result) {
                        $stats['inserted']++;
                    } else {
                        $stats['failed']++;
                    }
                }

                $this->recordIntradaySnapshot($companyId, $quoteData);

                $touchedCompanyIds[] = $companyId;

            } catch (Exception $e) {
                $stats['failed']++;
                $stats['errors'][] = ($row['Symbole'] ?? 'UNKNOWN') . ": " . $e->getMessage();
            }
        }

        $stats['touched_company_ids'] = array_values(array_unique($touchedCompanyIds));

        // Consolidation du flux d'exécution intraday (TODO_CARNET_ORDRES.md) :
        // après 14h45 (séance close), transforme les cumuls de la journée en
        // intervalles persistés. buildPending() ne fait rien tant qu'il n'est
        // pas l'heure, et rien non plus si la journée est déjà consolidée —
        // l'appeler à chaque sync est donc quasi gratuit. Jamais bloquant
        // pour la synchronisation elle-même.
        try {
            require_once __DIR__ . '/ExecutionFlowBuilder.php';
            $builder = new ExecutionFlowBuilder($this->crud);
            $consolidated = $builder->buildPending($today);
            if (!empty($consolidated)) {
                $stats['execution_flow_consolidated'] = count($consolidated);
            }
        } catch (Exception $e) {
            $stats['errors'][] = 'Consolidation flux exécution: ' . $e->getMessage();
        }

        return $stats;
    }

    /**
     * Ajoute un relevé dans l'historique intrajournalier (une ligne par
     * synchronisation, jamais écrasée) pour pouvoir observer la variation du
     * cours au fil de la séance.
     */
    private function recordIntradaySnapshot($companyId, $quoteData) {
        $now = date('Y-m-d H:i:s');
        $price = (float) $quoteData['close_price'];

        $this->crud->persist('intraday_quotes', [
            'company_id' => $companyId,
            'quote_datetime' => $now,
            'price' => $price,
            'volume' => $quoteData['volume'],
            'variation_percent' => $quoteData['variation_percent']
        ]);

        $this->accumulateTotalVariation($companyId, $now, $price);
    }

    /**
     * Accumule la "variation totale" (churn intrajournalier) du jour pour
     * cette entreprise — somme des mouvements absolus entre relevés
     * intrajournaliers successifs (voir TODO_ANALYSES.md, point 8) :
     * hausses et baisses cumulées séparément dans intraday_total_variation,
     * plutôt que la variation nette (qui s'annule si le cours va-et-vient).
     *
     * Le premier relevé du jour démarre l'accumulateur à 0 — l'écart entre
     * la clôture de la veille et ce premier relevé n'est volontairement
     * pas compté ici (déjà visible via variation_percent ailleurs) ; seul
     * le mouvement observé *pendant* la séance compte dans ce total.
     */
    private function accumulateTotalVariation($companyId, $quoteDatetime, $price) {
        $tradingDate = substr($quoteDatetime, 0, 10);

        $existing = $this->crud->find('intraday_total_variation', [
            'company_id' => $companyId,
            'trading_date' => $tradingDate
        ]);

        if (empty($existing)) {
            $this->crud->persist('intraday_total_variation', [
                'company_id' => $companyId,
                'trading_date' => $tradingDate,
                'total_gain_percent' => 0,
                'total_loss_percent' => 0,
                'total_variation_percent' => 0,
                'snapshots_count' => 1,
                'last_price' => $price,
                'last_quote_datetime' => $quoteDatetime
            ]);
            return;
        }

        $row = $existing[0];
        $lastPrice = (float) $row['last_price'];
        $update = [
            'snapshots_count' => (int) $row['snapshots_count'] + 1,
            'last_price' => $price,
            'last_quote_datetime' => $quoteDatetime
        ];

        if ($lastPrice > 0) {
            $delta = ($price - $lastPrice) / $lastPrice * 100;
            $gain = (float) $row['total_gain_percent'];
            $loss = (float) $row['total_loss_percent'];

            if ($delta > 0) {
                $gain += $delta;
            } elseif ($delta < 0) {
                $loss += abs($delta);
            }

            $update['total_gain_percent'] = $gain;
            $update['total_loss_percent'] = $loss;
            $update['total_variation_percent'] = $gain + $loss;
        }

        $this->crud->merge('intraday_total_variation', $update, [
            'company_id' => $companyId,
            'trading_date' => $tradingDate
        ]);
    }

    /**
     * Synchronise les indices (BRVM-30, BRVM-COMPOSITE, BRVM-PRESTIGE, BRVM-PRINCIPAL...)
     */
    public function syncIndices() {
        $scrapedData = $this->scraper->scrapeIndices();

        if (!$scrapedData || empty($scrapedData)) {
            throw new Exception("Aucune donnée récupérée du site BRVM (indices)");
        }

        $stats = ['processed' => 0, 'inserted' => 0, 'updated' => 0, 'failed' => 0, 'errors' => []];
        $today = date('Y-m-d');

        // Les indices suivent les cotations : pas de séance enregistrée aujourd'hui, pas de valeur d'indice.
        if (empty($this->crud->executeCustomQuery('SELECT 1 FROM stock_quotes WHERE trading_date = ? LIMIT 1', [$today]))) {
            $stats['skipped_reason'] = "Aucune séance enregistrée ce jour";
            return $stats;
        }

        foreach ($scrapedData as $row) {
            $stats['processed']++;

            try {
                $indexId = $this->ensureIndexExists($row);

                if (!$indexId) {
                    $stats['failed']++;
                    $stats['errors'][] = "Impossible de créer/trouver l'indice: " . ($row['Nom'] ?? 'UNKNOWN');
                    continue;
                }

                $indexValueData = $this->prepareIndexValueData($row, $indexId, $today);

                $existing = $this->crud->find('index_values', [
                    'index_id' => $indexId,
                    'trading_date' => $today
                ]);

                if (!empty($existing)) {
                    $result = $this->crud->merge('index_values', $indexValueData, [
                        'index_id' => $indexId,
                        'trading_date' => $today
                    ]);
                    if ($result !== false) {
                        $stats['updated']++;
                    } else {
                        $stats['failed']++;
                    }
                } else {
                    $result = $this->crud->persist('index_values', $indexValueData);
                    if ($result) {
                        $stats['inserted']++;
                    } else {
                        $stats['failed']++;
                    }
                }

            } catch (Exception $e) {
                $stats['failed']++;
                $stats['errors'][] = ($row['Nom'] ?? 'UNKNOWN') . ": " . $e->getMessage();
            }
        }

        return $stats;
    }

    /**
     * S'assure que l'entreprise existe
     */
    private function ensureCompanyExists($row) {
        $symbol = trim($row['Symbole'] ?? '');

        if (empty($symbol)) {
            return false;
        }

        $existing = $this->crud->find('companies', ['symbol' => $symbol]);

        if (!empty($existing)) {
            return $existing[0]['id'];
        }

        $companyData = [
            'symbol' => $symbol,
            'name' => trim($row['Nom'] ?? $symbol),
            'full_name' => trim($row['Nom'] ?? $symbol),
            'active' => 1
        ];

        $countryId = $this->detectCountry($companyData['name']);
        if ($countryId) {
            $companyData['country_id'] = $countryId;
        }

        return $this->crud->persist('companies', $companyData);
    }

    /**
     * Détecte le pays à partir du nom
     */
    private function detectCountry($companyName) {
        $countryPatterns = [
            'COTE D\'IVOIRE' => 'CI',
            'SENEGAL' => 'SN',
            'BURKINA FASO' => 'BF',
            'BENIN' => 'BJ',
            'TOGO' => 'TG',
            'NIGER' => 'NE',
            'MALI' => 'ML'
        ];

        $upperName = strtoupper($companyName);

        foreach ($countryPatterns as $pattern => $code) {
            if (strpos($upperName, $pattern) !== false) {
                $country = $this->crud->find('countries', ['code' => $code]);
                return !empty($country) ? $country[0]['id'] : null;
            }
        }

        return null;
    }

    /** Dernière cotation connue avant une date. */
    private function lastQuoteBefore($companyId, $date) {
        $rows = $this->crud->executeCustomQuery(
            'SELECT trading_date, close_price, volume FROM stock_quotes WHERE company_id = ? AND trading_date < ? ORDER BY trading_date DESC LIMIT 1',
            [$companyId, $date]
        );
        return $rows ? $rows[0] : null;
    }

    /**
     * La page du site n'est pas datée : un jour férié ou avant l'ouverture, elle
     * montre encore la séance précédente. On refuse alors d'enregistrer la
     * séance sous la date du jour. Retourne le motif, ou null si tout va bien.
     */
    private function staleReason(array $scrapedData, string $today): ?string {
        $holiday = $this->crud->executeCustomQuery('SELECT reason FROM market_holidays WHERE holiday_date = ?', [$today]);
        if (!empty($holiday)) {
            return 'Jour férié';
        }

        $previous = [];
        $rows = $this->crud->executeCustomQuery('
            SELECT c.symbol, q.close_price, q.volume FROM stock_quotes q JOIN companies c ON c.id = q.company_id
            WHERE q.trading_date = (SELECT MAX(trading_date) FROM stock_quotes WHERE trading_date < ?)', [$today]) ?: [];
        foreach ($rows as $row) {
            $previous[$row['symbol']] = $row;
        }

        $totalVolume = 0;
        $compared = 0;
        $identical = 0;
        foreach ($scrapedData as $row) {
            $volume = $this->parseNumber($row['Volume'] ?? 0);
            $totalVolume += $volume;
            $known = $previous[trim($row['Symbole'] ?? '')] ?? null;
            if ($known && $volume > 0) {
                $compared++;
                $sameClose = abs($known['close_price'] - $this->parseNumber($row['Cours Clôture (FCFA)'] ?? 0)) < 0.01;
                $identical += $sameClose && (float) $known['volume'] === (float) $volume ? 1 : 0;
            }
        }
        if ($totalVolume <= 0) {
            return 'Aucun échange pour le moment (séance non commencée ou jour férié)';
        }
        if ($compared >= 10 && $identical >= $compared * 0.9) {
            return 'Le site affiche encore la séance précédente';
        }
        return null;
    }

    /** Division d'actions : le cours de référence publié s'écarte d'un facteur entier de la dernière clôture. */
    private function applySplitIfAny(int $companyId, array $quoteData): void {
        $last = $this->lastQuoteBefore($companyId, $quoteData['trading_date']);
        if (!$last || abs($quoteData['variation_percent']) > 10) {
            return; // variation hors limites de cotation : donnée douteuse, on ne réécrit pas l'historique dessus
        }
        $ratio = StockSplitService::detectRatio((float) $last['close_price'], (float) $quoteData['previous_close']);
        if ($ratio === null) {
            return;
        }
        // Après une longue interruption, la date de la division est inconnue : la
        // dater d'aujourd'hui fausserait tous les cours entre-temps.
        if (strtotime($quoteData['trading_date']) - strtotime($last['trading_date']) > 7 * 86400) {
            throw new Exception("division d'actions probable depuis le {$last['trading_date']} : lancer scripts/import_bulletin_history.php avant de resynchroniser");
        }
        $splits = new StockSplitService($this->crud->getPdo());
        $source = "Synchro : {$last['close_price']} -> {$quoteData['previous_close']}";
        if ($splits->apply($companyId, $quoteData['trading_date'], $ratio, $source)) {
            (new TechnicalIndicatorsCalculator($this->crud))->rebuildCompany($companyId);
        }
    }

    /**
     * Prépare les données de cotation
     */
    private function prepareQuoteData($row, $companyId, $tradingDate) {
        $openPrice = $this->parseNumber($row['Cours Ouverture (FCFA)'] ?? 0);
        $closePrice = $this->parseNumber($row['Cours Clôture (FCFA)'] ?? 0);
        $volume = $this->parseNumber($row['Volume'] ?? 0);
        $variationPercent = $this->parseNumber($row['Variation (%)'] ?? 0);

        // Jour sans échange : le site affiche une ouverture à 0, qui donnerait un plus bas à 0.
        if ($openPrice <= 0) {
            $openPrice = $closePrice;
        }

        // La colonne « Cours veille » du site ne correspond pas à la clôture précédente ;
        // la variation publiée, elle, est fiable : on en déduit le cours de référence.
        $previousClose = $variationPercent > -100 ? round($closePrice / (1 + $variationPercent / 100), 2) : $closePrice;
        $last = $this->lastQuoteBefore($companyId, $tradingDate);
        if ($last && abs($last['close_price'] / max($previousClose, 0.01) - 1) < 0.005) {
            $previousClose = (float) $last['close_price']; // même valeur, sans l'arrondi de la variation
        }

        $variationValue = $closePrice - $previousClose;
        $turnover = $volume * $closePrice;

        return [
            'company_id' => $companyId,
            'trading_date' => $tradingDate,
            'open_price' => $openPrice,
            'close_price' => $closePrice,
            // NB: le site BRVM n'expose pas le vrai plus haut/plus bas intrajournalier sur
            // cette page ; on approxime avec open/close en attendant une source plus précise.
            'high_price' => max($openPrice, $closePrice),
            'low_price' => min($openPrice, $closePrice),
            'previous_close' => $previousClose,
            'volume' => $volume,
            'variation_percent' => $variationPercent,
            'variation_value' => $variationValue,
            'turnover' => $turnover
        ];
    }

    /**
     * S'assure que l'indice existe (créé automatiquement si le site en ajoute un nouveau)
     */
    private function ensureIndexExists($row) {
        $name = trim($row['Nom'] ?? '');

        if (empty($name)) {
            return false;
        }

        $code = $this->nameToIndexCode($name);

        $existing = $this->crud->find('market_indices', ['code' => $code]);

        if (!empty($existing)) {
            return $existing[0]['id'];
        }

        return $this->crud->persist('market_indices', [
            'code' => $code,
            'name' => $name,
            'active' => 1
        ]);
    }

    /**
     * Normalise un nom d'indice ("BRVM - COMPOSITE") en code ("BRVM-COMPOSITE").
     *
     * Le bloc "Indice Total Return" de brvm.org utilise un tiret cadratin
     * ("BRVM – COMPOSITE TOTAL RETURN", U+2013) plutôt qu'un tiret simple —
     * normalisé ici en "-" avant le reste du traitement, sinon il serait
     * conservé tel quel (non reconnu par les regex ci-dessous, qui ne
     * ciblent que le tiret ASCII) et produirait un code illisible.
     * market_indices.code est VARCHAR(40) (migration 013) — assez large
     * pour les noms d'indices sectoriels ("BRVM-CONSOMMATION-DISCRETIONNAIRE"
     * fait 34 caractères).
     */
    private function nameToIndexCode($name) {
        $code = strtoupper(trim($name));
        $code = str_replace(['–', '—'], '-', $code);
        $code = preg_replace('/\s*-\s*/', '-', $code);
        $code = preg_replace('/\s+/', '-', $code);
        return substr($code, 0, 40);
    }

    /**
     * Prépare les données de valeur d'indice
     */
    private function prepareIndexValueData($row, $indexId, $tradingDate) {
        $closeValue = $this->parseNumber($row['Fermeture'] ?? 0);
        $previousClose = $this->parseNumber($row['Fermeture précédente'] ?? 0);
        $variationPercent = $this->parseNumber($row['Variation (%)'] ?? 0);

        return [
            'index_id' => $indexId,
            'trading_date' => $tradingDate,
            // open/high/low ne sont pas fournis par cette page ; seule la clôture est fiable.
            'close_value' => $closeValue,
            'variation_percent' => $variationPercent
        ];
    }

    /**
     * Parse un nombre depuis différents formats
     */
    private function parseNumber($value) {
        if (is_numeric($value)) {
            return (float) $value;
        }

        $cleaned = str_replace([' ', ','], ['', '.'], trim($value));
        return is_numeric($cleaned) ? (float) $cleaned : 0;
    }
}
