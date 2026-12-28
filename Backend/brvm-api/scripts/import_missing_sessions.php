<?php
/**
 * Récupère sur Sika Finance les séances pour lesquelles le Bulletin Officiel
 * de la Cote est introuvable sur le site de la BRVM (cours, plus haut, plus
 * bas, volumes ; indices Composite et BRVM 30).
 *
 *   php scripts/import_missing_sessions.php --dates=2026-06-10,2026-06-11 [--dry-run]
 *
 * Prudent par construction :
 *  - chaque titre est contrôlé sur les séances voisines déjà connues par le
 *    bulletin ; au moindre écart de clôture, le titre est laissé de côté ;
 *  - une séance déjà en base n'est jamais modifiée (INSERT IGNORE) ;
 *  - les lignes ajoutées portent source = 'sika', pour rester repérables et
 *    être remplacées si le bulletin officiel finit par être importé.
 * La valeur échangée n'est pas publiée par titre : elle est estimée par
 * volume x clôture.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

require_once __DIR__ . '/../class/DbConnect.php';
require_once __DIR__ . '/../class/DynamiqueCrud.php';
require_once __DIR__ . '/../class/StockSplitService.php';
require_once __DIR__ . '/../class/TechnicalIndicatorsCalculator.php';

const SIKA_HISTORY_URL = 'https://www.sikafinance.com/api/general/GetHistos';
const SIKA_INDICES = ['BRVMC' => 'BRVM-COMPOSITE', 'BRVM30' => 'BRVM-30'];
/** Écart de clôture toléré entre Sika Finance et le bulletin sur une séance de contrôle. */
const CONTROL_TOLERANCE = 0.005;

$options = getopt('', ['dates:', 'dry-run']);
$dates = array_values(array_filter(array_map('trim', explode(',', $options['dates'] ?? '')), function ($d) { return preg_match('/^\d{4}-\d{2}-\d{2}$/', $d); }));
if (!$dates) {
    fwrite(STDERR, "Usage : php scripts/import_missing_sessions.php --dates=AAAA-MM-JJ[,AAAA-MM-JJ] [--dry-run]\n");
    exit(1);
}
sort($dates);
$dryRun = isset($options['dry-run']);
$from = date('Y-m-d', strtotime($dates[0] . ' -10 days'));
$to = date('Y-m-d', strtotime(end($dates) . ' +10 days'));

/** @return array<string, array{open: float, high: float, low: float, close: float, volume: float}> par date ISO */
function sikaHistory(string $ticker, string $from, string $to): array {
    $curl = curl_init(SIKA_HISTORY_URL);
    curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['ticker' => $ticker, 'datedeb' => $from, 'datefin' => $to, 'xperiod' => '0']),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_USERAGENT => 'Mozilla/5.0',
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 30,
    ]);
    $body = curl_exec($curl);
    curl_close($curl);
    $data = json_decode((string) $body, true);
    $rows = [];
    foreach (is_array($data['lst'] ?? null) ? $data['lst'] : [] as $row) {
        if (preg_match('#^(\d{2})/(\d{2})/(\d{4})$#', (string) ($row['Date'] ?? ''), $m) && ($row['Close'] ?? 0) > 0) {
            $rows["$m[3]-$m[2]-$m[1]"] = ['open' => (float) $row['Open'], 'high' => (float) $row['High'], 'low' => (float) $row['Low'], 'close' => (float) $row['Close'], 'volume' => (float) $row['Volume']];
        }
    }
    ksort($rows);
    usleep(700000); // un appel à la fois, sans presser le site
    return $rows;
}

$pdo = (new DbConnect())->getPdo();
$splits = new StockSplitService($pdo);
$companies = $pdo->query("SELECT c.id, c.symbol, LOWER(COALESCE(co.code, 'CI')) AS suffix FROM companies c LEFT JOIN countries co ON co.id = c.country_id WHERE c.active = 1 ORDER BY c.symbol")->fetchAll(PDO::FETCH_ASSOC);
$known = $pdo->prepare('SELECT trading_date, close_price, previous_close FROM stock_quotes WHERE company_id = ? AND trading_date BETWEEN ? AND ? ORDER BY trading_date');
$insert = $pdo->prepare("INSERT IGNORE INTO stock_quotes
        (company_id, trading_date, open_price, close_price, high_price, low_price, previous_close, volume, variation_percent, variation_value, turnover, split_factor, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sika')");

$added = 0;
$touched = [];
$skipped = [];
$chainBreaks = [];
foreach ($companies as $company) {
    $id = (int) $company['id'];
    $history = sikaHistory($company['symbol'] . '.' . $company['suffix'], $from, $to);
    $known->execute([$id, $from, $to]);
    $stored = [];
    foreach ($known->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $stored[$row['trading_date']] = $row;
    }
    $wanted = array_values(array_filter($dates, function ($d) use ($history, $stored) { return isset($history[$d]) && !isset($stored[$d]); }));
    if (!$wanted) {
        if (array_diff($dates, array_keys($stored))) {
            $skipped[] = $company['symbol'] . ' (absent de Sika Finance ces jours-là)';
        }
        continue;
    }

    // Contrôle : sur les séances déjà connues, Sika Finance doit donner la même clôture (à l'unité de division près).
    $ratio = null;
    $ok = 0;
    $bad = [];
    foreach ($stored as $date => $row) {
        if (!isset($history[$date]) || $row['close_price'] <= 0) {
            continue;
        }
        $ratio = $ratio ?? round($history[$date]['close'] / $row['close_price'], 4);
        abs($history[$date]['close'] / $ratio / $row['close_price'] - 1) <= CONTROL_TOLERANCE ? $ok++ : $bad[] = $date;
    }
    if ($ok < 2 || $bad) {
        $skipped[] = $company['symbol'] . ($bad ? ' (clôture différente du bulletin le ' . implode(', ', $bad) . ')' : ' (pas assez de séances de contrôle)');
        continue;
    }

    $sessions = array_keys($history);
    foreach ($wanted as $date) {
        $position = array_search($date, $sessions, true);
        $h = $history[$date];
        $previous = $position > 0 ? $history[$sessions[$position - 1]]['close'] / $ratio : null;
        $close = $h['close'] / $ratio;
        $volume = (int) round($h['volume'] * $ratio);
        if (!$dryRun) {
            $insert->execute([
                $id, $date, $h['open'] / $ratio, $close, $h['high'] / $ratio, $h['low'] / $ratio, $previous, $volume,
                $previous ? round(($close - $previous) / $previous * 100, 4) : null, $previous ? $close - $previous : null,
                $volume * $close, $splits->factorAt($id, $date),
            ]);
        }
        $added++;
        $touched[$id] = true;
    }
    // La séance connue qui suit doit repartir de la clôture qu'on vient d'ajouter : c'est le contrôle le plus fort.
    $last = end($wanted);
    foreach ($stored as $date => $row) {
        if ($date > $last) {
            if ($row['previous_close'] > 0 && abs($history[$last]['close'] / $ratio / $row['previous_close'] - 1) > CONTROL_TOLERANCE) {
                $chainBreaks[] = "{$company['symbol']} : clôture du $last = " . ($history[$last]['close'] / $ratio) . ", cours précédent du $date = {$row['previous_close']}";
            }
            break;
        }
    }
}

$indexAdded = 0;
$indexIds = $pdo->query('SELECT code, id FROM market_indices')->fetchAll(PDO::FETCH_KEY_PAIR);
$indexInsert = $pdo->prepare('INSERT IGNORE INTO index_values (index_id, trading_date, close_value, variation_percent) VALUES (?, ?, ?, ?)');
foreach (SIKA_INDICES as $ticker => $code) {
    if (!isset($indexIds[$code])) {
        continue;
    }
    $history = sikaHistory($ticker, $from, $to);
    $sessions = array_keys($history);
    foreach ($dates as $date) {
        $position = array_search($date, $sessions, true);
        if ($position === false) {
            continue;
        }
        $previous = $position > 0 ? $history[$sessions[$position - 1]]['close'] : null;
        if (!$dryRun) {
            $indexInsert->execute([$indexIds[$code], $date, $history[$date]['close'], $previous ? round(($history[$date]['close'] - $previous) / $previous * 100, 4) : null]);
            $indexAdded += $indexInsert->rowCount();
        } else {
            $indexAdded++;
        }
    }
}

echo ($dryRun ? '[essai, rien écrit] ' : '') . "$added cours ajoutés pour " . count($touched) . " titres, $indexAdded valeurs d'indice\n";
if ($skipped) {
    echo 'Laissés de côté : ' . implode(' ; ', $skipped) . "\n";
}
if ($chainBreaks) {
    echo "La séance suivante ne repart pas de la clôture ajoutée (détachement de dividende ou erreur, à vérifier) :\n  " . implode("\n  ", $chainBreaks) . "\n";
}
if (!$dryRun && $touched) {
    $pdo->prepare('DELETE FROM market_holidays WHERE holiday_date IN (' . implode(',', array_fill(0, count($dates), '?')) . ')')->execute($dates);
    $calculator = new TechnicalIndicatorsCalculator(new DynamiqueCrud());
    $rows = 0;
    foreach (array_keys($touched) as $id) {
        $rows += $calculator->rebuildCompany($id, $dates[0]);
    }
    echo "$rows lignes d'indicateurs recalculées\n";
}
