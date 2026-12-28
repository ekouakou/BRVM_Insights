<?php
require_once __DIR__ . '/HttpFetcher.php';
require_once __DIR__ . '/MarketFactorAnalytics.php';

/**
 * Relève les facteurs externes auprès de sources publiques et officielles :
 *   - dollar : cours de référence euro-dollar de la BCE (le FCFA est arrimé à l'euro) ;
 *   - matières premières : « Pink Sheet » mensuelle de la Banque mondiale ;
 *   - taux directeurs : page d'accueil de la BCEAO.
 *
 * Les méthodes parse*() ne touchent ni au réseau ni à la base (voir tests/run.php).
 */
class MarketFactorsScraper {
    private const ECB_RECENT = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';
    private const ECB_FULL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml';
    private const WORLD_BANK_PAGE = 'https://www.worldbank.org/en/research/commodity-markets';
    private const BCEAO_PAGE = 'https://www.bceao.int/fr';
    /** Rien d'antérieur n'est utile : l'historique des cours commence en 2025. */
    private const HISTORY_START = '2023-01-01';

    private $crud;
    private $fetcher;

    public function __construct(DynamiqueCrud $crud, ?HttpFetcher $fetcher = null) {
        $this->crud = $crud;
        $this->fetcher = $fetcher ?: new HttpFetcher(60);
    }

    /** @return array<string, array{ok: bool, count: int, message: string}> */
    public function syncAll(): array {
        $result = [];
        foreach (['dollar' => 'syncFx', 'matieres_premieres' => 'syncCommodities', 'taux_bceao' => 'syncBceaoRates'] as $key => $method) {
            try {
                $result[$key] = $this->$method();
            } catch (Exception $e) {
                $result[$key] = ['ok' => false, 'count' => 0, 'message' => $e->getMessage()];
            }
        }
        return $result;
    }

    public function syncFx(): array {
        $factor = $this->factor('USD_XOF');
        $known = $this->crud->executeCustomQuery('SELECT COUNT(*) AS n FROM market_factor_values WHERE factor_id = ?', [$factor['id']]);
        $xml = $this->fetcher->fetch(((int) ($known[0]['n'] ?? 0)) > 0 ? self::ECB_RECENT : self::ECB_FULL);
        if ($xml === false) {
            throw new Exception('BCE injoignable');
        }
        $rates = self::parseEcbRates($xml);
        if (!$rates) {
            throw new Exception('Aucun cours euro-dollar lu dans le fichier de la BCE');
        }
        $values = [];
        foreach ($rates as $date => $eurUsd) {
            if ($date >= self::HISTORY_START) {
                $values[$date] = MarketFactorAnalytics::XOF_PER_EUR / $eurUsd;
            }
        }
        return $this->store($factor['id'], $values, 'cours du dollar');
    }

    public function syncCommodities(): array {
        $page = $this->fetcher->fetch(self::WORLD_BANK_PAGE);
        // L'adresse du classeur change à chaque édition annuelle : on la lit sur la page.
        if ($page === false || !preg_match('~https?://[^"\'\s]+CMO-Historical-Data-Monthly\.xlsx~i', $page, $m)) {
            throw new Exception('Lien du classeur mensuel introuvable sur la page de la Banque mondiale');
        }
        $path = tempnam(sys_get_temp_dir(), 'cmo');
        try {
            if (!$this->fetcher->download($m[0], $path)) {
                throw new Exception('Téléchargement du classeur de la Banque mondiale échoué');
            }
            $factors = $this->crud->executeCustomQuery("SELECT id, source_key FROM market_factors WHERE category = 'matiere_premiere'") ?: [];
            $series = self::parsePinkSheet($path, array_column($factors, 'source_key'));
        } finally {
            @unlink($path);
        }
        $count = 0;
        $missing = [];
        foreach ($factors as $factor) {
            $values = array_filter($series[$factor['source_key']] ?? [], function ($date) { return $date >= self::HISTORY_START; }, ARRAY_FILTER_USE_KEY);
            if (!$values) {
                $missing[] = $factor['source_key'];
                continue;
            }
            $count += $this->store((int) $factor['id'], $values, '')['count'];
        }
        return [
            'ok' => !$missing,
            'count' => $count,
            'message' => $missing ? 'Colonnes absentes du classeur : ' . implode(', ', $missing) : "$count prix mensuels à jour",
        ];
    }

    public function syncBceaoRates(): array {
        $html = $this->fetcher->fetch(self::BCEAO_PAGE);
        if ($html === false) {
            throw new Exception('BCEAO injoignable');
        }
        $rates = self::parseBceaoRates($html);
        if ($rates === null) {
            throw new Exception('Taux directeurs introuvables sur la page de la BCEAO');
        }
        $count = 0;
        foreach (['BCEAO_TAUX_MIN' => 'minimum', 'BCEAO_TAUX_MARGINAL' => 'marginal'] as $code => $key) {
            $count += $this->store((int) $this->factor($code)['id'], [$rates['effective_date'] => $rates[$key]], '')['count'];
        }
        return ['ok' => true, 'count' => $count, 'message' => sprintf('Taux minimum %s %%, guichet marginal %s %%, en vigueur depuis le %s', $rates['minimum'], $rates['marginal'], $rates['effective_date'])];
    }

    /** @return array<string, float> date => dollars pour un euro */
    public static function parseEcbRates(string $xml): array {
        $rates = [];
        if (preg_match_all('~<Cube time=["\'](\d{4}-\d{2}-\d{2})["\']>(.*?)</Cube>~s', $xml, $days, PREG_SET_ORDER)) {
            foreach ($days as $day) {
                if (preg_match('~currency=["\']USD["\'] rate=["\']([0-9.]+)["\']~', $day[2], $m) && (float) $m[1] > 0) {
                    $rates[$day[1]] = (float) $m[1];
                }
            }
        }
        ksort($rates);
        return $rates;
    }

    /**
     * @return array{minimum: float, marginal: float, effective_date: string}|null
     */
    public static function parseBceaoRates(string $html): ?array {
        $text = html_entity_decode(strip_tags(preg_replace('~<(script|style)\b.*?</\1>~si', ' ', $html)), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace('/\s+/u', ' ', str_replace("\xC2\xA0", ' ', $text));
        if (!preg_match('/Taux minimum de soumission\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*%\s*Taux du guichet de pr[êe]t marginal\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*%\s*Effectifs? depuis le\s+(\d{1,2})(?:er)?\s+(\p{L}+)\s+(\d{4})/iu', $text, $m)) {
            return null;
        }
        $months = ['janvier' => 1, 'fevrier' => 2, 'mars' => 3, 'avril' => 4, 'mai' => 5, 'juin' => 6, 'juillet' => 7, 'aout' => 8, 'septembre' => 9, 'octobre' => 10, 'novembre' => 11, 'decembre' => 12];
        $month = $months[strtr(mb_strtolower($m[4], 'UTF-8'), ['é' => 'e', 'û' => 'u'])] ?? null;
        if ($month === null) {
            return null;
        }
        return [
            'minimum' => (float) str_replace(',', '.', $m[1]),
            'marginal' => (float) str_replace(',', '.', $m[2]),
            'effective_date' => sprintf('%04d-%02d-%02d', $m[5], $month, $m[3]),
        ];
    }

    /**
     * Lit la feuille « Monthly Prices » du classeur de la Banque mondiale.
     * @param string[] $wanted intitulés de colonne recherchés (comparaison sur le début, sans astérisques)
     * @return array<string, array<string, float>> intitulé => ['AAAA-MM-01' => prix]
     */
    public static function parsePinkSheet(string $path, array $wanted): array {
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new Exception('Classeur de la Banque mondiale illisible');
        }
        $workbook = $zip->getFromName('xl/workbook.xml');
        $rels = $zip->getFromName('xl/_rels/workbook.xml.rels');
        $sheetPath = null;
        if ($workbook && $rels && preg_match('~<sheet\b[^>]*name="Monthly Prices"[^>]*r:id="([^"]+)"~', $workbook, $m)
            && preg_match('~<Relationship\b[^>]*Id="' . preg_quote($m[1], '~') . '"[^>]*Target="([^"]+)"|<Relationship\b[^>]*Target="([^"]+)"[^>]*Id="' . preg_quote($m[1], '~') . '"~', $rels, $r)) {
            $sheetPath = 'xl/' . ltrim($r[1] !== '' ? $r[1] : $r[2], '/');
        }
        $sheet = $sheetPath ? $zip->getFromName($sheetPath) : false;
        $shared = $zip->getFromName('xl/sharedStrings.xml');
        $zip->close();
        if ($sheet === false || $shared === false) {
            throw new Exception('Feuille « Monthly Prices » absente du classeur');
        }
        return self::parsePinkSheetXml($sheet, $shared, $wanted);
    }

    public static function parsePinkSheetXml(string $sheet, string $sharedStrings, array $wanted): array {
        $strings = [];
        if (preg_match_all('~<si>(.*?)</si>~s', $sharedStrings, $items)) {
            foreach ($items[1] as $item) {
                $strings[] = html_entity_decode(strip_tags($item), ENT_QUOTES | ENT_XML1, 'UTF-8');
            }
        }
        $columns = [];
        $result = array_fill_keys($wanted, []);
        preg_match_all('~<row\b[^>]*>(.*?)</row>~s', $sheet, $rows);
        foreach ($rows[1] as $row) {
            $cells = [];
            preg_match_all('~<c r="([A-Z]+)\d+"([^>]*?)(?:/>|>(.*?)</c>)~s', $row, $matches, PREG_SET_ORDER);
            foreach ($matches as $cell) {
                if (!isset($cell[3]) || !preg_match('~<v>(.*?)</v>~s', $cell[3], $v)) {
                    continue;
                }
                $cells[$cell[1]] = strpos($cell[2], 't="s"') !== false ? ($strings[(int) $v[1]] ?? '') : $v[1];
            }
            if (!$columns) {
                // Ligne d'en-tête : celle qui contient les intitulés recherchés.
                foreach ($cells as $column => $label) {
                    $label = trim(str_replace('*', '', $label));
                    foreach ($wanted as $key) {
                        if ($label !== '' && stripos($label, $key) === 0 && !isset($columns[$key])) {
                            $columns[$key] = $column;
                        }
                    }
                }
                continue;
            }
            if (!isset($cells['A']) || !preg_match('/^(\d{4})M(\d{2})$/', trim($cells['A']), $m)) {
                continue;
            }
            foreach ($columns as $key => $column) {
                if (isset($cells[$column]) && is_numeric($cells[$column]) && (float) $cells[$column] > 0) {
                    $result[$key]["{$m[1]}-{$m[2]}-01"] = (float) $cells[$column];
                }
            }
        }
        return $result;
    }

    private function factor(string $code): array {
        $rows = $this->crud->executeCustomQuery('SELECT id FROM market_factors WHERE code = ?', [$code]);
        if (!$rows) {
            throw new Exception("Facteur $code absent : lancer scripts/migrate.php");
        }
        return $rows[0];
    }

    /** @param array<string, float> $values date => valeur */
    private function store(int $factorId, array $values, string $label): array {
        $pdo = $this->crud->getPdo();
        $statement = $pdo->prepare('INSERT INTO market_factor_values (factor_id, value_date, value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)');
        foreach ($values as $date => $value) {
            $statement->execute([$factorId, $date, round($value, 6)]);
        }
        $pdo->prepare('UPDATE market_factors SET last_synced_at = NOW() WHERE id = ?')->execute([$factorId]);
        return ['ok' => true, 'count' => count($values), 'message' => count($values) . " $label à jour"];
    }
}
