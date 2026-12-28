<?php
/**
 * Relève les facteurs externes et l'actualité financière.
 * cron_sync_brvm.php le fait déjà une fois par jour ; ce script sert à relancer à la main.
 *
 *   php scripts/sync_market_factors.php              dollar, matières premières, taux BCEAO, fils d'actualité
 *   php scripts/sync_market_factors.php --societes   en plus : la page Sika Finance de chaque titre (environ 1 min 30)
 *   php scripts/sync_market_factors.php --historique en plus : tout l'historique des actualités de chaque titre chez Sika Finance (long : une page par seconde)
 *   php scripts/sync_market_factors.php --articles   seulement : le texte des articles pas encore enregistrés (tout le retard, une requête par seconde)
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../class/DbConnect.php';
require_once __DIR__ . '/../class/DynamiqueCrud.php';
require_once __DIR__ . '/../class/MarketFactorsScraper.php';
require_once __DIR__ . '/../class/MarketNewsScraper.php';

$crud = new DynamiqueCrud();
$news = new MarketNewsScraper($crud);

// Rattrapage du texte des articles : le cron n'en relève que quelques-uns par passage.
if (in_array('--articles', $argv, true)) {
    set_time_limit(0);
    do {
        $result = $news->syncArticleContents(25);
        echo sprintf("[%s] %s articles : %s\n", date('Y-m-d H:i:s'), $result['ok'] ? 'OK    ' : 'ERREUR', $result['message']);
        // On s'arrête quand un passage n'enregistre plus rien : le reste est en échec ou en attente d'un nouvel essai.
    } while ($result['count'] > 0);
    exit($result['ok'] ? 0 : 1);
}

$results = (new MarketFactorsScraper($crud))->syncAll() + $news->syncFeeds();
if (in_array('--historique', $argv, true)) {
    set_time_limit(0);
    $results['pages_societes'] = $news->syncCompanyPages(null, MarketNewsScraper::HISTORY_MAX_PAGES);
} elseif (in_array('--societes', $argv, true)) {
    set_time_limit(0);
    $results['pages_societes'] = $news->syncCompanyPages();
}

$failed = false;
foreach ($results as $source => $result) {
    $failed = $failed || !$result['ok'];
    echo sprintf("[%s] %s %s : %s\n", date('Y-m-d H:i:s'), $result['ok'] ? 'OK    ' : 'ERREUR', $source, $result['message']);
}
exit($failed ? 1 : 0);
