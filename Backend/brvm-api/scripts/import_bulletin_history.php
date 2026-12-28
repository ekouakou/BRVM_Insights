<?php
/**
 * Importe l'historique officiel (cours, volumes, PER, dividendes nets, indices,
 * carnet d'ordres de fin de séance) depuis les Bulletins Officiels de la Cote. Sans IA : nécessite `pdftotext`.
 *
 *   php scripts/import_bulletin_history.php [--from=2025-01-01] [--to=2026-12-28] [--download-only]
 *
 * Sans --from : reprend une semaine avant le dernier bulletin importé.
 *
 * Relançable : le texte des bulletins est conservé dans storage/bulletin_text/
 * et les lignes sont mises à jour, jamais dupliquées. Les cours du bulletin
 * remplacent ceux du site, relevés en cours de séance.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

require_once __DIR__ . '/../class/DbConnect.php';
require_once __DIR__ . '/../class/DynamiqueCrud.php';
require_once __DIR__ . '/../class/BulletinQuotesParser.php';
require_once __DIR__ . '/../class/BulletinOrderBookService.php';
require_once __DIR__ . '/../class/StockSplitService.php';
require_once __DIR__ . '/../class/TechnicalIndicatorsCalculator.php';

const CONCURRENCY = 4;
const TEXT_DIR = __DIR__ . '/../storage/bulletin_text';

$options = getopt('', ['from:', 'to::', 'download-only']);
$from = $options['from'] ?? resumeDate();
$to = !empty($options['to']) ? $options['to'] : date('Y-m-d');
if (!is_dir(TEXT_DIR)) {
    mkdir(TEXT_DIR, 0755, true);
}
$pdftotext = findPdftotext();

$dates = [];
for ($t = strtotime("$from 12:00"); $t <= strtotime("$to 12:00"); $t = strtotime('+1 day', $t)) {
    if (date('N', $t) < 6) {
        $dates[] = date('Y-m-d', $t);
    }
}
download($dates, $pdftotext);
if (isset($options['download-only'])) {
    exit(0);
}
import($dates);

/** Une semaine avant le dernier bulletin importé, pour retrouver un bulletin publié en retard ; 14 jours au départ. */
function resumeDate(): string {
    $last = (new DbConnect())->getPdo()->query("SELECT MAX(trading_date) FROM stock_quotes WHERE source = 'bulletin'")->fetchColumn();
    return date('Y-m-d', strtotime($last ? "$last -7 days" : '-14 days'));
}

function findPdftotext(): string {
    foreach (['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext', '/usr/bin/pdftotext'] as $path) {
        if (is_executable($path)) {
            return $path;
        }
    }
    fwrite(STDERR, "pdftotext introuvable (brew install poppler / apt install poppler-utils)\n");
    exit(1);
}

function textFile(string $date): string {
    return TEXT_DIR . "/$date.txt";
}

/** Télécharge les bulletins absents du cache ; le nom du fichier varie selon les jours, d'où les suffixes successifs. */
function download(array $dates, string $pdftotext): void {
    $missing = array_values(array_filter($dates, function ($d) { return !is_file(textFile($d)); }));
    $fetched = 0;
    $attempts = [];
    $failed = [];
    foreach (['_2', '', '_1', '_3'] as $suffix) {
        $queue = $missing;
        $missing = [];
        $multi = curl_multi_init();
        $running = [];
        while ($queue || $running) {
            while ($queue && count($running) < CONCURRENCY) {
                $date = array_shift($queue);
                $pdf = tempnam(sys_get_temp_dir(), 'boc');
                $file = fopen($pdf, 'w');
                $curl = curl_init('https://www.brvm.org/sites/default/files/boc_' . str_replace('-', '', $date) . "$suffix.pdf");
                curl_setopt_array($curl, [CURLOPT_FILE => $file, CURLOPT_FAILONERROR => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 60, CURLOPT_USERAGENT => 'Mozilla/5.0']);
                curl_multi_add_handle($multi, $curl);
                $running[(int) $curl] = [$date, $pdf, $file];
            }
            curl_multi_exec($multi, $active);
            curl_multi_select($multi, 0.5);
            while ($done = curl_multi_info_read($multi)) {
                $curl = $done['handle'];
                list($date, $pdf, $file) = $running[(int) $curl];
                unset($running[(int) $curl]);
                fclose($file);
                if ($done['result'] === CURLE_OK) {
                    exec(escapeshellarg($pdftotext) . ' -layout ' . escapeshellarg($pdf) . ' ' . escapeshellarg(textFile($date)), $o, $code);
                    $code === 0 ? $fetched++ : $missing[] = $date;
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
    echo "Bulletins téléchargés : $fetched ; introuvables : " . count($missing) . "\n";
    if ($failed) {
        echo 'Échecs de téléchargement, à relancer : ' . implode(', ', $failed) . "\n";
    }
}

function import(array $dates): void {
    $crud = new DynamiqueCrud();
    $pdo = (new DbConnect())->getPdo();
    $splits = new StockSplitService($pdo);
    $companies = $pdo->query('SELECT symbol, id FROM companies')->fetchAll(PDO::FETCH_KEY_PAIR);
    $indexIds = $pdo->query('SELECT code, id FROM market_indices')->fetchAll(PDO::FETCH_KEY_PAIR);

    // 1. Lecture et contrôle : rien n'est écrit avant que tout soit lu.
    $sessions = [];
    foreach ($dates as $date) {
        if (!is_file(textFile($date))) {
            continue;
        }
        $parsed = BulletinQuotesParser::parse(file_get_contents(textFile($date)), array_keys($companies));
        if ($parsed['date'] !== null && $parsed['date'] !== $date) {
            echo "$date ignoré : le bulletin est daté du {$parsed['date']}\n";
            continue;
        }
        if (count($parsed['quotes']) < 40) {
            echo "$date ignoré : " . count($parsed['quotes']) . " titres lus seulement\n";
            continue;
        }
        if ($parsed['unparsed']) {
            echo "$date : lignes illisibles " . implode(', ', $parsed['unparsed']) . "\n";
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
                    echo "Division $symbol le $date, ratio $ratio\n";
                }
            }
            $lastClose[$symbol] = $quote['close'];
        }
        if ($previousDate !== null) {
            foreach ($dates as $gap) {
                if ($gap > $previousDate && $gap < $date && !isset($sessions[$gap])) {
                    if ($same >= $compared * 0.9) {
                        markHoliday($pdo, $gap);
                    } else {
                        echo "$gap : bulletin manquant mais séance probable ($same/$compared cours inchangés), séance laissée telle quelle\n";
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
            $bookCount += $orderBooks->importFromText($date, file_get_contents(textFile($date)), function ($id) use ($splits, $date) { return $splits->factorAt($id, $date); });
        } catch (Exception $e) {
            echo "$date : carnet d'ordres non lu (" . $e->getMessage() . ")\n";
        }
    }
    echo count($sessions) . " séances importées, $bookCount carnets de fin de séance\n";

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
                echo "$symbol : cotation " . ($suspended ? 'suspendue' : 'reprise') . " (bulletin du " . key($sessions) . ")\n";
            }
        }
    }

    // Séances connues par le site seulement : ouverture et plus bas à 0 les jours sans échange.
    $pdo->exec('UPDATE stock_quotes SET open_price = close_price, low_price = close_price, high_price = GREATEST(high_price, close_price)
        WHERE open_price <= 0 AND close_price > 0');

    $calculator = new TechnicalIndicatorsCalculator($crud);
    $rows = 0;
    foreach ($companies as $id) {
        $rows += $calculator->rebuildCompany((int) $id);
    }
    echo "$rows lignes d'indicateurs recalculées\n";
}

/** Enregistre un jour sans séance et retire les données recopiées de la veille par l'ancienne synchro. */
function markHoliday(PDO $pdo, string $date): void {
    $pdo->prepare("INSERT IGNORE INTO market_holidays (holiday_date, reason) VALUES (?, 'Aucun bulletin, cours inchangés à la séance suivante')")->execute([$date]);
    $deleted = 0;
    foreach (['stock_quotes', 'index_values', 'technical_indicators', 'intraday_total_variation', 'intraday_execution_flow'] as $table) {
        $stmt = $pdo->prepare("DELETE FROM $table WHERE trading_date = ?");
        $stmt->execute([$date]);
        $deleted += $stmt->rowCount();
    }
    $stmt = $pdo->prepare('DELETE FROM intraday_quotes WHERE quote_datetime >= ? AND quote_datetime < ? + INTERVAL 1 DAY');
    $stmt->execute([$date, $date]);
    echo "$date : jour sans séance" . ($deleted ? " ($deleted lignes recopiées et {$stmt->rowCount()} relevés intraday retirés)" : '') . "\n";
}
