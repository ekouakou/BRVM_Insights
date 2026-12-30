<?php
require_once __DIR__ . '/BulletinQuotesParser.php';
require_once __DIR__ . '/BulletinOrderBookService.php';
require_once __DIR__ . '/StockSplitService.php';
require_once __DIR__ . '/TechnicalIndicatorsCalculator.php';
require_once __DIR__ . '/PdfLayoutText.php';

/**
 * Importe les Bulletins Officiels de la Cote : cours définitifs, volumes, PER,
 * dividendes nets, indices, carnet de fin de séance, divisions et jours fériés.
 * Sans IA. Utilisé par scripts/import_bulletin_history.php (rattrapage à la
 * main) et par cron_sync_brvm.php (chaque soir, tout seul).
 *
 * Le PDF est lu par `pdftotext` s'il est installé, sinon par PdfLayoutText, en
 * PHP pur : rien à installer sur un hébergement partagé.
 *
 * Relançable : le texte des bulletins est conservé dans storage/bulletin_text/
 * et les lignes sont mises à jour, jamais dupliquées. Les cours du bulletin
 * remplacent ceux du site, relevés en cours de séance.
 *
 * Compatible PHP 7.4.
 */
class BulletinHistoryImporter {
    const CONCURRENCY = 4;
    /** Heure à partir de laquelle le bulletin du jour est attendu. */
    const PUBLISHED_FROM_HOUR = 19;
    /** Jours rattrapés au plus en un passage automatique : au-delà, le passage suivant continue. */
    const MAX_DAYS_PER_RUN = 21;

    private $crud;
    private $textDir;
    private $logger;
    private $pdftotext;

    /** @param callable|null $logger reçoit chaque message ; à l'écran par défaut */
    public function __construct($crud, ?callable $logger = null, ?string $textDir = null, bool $allowPdftotext = true) {
        $this->crud = $crud;
        $this->logger = $logger ?? function ($message) { echo $message . "\n"; };
        $this->textDir = $textDir ?? __DIR__ . '/../storage/bulletin_text';
        $this->pdftotext = $allowPdftotext ? self::findPdftotext() : null;
    }

    // ------------------------------------------------------------------
    // Règles pures (testées dans tests/run.php)
    // ------------------------------------------------------------------

    /** Dernier jour de semaine dont le bulletin devrait être publié. */
    public static function expectedDate(DateTimeInterface $now): string {
        $day = strtotime($now->format('Y-m-d') . ' 12:00' . ((int) $now->format('G') >= self::PUBLISHED_FROM_HOUR ? '' : ' -1 day'));
        while (date('N', $day) > 5) {
            $day = strtotime('-1 day', $day);
        }
        return date('Y-m-d', $day);
    }

    /** @return string[] jours de semaine, bornes comprises */
    public static function weekdays(string $from, string $to): array {
        $dates = [];
        for ($t = strtotime("$from 12:00"); $t <= strtotime("$to 12:00"); $t = strtotime('+1 day', $t)) {
            if (date('N', $t) < 6) {
                $dates[] = date('Y-m-d', $t);
            }
        }
        return $dates;
    }

    // ------------------------------------------------------------------
    // Passage automatique
    // ------------------------------------------------------------------

    /** Vrai si le dernier bulletin attendu n'est pas encore dans la base (et que ce jour n'est pas férié). */
    public function isLate(DateTimeInterface $now): bool {
        $expected = self::expectedDate($now);
        return !$this->crud->executeCustomQuery(
            'SELECT 1 FROM stock_daily_metrics WHERE trading_date >= ? UNION SELECT 1 FROM market_holidays WHERE holiday_date = ? LIMIT 1',
            [$expected, $expected]
        );
    }

    /** Vrai si un seul passage ne suffira pas à rattraper le retard. */
    public function needsSeveralRuns(DateTimeInterface $now): bool {
        return self::windowEnd($this->resumeDate()) < self::expectedDate($now);
    }

    private static function windowEnd(string $from): string {
        return date('Y-m-d', strtotime("$from +" . self::MAX_DAYS_PER_RUN . ' days'));
    }

    /**
     * Télécharge et importe les bulletins manquants.
     * @return int séances importées ; 0 si le bulletin n'est pas encore publié
     */
    public function catchUp(DateTimeInterface $now): int {
        $from = $this->resumeDate();
        $dates = self::weekdays($from, min(self::expectedDate($now), self::windowEnd($from)));
        $this->download($dates);
        $known = array_column($this->crud->executeCustomQuery('SELECT DISTINCT trading_date FROM stock_daily_metrics WHERE trading_date >= ?', [$from]) ?: [], 'trading_date');
        $new = array_filter($dates, function ($d) use ($known) { return is_file($this->textFile($d)) && !in_array($d, $known, true); });
        return $new ? $this->import($dates) : 0;
    }

    /** Une semaine avant le dernier bulletin importé, pour retrouver un bulletin publié en retard ; 14 jours au départ. */
    public function resumeDate(): string {
        $last = $this->crud->executeCustomQuery("SELECT MAX(trading_date) AS d FROM stock_quotes WHERE source = 'bulletin'")[0]['d'] ?? null;
        return date('Y-m-d', strtotime($last ? "$last -7 days" : '-14 days'));
    }

    // ------------------------------------------------------------------
    // Téléchargement et lecture
    // ------------------------------------------------------------------

    private static function findPdftotext(): ?string {
        if (!function_exists('exec')) {
            return null; // désactivé par beaucoup d'hébergeurs
        }
        foreach (['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext', '/usr/bin/pdftotext'] as $path) {
            if (@is_executable($path)) {
                return $path;
            }
        }
        return null;
    }

    private function textFile(string $date): string {
        return $this->textDir . "/$date.txt";
    }

    private function log(string $message): void {
        ($this->logger)($message);
    }

    private function readPdf(string $pdf, string $date): bool {
        if ($this->pdftotext !== null) {
            exec(escapeshellarg($this->pdftotext) . ' -layout ' . escapeshellarg($pdf) . ' ' . escapeshellarg($this->textFile($date)), $output, $code);
            if ($code === 0) {
                return true;
            }
        }
        try {
            return file_put_contents($this->textFile($date), PdfLayoutText::fromFile($pdf)) !== false;
        } catch (Throwable $e) {
            $this->log("$date : bulletin illisible (" . $e->getMessage() . ')');
            return false;
        }
    }

    /**
     * Télécharge les bulletins absents du cache ; le nom du fichier varie selon les jours, d'où les suffixes successifs.
     * @return int nombre de bulletins téléchargés
     */
    public function download(array $dates): int {
        if (!is_dir($this->textDir)) {
            mkdir($this->textDir, 0755, true);
        }
        $missing = array_values(array_filter($dates, function ($d) { return !is_file($this->textFile($d)); }));
        $fetched = 0;
        $attempts = [];
        $failed = [];
        foreach (['_2', '', '_1', '_3'] as $suffix) {
            $queue = $missing;
            $missing = [];
            $multi = curl_multi_init();
            $running = [];
            while ($queue || $running) {
                while ($queue && count($running) < self::CONCURRENCY) {
                    $date = array_shift($queue);
                    $pdf = tempnam(sys_get_temp_dir(), 'boc');
                    $file = fopen($pdf, 'w');
                    $curl = curl_init('https://www.brvm.org/sites/default/files/boc_' . str_replace('-', '', $date) . "$suffix.pdf");
                    curl_setopt_array($curl, [CURLOPT_FILE => $file, CURLOPT_FAILONERROR => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 60, CURLOPT_USERAGENT => 'Mozilla/5.0', CURLOPT_PRIVATE => $date]);
                    curl_multi_add_handle($multi, $curl);
                    $running[$date] = [$date, $pdf, $file];
                }
                curl_multi_exec($multi, $active);
                curl_multi_select($multi, 0.5);
                while ($done = curl_multi_info_read($multi)) {
                    $curl = $done['handle'];
                    list($date, $pdf, $file) = $running[curl_getinfo($curl, CURLINFO_PRIVATE)];
                    unset($running[$date]);
                    fclose($file);
                    if ($done['result'] === CURLE_OK) {
                        $this->readPdf($pdf, $date) ? $fetched++ : $missing[] = $date;
                    } elseif (curl_getinfo($curl, CURLINFO_HTTP_CODE) === 404) {
                        $missing[] = $date;
                    } else {
                        // Coupure ou erreur passagère du site : ce n'est pas une absence de bulletin.
                        $attempts[$date] = ($attempts[$date] ?? 0) + 1;
                        if ($attempts[$date] < 3) {
                            $queue[] = $date;
                        } else {
                            $failed[] = $date;
                        }
                    }
                    unlink($pdf);
                    curl_multi_remove_handle($multi, $curl);
                    curl_close($curl);
                }
            }
            curl_multi_close($multi);
            if (!$missing) {
                break;
            }
        }
        sort($missing);
        $this->log("Bulletins téléchargés : $fetched ; introuvables : " . count($missing));
        if ($failed) {
            $this->log('Échecs de téléchargement, à relancer : ' . implode(', ', $failed));
        }
        return $fetched;
    }

    // ------------------------------------------------------------------
    // Enregistrement
    // ------------------------------------------------------------------

    /**
     * Lit les bulletins en cache et enregistre leurs chiffres.
     * @return int nombre de séances importées
     */
    public function import(array $dates): int {
        $crud = $this->crud;
        $pdo = $crud->getPdo();
        $splits = new StockSplitService($pdo);
        $companies = $pdo->query('SELECT symbol, id FROM companies')->fetchAll(PDO::FETCH_KEY_PAIR);
        $indexIds = $pdo->query('SELECT code, id FROM market_indices')->fetchAll(PDO::FETCH_KEY_PAIR);

        // 1. Lecture et contrôle : rien n'est écrit avant que tout soit lu.
        $sessions = [];
        foreach ($dates as $date) {
            if (!is_file($this->textFile($date))) {
                continue;
            }
            $parsed = BulletinQuotesParser::parse(file_get_contents($this->textFile($date)), array_keys($companies));
            if ($parsed['date'] !== null && $parsed['date'] !== $date) {
                $this->log("$date ignoré : le bulletin est daté du {$parsed['date']}");
                continue;
            }
            if (count($parsed['quotes']) < 40) {
                $this->log("$date ignoré : " . count($parsed['quotes']) . " titres lus seulement");
                continue;
            }
            if ($parsed['unparsed']) {
                $this->log("$date : lignes illisibles " . implode(', ', $parsed['unparsed']));
            }
            $sessions[$date] = $parsed;
        }

        // 2. Divisions, et jours sans bulletin : férié si tous les cours précédents du bulletin suivant égalent les dernières clôtures.
        $lastClose = [];
        $previousDate = null;
        foreach ($sessions as $date => $session) {
            $same = $compared = 0;
            foreach ($session['quotes'] as $symbol => $quote) {
                if (isset($lastClose[$symbol])) {
                    $compared++;
                    $same += abs($lastClose[$symbol] - $quote['previous']) < 0.01 ? 1 : 0;
                    $ratio = StockSplitService::detectRatio($lastClose[$symbol], $quote['previous']);
                    if ($ratio !== null && $splits->apply((int) $companies[$symbol], $date, $ratio, "BOC du $date : {$lastClose[$symbol]} -> {$quote['previous']}")) {
                        $this->log("Division $symbol le $date, ratio $ratio");
                    }
                }
                $lastClose[$symbol] = $quote['close'];
            }
            if ($previousDate !== null) {
                foreach ($dates as $gap) {
                    if ($gap > $previousDate && $gap < $date && !isset($sessions[$gap])) {
                        if ($same >= $compared * 0.9) {
                            $this->markHoliday($pdo, $gap);
                        } else {
                            $this->log("$gap : bulletin manquant mais séance probable ($same/$compared cours inchangés), séance laissée telle quelle");
                        }
                    }
                }
            }
            $previousDate = $date;
        }

        // 3. Écriture. Le bulletin ne donne ni plus haut ni plus bas : ceux relevés en séance sont gardés s'ils sont plausibles.
        $quoteSql = $pdo->prepare("INSERT INTO stock_quotes
                (company_id, trading_date, open_price, close_price, high_price, low_price, previous_close, volume, variation_percent, variation_value, turnover, split_factor, source)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bulletin')
            ON DUPLICATE KEY UPDATE
                high_price = IF(high_price BETWEEN VALUES(previous_close) * 0.92 AND VALUES(previous_close) * 1.08, GREATEST(high_price, VALUES(high_price)), VALUES(high_price)),
                low_price = IF(low_price BETWEEN VALUES(previous_close) * 0.92 AND VALUES(previous_close) * 1.08, LEAST(low_price, VALUES(low_price)), VALUES(low_price)),
                open_price = VALUES(open_price), close_price = VALUES(close_price), previous_close = VALUES(previous_close), volume = VALUES(volume),
                variation_percent = VALUES(variation_percent), variation_value = VALUES(variation_value), turnover = VALUES(turnover),
                split_factor = VALUES(split_factor), source = VALUES(source)");
        $metricSql = $pdo->prepare('INSERT INTO stock_daily_metrics (company_id, trading_date, reference_price, per, yield_net_percent) VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE reference_price = VALUES(reference_price), per = VALUES(per), yield_net_percent = VALUES(yield_net_percent)');
        $dividendSql = $pdo->prepare('INSERT INTO company_dividends (company_id, payment_date, net_amount) VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE net_amount = VALUES(net_amount)');
        $indexSql = $pdo->prepare('INSERT INTO index_values (index_id, trading_date, close_value, variation_percent) VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE close_value = VALUES(close_value), variation_percent = COALESCE(VALUES(variation_percent), variation_percent)');

        $factors = [];
        $orderBooks = new BulletinOrderBookService($crud);
        $bookCount = 0;
        foreach ($sessions as $date => $session) {
            $pdo->beginTransaction();
            foreach ($session['quotes'] as $symbol => $q) {
                $id = (int) $companies[$symbol];
                $factor = $splits->factorAt($id, $date);
                $open = $q['open'] / $factor;
                $close = $q['close'] / $factor;
                $previous = $q['previous'] / $factor;
                $volume = (int) round($q['volume'] * $factor);
                // La colonne « valeur » est tronquée dans certains PDF : repli sur volume * cours.
                $turnover = $volume > 0 && abs($q['turnover'] / ($volume * $close) - 1) < 0.15 ? $q['turnover'] : $volume * $close;
                $quoteSql->execute([$id, $date, $open, $close, max($open, $close), min($open, $close), $previous, $volume, $q['variation_percent'], $close - $previous, $turnover, $factor]);

                // Le bulletin affiche le dernier dividende dans l'unité du jour.
                $reference = $close;
                $dividend = $q['dividend_net'] !== null ? $q['dividend_net'] / $factor : null;
                // Le bulletin garde un dividende versé il y a vingt ans : au-delà de 15 mois, il ne dit plus rien du rendement actuel.
                $current = $dividend !== null && $q['dividend_date'] !== null && $q['dividend_date'] >= date('Y-m-d', strtotime("$date -15 months"));
                $metricSql->execute([$id, $date, $reference, $q['per'], $current && $reference > 0 ? $dividend / $reference * 100 : null]);
                if ($dividend !== null && $q['dividend_date'] !== null) {
                    $dividendSql->execute([$id, $q['dividend_date'], $dividend]);
                }
            }
            foreach ($session['indices'] as $name => $index) {
                $code = substr(preg_replace(['/\s*-\s*/', '/\s+/'], '-', str_replace(['–', '—'], '-', $name)), 0, 40);
                if (isset($indexIds[$code]) && $index['value']) {
                    $indexSql->execute([$indexIds[$code], $date, $index['value'], $index['variation_percent']]);
                }
            }
            $pdo->commit();
            // Carnet de fin de séance : un bulletin dont la mise en page a changé ne doit pas bloquer l'import des cours.
            try {
                $bookCount += $orderBooks->importFromText($date, file_get_contents($this->textFile($date)), function ($id) use ($splits, $date) { return $splits->factorAt($id, $date); });
            } catch (Exception $e) {
                $this->log("$date : carnet d'ordres non lu (" . $e->getMessage() . ")");
            }
        }
        $this->log(count($sessions) . " séances importées, $bookCount carnets de fin de séance");

        // Statut de cotation, d'après le bulletin le plus récent : « SP » = suspendue. Une société radiée n'est jamais touchée.
        // Un rattrapage de vieilles séances ne doit pas réécrire le statut d'aujourd'hui.
        $lastKnown = $pdo->query("SELECT MAX(trading_date) FROM stock_quotes WHERE source = 'bulletin'")->fetchColumn();
        if ($sessions && max(array_keys($sessions)) >= $lastKnown) {
            ksort($sessions);
            $latest = end($sessions);
            $status = $pdo->prepare("UPDATE companies SET listing_status = ? WHERE id = ? AND listing_status = ?");
            foreach ($latest['quotes'] as $symbol => $q) {
                $suspended = !empty($q['suspended']);
                $status->execute([$suspended ? 'suspendue' : 'cotee', (int) $companies[$symbol], $suspended ? 'cotee' : 'suspendue']);
                if ($status->rowCount()) {
                    $this->log("$symbol : cotation " . ($suspended ? 'suspendue' : 'reprise') . " (bulletin du " . key($sessions) . ")");
                }
            }
        }

        // Séances connues par le site seulement : ouverture et plus bas à 0 les jours sans échange.
        $pdo->exec('UPDATE stock_quotes SET open_price = close_price, low_price = close_price, high_price = GREATEST(high_price, close_price)
            WHERE open_price <= 0 AND close_price > 0');

        // Les indicateurs d'avant la première séance relue ne changent pas, sauf après une division, qui corrige tous les cours passés.
        $rows = 0;
        if ($sessions) {
            $first = min(array_keys($sessions));
            $divided = array_column($crud->executeCustomQuery('SELECT company_id FROM stock_splits WHERE effective_date >= ?', [$first]) ?: [], 'company_id');
            $calculator = new TechnicalIndicatorsCalculator($crud);
            foreach ($companies as $id) {
                $rows += $calculator->rebuildCompany((int) $id, in_array($id, $divided) ? null : $first);
            }
        }
        $this->log("$rows lignes d'indicateurs recalculées");
        return count($sessions);
    }

    /** Enregistre un jour sans séance et retire les données recopiées de la veille par l'ancienne synchro. */
    private function markHoliday(PDO $pdo, string $date): void {
        $pdo->prepare("INSERT IGNORE INTO market_holidays (holiday_date, reason) VALUES (?, 'Aucun bulletin, cours inchangés à la séance suivante')")->execute([$date]);
        $deleted = 0;
        foreach (['stock_quotes', 'index_values', 'technical_indicators', 'intraday_total_variation', 'intraday_execution_flow'] as $table) {
            $stmt = $pdo->prepare("DELETE FROM $table WHERE trading_date = ?");
            $stmt->execute([$date]);
            $deleted += $stmt->rowCount();
        }
        $stmt = $pdo->prepare('DELETE FROM intraday_quotes WHERE quote_datetime >= ? AND quote_datetime < ? + INTERVAL 1 DAY');
        $stmt->execute([$date, $date]);
        $this->log("$date : jour sans séance" . ($deleted ? " ($deleted lignes recopiées et {$stmt->rowCount()} relevés intraday retirés)" : ''));
    }
}
