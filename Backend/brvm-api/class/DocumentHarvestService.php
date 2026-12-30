<?php
/**
 * Récupération automatique des bulletins officiels et des rapports des
 * sociétés publiés sur brvm.org, appelée par cron_sync_brvm.php.
 *
 * Fait à la place de l'utilisateur ce que font les boutons « Rechercher les
 * nouveaux » puis « Traiter » des écrans Bulletins et Rapports :
 *  1. repère les documents pas encore connus et les enregistre ;
 *  2. télécharge le PDF et en extrait le texte.
 *
 * Deux garde-fous :
 *  - seuls les documents récents sont téléchargés (RECENT_DAYS) : la base
 *    contient des centaines de bulletins anciens jamais téléchargés, que le
 *    cron ne doit pas se mettre à aspirer ;
 *  - un document dont le traitement a échoué n'est pas retenté à chaque
 *    passage (son erreur reste visible dans l'écran, bouton « Traiter »).
 *
 * Compatible PHP 7.4.
 */
class DocumentHarvestService {
    const RECENT_DAYS = 30;

    private $crud;
    private $storageDir;
    private $bulletinsScraper;
    private $reportsScraper;
    private $extractor;

    public function __construct($crud, $storageDir = null) {
        $this->crud = $crud;
        $this->storageDir = $storageDir ?: __DIR__ . '/../storage';
    }

    // ------------------------------------------------------------------
    // Bulletins officiels de la cote
    // ------------------------------------------------------------------

    /**
     * Enregistre les bulletins de la page brvm.org pas encore connus.
     *
     * @return array{ok: bool, on_site: int, added: array<int,string>}
     */
    public function discoverBulletins() {
        $list = $this->bulletinsScraper()->scrapeBulletinsList();
        if ($list === false) {
            return ['ok' => false, 'on_site' => 0, 'added' => []];
        }

        $added = [];
        foreach ($list as $bulletin) {
            if (!empty($this->crud->find('market_bulletins', ['file_url' => $bulletin['file_url']]))) {
                continue;
            }
            $publishDate = BRVMBulletinsScraper::inferPublishDate($bulletin['file_url']);
            if (!$publishDate) {
                continue; // date non lisible dans le nom du fichier : on ne devine pas
            }
            $this->crud->persist('market_bulletins', [
                'publish_date' => $publishDate,
                'title' => $bulletin['title'],
                'file_url' => $bulletin['file_url'],
            ]);
            $added[] = $publishDate;
        }

        return ['ok' => true, 'on_site' => count($list), 'added' => $added];
    }

    /**
     * Télécharge et lit les bulletins récents qui ne l'ont pas encore été,
     * les plus récents d'abord.
     *
     * @return array{done: array<int,string>, failed: array<int,string>, remaining: int}
     */
    public function processPendingBulletins($limit = 3) {
        $rows = $this->crud->executeCustomQuery(
            "SELECT id, publish_date, file_url, local_path FROM market_bulletins
             WHERE text_extracted = 0 AND extraction_error IS NULL AND publish_date >= ?
             ORDER BY publish_date DESC",
            [self::recentCutoff()]
        ) ?: [];

        $done = [];
        $failed = [];
        foreach (array_slice($rows, 0, $limit) as $row) {
            $ok = $this->processDocument(
                'market_bulletins', 'market_bulletin_contents', 'bulletin_id',
                $row, $this->storageDir . '/bulletins', $this->bulletinsScraper()
            );
            if ($ok) {
                $done[] = $row['publish_date'];
            } else {
                $failed[] = $row['publish_date'];
            }
        }

        return ['done' => $done, 'failed' => $failed, 'remaining' => max(0, count($rows) - $limit)];
    }

    // ------------------------------------------------------------------
    // Rapports des sociétés cotées
    // ------------------------------------------------------------------

    /**
     * Symboles des sociétés rattachées à une page de rapports brvm.org.
     *
     * @return array<int,array{id:int,symbol:string,brvm_report_slug:string}>
     */
    public function companiesWithReportPage() {
        return $this->crud->executeCustomQuery(
            "SELECT id, symbol, brvm_report_slug FROM companies
             WHERE brvm_report_slug IS NOT NULL AND brvm_report_slug <> ''
             ORDER BY symbol"
        ) ?: [];
    }

    /**
     * Enregistre les rapports pas encore connus des sociétés données. Seule la
     * première page de chaque société est lue : c'est là que brvm.org place
     * ses publications les plus récentes ; l'historique complet reste le rôle
     * de scripts/backfill_reports.php.
     *
     * @param array<int,array{id:int,symbol:string,brvm_report_slug:string}> $companies
     * @return array{ok: bool, added: array<int,string>, unreachable: array<int,string>}
     */
    public function discoverReports(array $companies) {
        $added = [];
        $unreachable = [];
        foreach ($companies as $company) {
            $reports = $this->reportsScraper()->scrapeCompanyReports($company['brvm_report_slug'], 1);
            if ($reports === false) {
                $unreachable[] = $company['symbol'];
                continue;
            }
            foreach ($reports as $report) {
                if (!empty($this->crud->find('company_reports', ['file_url' => $report['file_url']]))) {
                    continue;
                }
                $this->crud->persist('company_reports', [
                    'company_id' => $company['id'],
                    'report_type' => self::inferReportType($report['title']),
                    'title' => $report['title'],
                    'publish_date' => self::inferReportDate($report['file_url']),
                    'file_url' => $report['file_url'],
                ]);
                $added[] = $company['symbol'] . ' — ' . $report['title'];
            }
        }

        return ['ok' => !$unreachable, 'added' => $added, 'unreachable' => $unreachable];
    }

    /**
     * Télécharge et lit les rapports enregistrés récemment qui ne l'ont pas
     * encore été. « Récemment » se juge sur la date d'enregistrement : la date
     * de publication n'est pas toujours lisible dans le nom du fichier.
     *
     * @return array{done: array<int,string>, failed: array<int,string>, remaining: int}
     */
    public function processPendingReports($limit = 2) {
        $rows = $this->crud->executeCustomQuery(
            "SELECT r.id, r.title, r.file_url, r.local_path, c.symbol
             FROM company_reports r JOIN companies c ON c.id = r.company_id
             WHERE r.text_extracted = 0 AND r.extraction_error IS NULL AND r.created_at >= ?
             ORDER BY r.created_at DESC, r.id DESC",
            [self::recentCutoff() . ' 00:00:00']
        ) ?: [];

        $done = [];
        $failed = [];
        foreach (array_slice($rows, 0, $limit) as $row) {
            $label = $row['symbol'] . ' — ' . $row['title'];
            $ok = $this->processDocument(
                'company_reports', 'company_report_contents', 'report_id',
                $row, $this->storageDir . '/reports/' . $row['symbol'], $this->reportsScraper()
            );
            if ($ok) {
                $done[] = $label;
            } else {
                $failed[] = $label;
            }
        }

        return ['done' => $done, 'failed' => $failed, 'remaining' => max(0, count($rows) - $limit)];
    }

    // ------------------------------------------------------------------
    // Règles pures (testées dans tests/run.php)
    // ------------------------------------------------------------------

    /**
     * Tranche de sociétés à lire à ce passage, et position de départ du
     * passage suivant : les sociétés sont parcourues à tour de rôle.
     *
     * @return array{0: array, 1: int} [tranche, curseur suivant]
     */
    public static function nextBatch(array $items, $cursor, $size) {
        $count = count($items);
        if ($count === 0 || $size <= 0) {
            return [[], 0];
        }
        $cursor = ($cursor < 0 || $cursor >= $count) ? 0 : (int) $cursor;
        $batch = array_slice($items, $cursor, $size);
        $next = $cursor + count($batch);

        return [$batch, $next >= $count ? 0 : $next];
    }

    public static function inferReportType($title) {
        $t = function_exists('mb_strtoupper') ? mb_strtoupper($title, 'UTF-8') : strtoupper($title);
        $has = function ($needle) use ($t) {
            return strpos($t, $needle) !== false;
        };
        if ($has('RAPPORT ANNUEL')) return 'annuel';
        if ($has('ETATS FINANCIERS') || $has('ÉTATS FINANCIERS')) return 'etats_financiers';
        if ($has('SEMESTRE') || $has('SEMESTRIEL')) return 'semestriel';
        if ($has('TRIMESTRE') || $has('TRIMESTRIEL')) return 'trimestriel';
        if ($has('COMMISSAIRE') || $has('CAC') || $has('ATTESTATION')) return 'attestation_cac';
        return 'autre';
    }

    /** Date de publication lue dans le préfixe AAAAMMJJ_ du nom de fichier, sinon null. */
    public static function inferReportDate($fileUrl) {
        $filename = basename((string) parse_url($fileUrl, PHP_URL_PATH));
        if (preg_match('/^(\d{4})(\d{2})(\d{2})_/', $filename, $m) && checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            return "{$m[1]}-{$m[2]}-{$m[3]}";
        }
        return null;
    }

    public static function recentCutoff($today = null) {
        return date('Y-m-d', strtotime(($today ?: date('Y-m-d')) . ' -' . self::RECENT_DAYS . ' days'));
    }

    // ------------------------------------------------------------------

    /**
     * Télécharge le PDF si besoin, en extrait le texte et enregistre le tout.
     * En cas d'échec, l'erreur est notée sur le document (il ne sera pas
     * retenté automatiquement).
     */
    private function processDocument($table, $contentTable, $foreignKey, array $row, $directory, $scraper) {
        $id = (int) $row['id'];
        $localPath = $row['local_path'];

        if (empty($localPath) || !is_file($localPath)) {
            if (!is_dir($directory)) {
                @mkdir($directory, 0755, true);
            }
            $localPath = $directory . '/' . basename((string) parse_url($row['file_url'], PHP_URL_PATH));
            if (!$scraper->downloadFile($row['file_url'], $localPath) || !is_file($localPath)) {
                $this->crud->merge($table, ['extraction_error' => 'Échec du téléchargement'], ['id' => $id]);
                return false;
            }
            $this->crud->merge($table, [
                'local_path' => $localPath,
                'file_size' => filesize($localPath),
                'file_hash' => hash_file('sha256', $localPath),
                'downloaded_at' => date('Y-m-d H:i:s'),
            ], ['id' => $id]);
        }

        $extraction = $this->extractor()->extract($localPath);
        if (empty($extraction['success'])) {
            $this->crud->merge($table, ['extraction_error' => $extraction['error']], ['id' => $id]);
            return false;
        }

        $content = [
            $foreignKey => $id,
            'extracted_text' => $extraction['text'],
            'char_count' => strlen($extraction['text']),
        ];
        if (!empty($this->crud->find($contentTable, [$foreignKey => $id]))) {
            $this->crud->merge($contentTable, $content, [$foreignKey => $id]);
        } else {
            $this->crud->persist($contentTable, $content);
        }
        $this->crud->merge($table, [
            'text_extracted' => 1,
            'extraction_method' => $extraction['method'],
            'extraction_error' => null,
        ], ['id' => $id]);

        return true;
    }

    private function bulletinsScraper() {
        return $this->bulletinsScraper ?: ($this->bulletinsScraper = new BRVMBulletinsScraper());
    }

    private function reportsScraper() {
        return $this->reportsScraper ?: ($this->reportsScraper = new BRVMReportsScraper());
    }

    private function extractor() {
        return $this->extractor ?: ($this->extractor = new PdfTextExtractor());
    }
}
