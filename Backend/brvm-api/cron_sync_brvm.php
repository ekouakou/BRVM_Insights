<?php
/**
 * Script CRON pour synchronisation automatique BRVM
 * Fichier: cron_sync_brvm.php
 * 
 * Configuration crontab recommandée (voir aussi docker/crontab pour le
 * déploiement conteneurisé, qui utilise le même intervalle):
 *
 * Pendant les heures de marché (8:30 - 16:00), toutes les 10 minutes du lundi au vendredi:
 * (astérisque)/10 8-16 (astérisque) (astérisque) 1-5 /usr/bin/php /path/to/cron_sync_brvm.php >> /path/to/logs/sync.log 2>&1
 *
 * Alternative, toutes les 5 minutes:
 * (astérisque)/5 8-16 (astérisque) (astérisque) 1-5 /usr/bin/php /path/to/cron_sync_brvm.php >> /path/to/logs/sync.log 2>&1
 *
 * Sur macOS, ce projet utilise launchd plutôt qu'un vrai crontab (voir
 * CRON_SETUP.md) — cron_sync_brvm.php gère lui-même le filtrage horaire
 * via isMarketOpen(), donc il peut être déclenché sans risque plus souvent
 * que nécessaire (le déclencheur n'a pas besoin de connaître les heures de marché).
 */

// Configuration
define('SCRIPT_START_TIME', microtime(true));
define('LOG_FILE', __DIR__ . '/logs/sync_cron.log');
define('LOCK_FILE', __DIR__ . '/locks/sync.lock');
define('MAX_EXECUTION_TIME', 300); // 5 minutes
// Facteurs externes et actualité : date du dernier relevé complet, et heure du dernier essai.
define('FACTORS_MARK_FILE', __DIR__ . '/logs/last_market_factors_sync');
define('FACTORS_ATTEMPT_FILE', __DIR__ . '/logs/last_market_factors_attempt');
// Actualité : les fils sont relus toutes les 3 heures, et le texte des articles relevé à chaque passage.
define('COMPANY_TAGS_MARK_FILE', __DIR__ . '/logs/last_company_tags_sync');
define('NEWS_FEEDS_MARK_FILE', __DIR__ . '/logs/last_news_feeds_sync');
define('NEWS_FEEDS_INTERVAL', 3 * 3600);
define('NEWS_CONTENTS_PER_RUN', 40);
// Pages société de Sika Finance lues à chaque passage : avec 4 sociétés toutes les 10 minutes, chaque société est revue environ toutes les 2 heures.
define('NEWS_COMPANIES_PER_RUN', 4);
define('NEWS_COMPANY_CURSOR_FILE', __DIR__ . '/logs/news_company_cursor');
// Bulletins officiels : la page de brvm.org est relue toutes les 2 heures.
define('BULLETIN_IMPORT_MARK_FILE', __DIR__ . '/logs/last_bulletin_import_attempt');
define('BULLETIN_IMPORT_RETRY_SECONDS', 3600);
define('BULLETINS_MARK_FILE', __DIR__ . '/logs/last_bulletins_discovery');
define('BULLETINS_INTERVAL', 2 * 3600);
define('BULLETINS_PER_RUN', 3);
// Rapports des sociétés : 2 sociétés par passage, à tour de rôle (48 sociétés toutes les 10 minutes : chacune est revue environ toutes les 4 heures).
define('REPORTS_COMPANIES_PER_RUN', 2);
define('REPORTS_PER_RUN', 2);
define('REPORTS_COMPANY_CURSOR_FILE', __DIR__ . '/logs/reports_company_cursor');

// Créer les répertoires si nécessaire
@mkdir(dirname(LOG_FILE), 0755, true);
@mkdir(dirname(LOCK_FILE), 0755, true);

// Classes nécessaires
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/class/DbConnect.php';
require_once __DIR__ . '/class/DynamiqueCrud.php';
require_once __DIR__ . '/class/BRVMScraperFixed.php';
require_once __DIR__ . '/class/BRVMSyncService.php';
require_once __DIR__ . '/class/TechnicalIndicatorsCalculator.php';
require_once __DIR__ . '/class/OneSignalNotifier.php';
require_once __DIR__ . '/class/MarketFactorsScraper.php';
require_once __DIR__ . '/class/MarketNewsScraper.php';
require_once __DIR__ . '/class/CompanyTagService.php';
require_once __DIR__ . '/class/AiClientInterface.php';
require_once __DIR__ . '/class/AiChatClientInterface.php';
require_once __DIR__ . '/class/GeminiClient.php';
require_once __DIR__ . '/class/ReportFieldBackfillService.php';
require_once __DIR__ . '/class/HttpFetcher.php';
require_once __DIR__ . '/class/BRVMBulletinsScraper.php';
require_once __DIR__ . '/class/BRVMReportsScraper.php';
require_once __DIR__ . '/class/PdfTextExtractor.php';
require_once __DIR__ . '/class/DocumentHarvestService.php';
require_once __DIR__ . '/class/SectorLeaderService.php';
require_once __DIR__ . '/class/SectorLeaderHistory.php';
require_once __DIR__ . '/class/InvestorProfileService.php';
require_once __DIR__ . '/class/BulletinHistoryImporter.php';
require_once __DIR__ . '/class/PriceAlertService.php';

class BRVMCronSync {
    private $crud;
    private $scraper;
    private $syncService;
    private $indicatorsCalculator;
    private $notifier;
    private $config;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
        $this->scraper = new BRVMScraperFixed();
        $this->syncService = new BRVMSyncService($this->crud, $this->scraper);
        $this->indicatorsCalculator = new TechnicalIndicatorsCalculator($this->crud);
        $this->notifier = new OneSignalNotifier($this->crud);
        $this->loadConfig();
    }

    /**
     * Charge la configuration système
     */
    private function loadConfig() {
        $configs = $this->crud->findAll('system_config');
        $this->config = [];
        
        foreach ($configs as $config) {
            $this->config[$config['config_key']] = $config['config_value'];
        }
    }

    /**
     * Vérifie si une synchronisation peut être lancée maintenant.
     *
     * Ce script est déclenché toutes les 15 minutes (voir CRON_SETUP.md) : les
     * cours sur brvm.org bougent en cours de séance, donc on ne se limite pas
     * à une synchro par jour. On autorise la fenêtre [ouverture du marché ;
     * clôture + 1h] — la marge d'1h après la clôture laisse le temps à BRVM de
     * publier les chiffres définitifs de la journée et sert aussi de
     * rattrapage si la machine n'était pas allumée pile aux heures de bourse.
     * En dehors de cette fenêtre, le déclenchement toutes les 15 min ne fait
     * rien (retour rapide, pas de requête vers brvm.org).
     *
     * On garde le blocage les jours non ouvrés (week-end) : sans ça, une
     * synchro lancée un samedi enregistrerait les derniers chiffres connus
     * (ceux de vendredi) sous la date du samedi, ce qui corromprait l'historique.
     */
    private function isMarketOpen() {
        $timezone = new DateTimeZone($this->config['timezone'] ?? 'Africa/Abidjan');
        $now = new DateTime('now', $timezone);

        $currentTime = $now->format('H:i');
        $currentDay = strtolower($now->format('l'));

        $tradingDays = explode(',', $this->config['trading_days'] ?? 'monday,tuesday,wednesday,thursday,friday');

        $marketOpen = $this->config['market_open_time'] ?? '08:30';
        $marketClose = $this->config['market_close_time'] ?? '16:00';
        $closeCutoff = (new DateTime($marketClose, $timezone))->modify('+60 minutes')->format('H:i');

        $isOpenTime = ($currentTime >= $marketOpen && $currentTime <= $closeCutoff);
        $isTradingDay = in_array($currentDay, $tradingDays);

        return $isOpenTime && $isTradingDay;
    }

    /**
     * Vérifie si une synchronisation est déjà en cours
     */
    private function isLocked() {
        if (file_exists(LOCK_FILE)) {
            $lockTime = filemtime(LOCK_FILE);
            // Si le lock a plus de 10 minutes, on considère qu'il est obsolète
            if (time() - $lockTime > 600) {
                $this->log("Lock obsolète détecté, suppression");
                unlink(LOCK_FILE);
                return false;
            }
            return true;
        }
        return false;
    }

    /**
     * Crée un fichier lock
     */
    private function createLock() {
        file_put_contents(LOCK_FILE, getmypid());
    }

    /**
     * Supprime le fichier lock
     */
    private function removeLock() {
        if (file_exists(LOCK_FILE)) {
            unlink(LOCK_FILE);
        }
    }

    /**
     * Logging
     */
    private function log($message, $level = 'INFO') {
        $timestamp = date('Y-m-d H:i:s');
        $logMessage = "[$timestamp][$level] $message" . PHP_EOL;
        
        // Log dans le fichier
        file_put_contents(LOG_FILE, $logMessage, FILE_APPEND);
        
        // Afficher aussi dans la console
        echo $logMessage;
    }

    /**
     * Enregistre un log de synchronisation à partir de statistiques de sync
     */
    private function logSyncResult($syncType, $stats, $errorMessage = null) {
        $status = $errorMessage ? 'failed' : (($stats['failed'] ?? 0) > 0 ? 'partial' : 'success');

        $logId = $this->crud->persist('sync_logs', [
            'sync_type' => $syncType,
            'sync_status' => $status,
            'records_processed' => $stats['processed'] ?? 0,
            'records_inserted' => $stats['inserted'] ?? 0,
            'records_updated' => $stats['updated'] ?? 0,
            'records_failed' => $stats['failed'] ?? 0,
            'error_message' => $errorMessage ?? (!empty($stats['errors']) ? json_encode($stats['errors']) : null),
            'started_at' => date('Y-m-d H:i:s'),
            'completed_at' => date('Y-m-d H:i:s')
        ]);

        return $logId;
    }

    /**
     * Envoie la notification push OneSignal de fin de synchronisation.
     * Best-effort : une erreur ici est loguée mais n'affecte jamais le
     * résultat global de la synchronisation.
     */
    private function notifySync($quoteStats, $indexStats) {
        try {
            $result = $this->notifier->notifySyncCompleted($quoteStats, $indexStats);
            if ($result['success']) {
                $this->log("Notification push envoyée");
            } else {
                $this->log("Notification push non envoyée: " . $result['error'], "WARNING");
            }
        } catch (Exception $e) {
            $this->log("Erreur notification push: " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Exécute la synchronisation
     */
    public function run() {
        $this->log("========== DÉBUT SYNCHRONISATION CRON ==========");

        try {
            // Vérifier si une synchro est déjà en cours
            if ($this->isLocked()) {
                $this->log("Une synchronisation est déjà en cours, abandon", "WARNING");
                return false;
            }

            // Créer le lock
            $this->createLock();
            $this->log("Lock créé");

            // Avant le test d'ouverture : ces sources publient aussi hors séance.
            $this->syncMarketFactorsOnceADay();
            $this->syncNews();
            $this->recomputeCompanyTagsOnceADay();
            $this->completeReportAnalyses();
            $this->importOfficialBulletin();
            $this->harvestBulletins();
            $this->harvestReports();

            // Vérifier si le marché est ouvert
            if (!$this->isMarketOpen()) {
                $this->log("Marché fermé, pas de synchronisation nécessaire", "INFO");
                return false;
            }

            $overallSuccess = true;

            // --- Cotations + entreprises ---
            try {
                $this->log("Synchronisation des cotations...");
                $quoteStats = $this->syncService->syncQuotes();
                $this->logSyncResult('quotes', $quoteStats);
                $this->log("Cotations: Traités={$quoteStats['processed']}, Insérés={$quoteStats['inserted']}, Mis à jour={$quoteStats['updated']}, Échoués={$quoteStats['failed']}");

                // Recalcule et persiste les indicateurs techniques pour les entreprises mises à jour
                $today = date('Y-m-d');
                foreach ($quoteStats['touched_company_ids'] as $companyId) {
                    $this->indicatorsCalculator->computeAndPersist($companyId, $today);
                }
                if (!empty($quoteStats['skipped_reason'])) {
                    $this->log("Cotations non enregistrées : " . $quoteStats['skipped_reason']);
                }
                $this->log("Indicateurs techniques recalculés pour " . count($quoteStats['touched_company_ids']) . " entreprise(s)");
                if ($quoteStats['touched_company_ids']) {
                    $this->rankSectors();
                    $this->matchInvestorProfiles();
                    $this->raisePriceAlerts();
                }
            } catch (Exception $e) {
                $overallSuccess = false;
                $this->logSyncResult('quotes', [], $e->getMessage());
                $this->log("ERREUR synchronisation cotations: " . $e->getMessage(), "ERROR");
            }

            // --- Indices ---
            try {
                $this->log("Synchronisation des indices...");
                $indexStats = $this->syncService->syncIndices();
                $this->logSyncResult('indices', $indexStats);
                $this->log("Indices: Traités={$indexStats['processed']}, Insérés={$indexStats['inserted']}, Mis à jour={$indexStats['updated']}, Échoués={$indexStats['failed']}");
            } catch (Exception $e) {
                $overallSuccess = false;
                $this->logSyncResult('indices', [], $e->getMessage());
                $this->log("ERREUR synchronisation indices: " . $e->getMessage(), "ERROR");
            }

            $executionTime = round(microtime(true) - SCRIPT_START_TIME, 2);
            $this->log("Temps d'exécution total: {$executionTime}s");

            // Notification push (best-effort : ne doit jamais faire échouer la synchro)
            if (empty($quoteStats['skipped_reason'])) {
                $this->notifySync($quoteStats ?? null, $indexStats ?? null);
            }

            // Nettoyer les anciennes données si configuré
            $this->cleanOldData();

            $this->log($overallSuccess
                ? "========== SYNCHRONISATION TERMINÉE AVEC SUCCÈS =========="
                : "========== SYNCHRONISATION TERMINÉE AVEC DES ERREURS ==========");

            return $overallSuccess;

        } catch (Exception $e) {
            $this->log("ERREUR: " . $e->getMessage(), "ERROR");
            $this->log("Trace: " . $e->getTraceAsString(), "ERROR");
            return false;

        } finally {
            // Toujours supprimer le lock
            $this->removeLock();
            $this->log("Lock supprimé");
        }
    }

    /**
     * Compare les sociétés de chaque secteur avec les cours qui viennent
     * d'arriver et note les changements de tête. Ne fait jamais échouer la
     * synchro des cours.
     */
    private function rankSectors() {
        try {
            $result = (new SectorLeaderService($this->crud))->recompute();
            $this->log("Classement par secteur : {$result['ranked']} société(s) classée(s)"
                . ($result['changes'] ? ' ; nouveau(x) leader(s) — ' . implode(', ', $result['changes']) : ''));
            $sessions = (new SectorLeaderHistory($this->crud))->update();
            $this->log("Historique des leaders : $sessions séance(s) calculée(s)");
        } catch (Throwable $e) {
            $this->log("Classement par secteur : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Sociétés proposées à chaque profil d'investisseur, à partir du classement
     * qui vient d'être calculé. Ne fait jamais échouer la synchro des cours.
     */
    private function matchInvestorProfiles() {
        try {
            $result = (new InvestorProfileService($this->crud))->recompute();
            $this->log("Profils d'investisseur : {$result['companies']} société(s) étudiée(s)"
                . ($result['changes'] ? ' ; ' . implode(', ', $result['changes']) : ''));
        } catch (Throwable $e) {
            $this->log("Profils d'investisseur : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Alertes de prix (baisses successives, forte variation, plus bas sur un
     * an, seuils saisis à la main...) sur les cours qui viennent d'arriver, puis
     * une seule notification pour les nouvelles. Ne fait jamais échouer la
     * synchro des cours.
     */
    private function raisePriceAlerts() {
        try {
            $service = new PriceAlertService($this->crud);
            $result = $service->run();
            if ($result['busy']) {
                return;
            }
            $this->log("Alertes de prix : {$result['new']} nouvelle(s), " . count($result['targets']['triggered']) . " seuil(s) atteint(s)");
            $push = $service->notify($this->notifier);
            if ($push['count']) {
                $this->log($push['success'] ? "Alertes de prix : {$push['count']} notifiée(s)" : "Alertes de prix non notifiées : {$push['error']}", $push['success'] ? 'INFO' : 'WARNING');
            }
        } catch (Throwable $e) {
            $this->log("Alertes de prix : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Chiffres du bulletin officiel (cours définitifs, PER, rendement,
     * dividendes, indices) : attendu chaque soir de bourse après 19 h, repris au
     * passage suivant s'il manque. Tant qu'il n'est pas publié, nouvel essai
     * toutes les heures au plus. Ne fait jamais échouer la synchro des cours.
     */
    private function importOfficialBulletin() {
        try {
            $now = new DateTime('now', new DateTimeZone($this->config['timezone'] ?? 'Africa/Abidjan'));
            $importer = new BulletinHistoryImporter($this->crud, function ($message) { $this->log("Bulletin officiel : $message"); });
            if (!$importer->isLate($now) || (file_exists(BULLETIN_IMPORT_MARK_FILE) && time() - filemtime(BULLETIN_IMPORT_MARK_FILE) < BULLETIN_IMPORT_RETRY_SECONDS)) {
                return;
            }
            touch(BULLETIN_IMPORT_MARK_FILE);
            set_time_limit(MAX_EXECUTION_TIME);
            $partial = $importer->needsSeveralRuns($now);
            if ($importer->catchUp($now) === 0) {
                return;
            }
            // Beaucoup de retard : le reste au passage suivant, sans attendre une heure ni classer sur des chiffres anciens.
            if ($partial) {
                unlink(BULLETIN_IMPORT_MARK_FILE);
                return;
            }
            $this->rankSectors();
            $this->matchInvestorProfiles();
            $this->raisePriceAlerts();
        } catch (Throwable $e) {
            $this->log("Bulletin officiel : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Bulletins officiels de la cote : toutes les 2 heures, repère sur
     * brvm.org ceux qui ne sont pas encore connus ; à chaque passage,
     * télécharge et lit ceux qui attendent (3 au plus, récents seulement).
     * Ne fait jamais échouer la synchro des cours.
     */
    private function harvestBulletins() {
        try {
            $harvest = new DocumentHarvestService($this->crud);
            if (!file_exists(BULLETINS_MARK_FILE) || time() - filemtime(BULLETINS_MARK_FILE) >= BULLETINS_INTERVAL) {
                // Marqué avant la lecture : un site en panne n'est pas resollicité à chaque passage.
                touch(BULLETINS_MARK_FILE);
                $found = $harvest->discoverBulletins();
                if (!$found['ok']) {
                    $this->log("Bulletins : page de brvm.org injoignable", "WARNING");
                } elseif ($found['added']) {
                    $this->log("Bulletins : " . count($found['added']) . " nouveau(x) repéré(s) (" . implode(', ', $found['added']) . ")");
                }
            }
            set_time_limit(MAX_EXECUTION_TIME);
            $done = $harvest->processPendingBulletins(BULLETINS_PER_RUN);
            if ($done['done'] || $done['failed']) {
                $this->log("Bulletins : " . count($done['done']) . " téléchargé(s) et lu(s)"
                    . ($done['done'] ? ' (' . implode(', ', $done['done']) . ')' : '')
                    . ($done['failed'] ? ' ; échec pour ' . implode(', ', $done['failed']) : '')
                    . " ; restent {$done['remaining']}", $done['failed'] ? 'WARNING' : 'INFO');
            }
        } catch (Throwable $e) {
            $this->log("Bulletins : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Rapports des sociétés cotées : à chaque passage, relit la page brvm.org
     * de quelques sociétés (à tour de rôle), enregistre les rapports pas
     * encore connus, puis télécharge et lit ceux qui attendent (2 au plus).
     * Ne fait jamais échouer la synchro des cours.
     */
    private function harvestReports() {
        try {
            $harvest = new DocumentHarvestService($this->crud);
            $cursor = file_exists(REPORTS_COMPANY_CURSOR_FILE) ? (int) file_get_contents(REPORTS_COMPANY_CURSOR_FILE) : 0;
            list($batch, $next) = DocumentHarvestService::nextBatch($harvest->companiesWithReportPage(), $cursor, REPORTS_COMPANIES_PER_RUN);
            file_put_contents(REPORTS_COMPANY_CURSOR_FILE, (string) $next);
            if ($batch) {
                set_time_limit(MAX_EXECUTION_TIME);
                $found = $harvest->discoverReports($batch);
                if ($found['added']) {
                    $this->log("Rapports : " . count($found['added']) . " nouveau(x) repéré(s) : " . implode(' | ', $found['added']));
                }
                if ($found['unreachable']) {
                    $this->log("Rapports : page injoignable pour " . implode(', ', $found['unreachable']), "WARNING");
                }
            }
            set_time_limit(MAX_EXECUTION_TIME);
            $done = $harvest->processPendingReports(REPORTS_PER_RUN);
            if ($done['done'] || $done['failed']) {
                $this->log("Rapports : " . count($done['done']) . " téléchargé(s) et lu(s)"
                    . ($done['done'] ? ' : ' . implode(' | ', $done['done']) : '')
                    . ($done['failed'] ? ' ; échec pour ' . implode(' | ', $done['failed']) : '')
                    . " ; restent {$done['remaining']}", $done['failed'] ? 'WARNING' : 'INFO');
            }
        } catch (Throwable $e) {
            $this->log("Rapports : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Ajoute par petits lots la trésorerie passive et la capacité
     * d'autofinancement aux analyses de rapports faites avant que ces champs
     * existent : trois rapports par passage, jusqu'à épuisement. Ne fait
     * jamais échouer la synchro des cours.
     */
    private function completeReportAnalyses() {
        try {
            $service = new ReportFieldBackfillService($this->crud);
            if (!$service->pending()) {
                return;
            }
            $stats = $service->run(3);
            $this->log("Analyses de rapports complétées : {$stats['done']} ; unité non reconnue : {$stats['unknown_unit']} ; sans texte : {$stats['no_text']} ; échecs : {$stats['failed']} ; restent {$stats['remaining']}");
        } catch (Throwable $e) {
            $this->log("Complément des analyses de rapports : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Relève une fois par jour le dollar, les matières premières, les taux de
     * la BCEAO et l'actualité des sociétés (environ 1 min 30). Ne fait jamais
     * échouer la synchro des cours. Après un relevé incomplet, nouvel essai
     * deux heures plus tard au plus tôt, pour ne pas solliciter une source en
     * panne à chaque passage du cron.
     */
    private function recomputeCompanyTagsOnceADay() {
        $today = date('Y-m-d');
        if (@file_get_contents(COMPANY_TAGS_MARK_FILE) === $today) {
            return;
        }
        try {
            $summary = (new CompanyTagService($this->crud))->recompute();
            file_put_contents(COMPANY_TAGS_MARK_FILE, $today);
            $this->log("Étiquettes d'entreprise : {$summary['added']} posée(s), {$summary['removed']} retirée(s), {$summary['updated']} mise(s) à jour"
                . ($summary['skipped'] ? ' ; règles sans données : ' . implode(', ', $summary['skipped']) : ''));
        } catch (Throwable $e) {
            $this->log("Étiquettes d'entreprise : " . $e->getMessage(), "WARNING");
        }
    }

    private function syncMarketFactorsOnceADay() {
        $today = date('Y-m-d');
        if (@file_get_contents(FACTORS_MARK_FILE) === $today) {
            return;
        }
        if (file_exists(FACTORS_ATTEMPT_FILE) && time() - filemtime(FACTORS_ATTEMPT_FILE) < 7200) {
            return;
        }
        touch(FACTORS_ATTEMPT_FILE);
        // Le relevé dure plus longtemps qu'un passage du cron : sans cela, le lock serait jugé obsolète.
        set_time_limit(MAX_EXECUTION_TIME);

        $this->log("Relevé des facteurs de marché et de l'actualité...");
        try {
            $news = new MarketNewsScraper($this->crud);
            $results = (new MarketFactorsScraper($this->crud))->syncAll() + $news->syncFeeds();
            $results['pages_societes'] = $news->syncCompanyPages();
        } catch (Throwable $e) {
            $this->log("Facteurs de marché : " . $e->getMessage(), "WARNING");
            return;
        }

        $complete = true;
        foreach ($results as $source => $result) {
            $complete = $complete && $result['ok'];
            $this->log("Facteurs de marché, $source : " . $result['message'], $result['ok'] ? 'INFO' : 'WARNING');
        }
        if ($complete) {
            file_put_contents(FACTORS_MARK_FILE, $today);
        }
    }

    /**
     * Actualité financière, à chaque passage du cron :
     *  - les fils d'articles sont relus toutes les 3 heures (deux requêtes),
     *    pour ne pas manquer un article entre deux relevés quotidiens ;
     *  - le texte des articles pas encore enregistrés est relevé par petits
     *    paquets (une requête par seconde), les plus récents d'abord : un
     *    article peut être retiré du site, on en garde donc une copie.
     * Un échec ici n'empêche jamais la synchronisation des cotations.
     */
    private function syncNews() {
        try {
            $news = new MarketNewsScraper($this->crud);
            if (!file_exists(NEWS_FEEDS_MARK_FILE) || time() - filemtime(NEWS_FEEDS_MARK_FILE) >= NEWS_FEEDS_INTERVAL) {
                // Marqué avant le relevé : un site en panne n'est pas resollicité à chaque passage.
                touch(NEWS_FEEDS_MARK_FILE);
                foreach ($news->syncFeeds() as $source => $result) {
                    $this->log("Actualité, $source : " . $result['message'], $result['ok'] ? 'INFO' : 'WARNING');
                }
            }
            // Pages de chaque société (actualités et communiqués) : quelques sociétés par passage, à tour de rôle.
            $symbols = $news->companySymbols();
            if ($symbols) {
                $cursor = file_exists(NEWS_COMPANY_CURSOR_FILE) ? (int) file_get_contents(NEWS_COMPANY_CURSOR_FILE) : 0;
                $cursor = $cursor >= count($symbols) ? 0 : $cursor;
                $batch = array_slice($symbols, $cursor, NEWS_COMPANIES_PER_RUN);
                file_put_contents(NEWS_COMPANY_CURSOR_FILE, (string) ($cursor + count($batch)));
                set_time_limit(MAX_EXECUTION_TIME);
                $pages = $news->syncCompanyPages($batch);
                if ($pages['count'] > 0 || !$pages['ok']) {
                    $this->log('Actualité, pages des sociétés (' . implode(', ', $batch) . ') : ' . $pages['message'], $pages['ok'] ? 'INFO' : 'WARNING');
                }
            }
            set_time_limit(MAX_EXECUTION_TIME);
            $contents = $news->syncArticleContents(NEWS_CONTENTS_PER_RUN);
            if ($contents['count'] > 0 || !$contents['ok']) {
                $this->log("Actualité, texte des articles : " . $contents['message'], $contents['ok'] ? 'INFO' : 'WARNING');
            }
        } catch (Throwable $e) {
            $this->log("Actualité : " . $e->getMessage(), "WARNING");
        }
    }

    /**
     * Nettoie les anciennes données
     */
    private function cleanOldData() {
        $retentionDays = (int)($this->config['data_retention_days'] ?? 3650);
        
        if ($retentionDays <= 0) {
            return; // Pas de nettoyage
        }

        $cutoffDate = date('Y-m-d', strtotime("-{$retentionDays} days"));
        
        $this->log("Nettoyage des données antérieures à $cutoffDate");

        // Supprimer les anciennes cotations
        $sql = "DELETE FROM stock_quotes WHERE trading_date < ?";
        $result = $this->crud->executeCustomQuery($sql, [$cutoffDate]);
        
        $this->log("Anciennes cotations supprimées");

        // Nettoyer les logs de synchro de plus de 90 jours
        $logCutoff = date('Y-m-d', strtotime('-90 days'));
        $sql = "DELETE FROM sync_logs WHERE started_at < ?";
        $this->crud->executeCustomQuery($sql, [$logCutoff]);
        
        $this->log("Anciens logs supprimés");
    }
}

// Exécution du script
$sync = new BRVMCronSync();
$success = $sync->run();

exit($success ? 0 : 1);