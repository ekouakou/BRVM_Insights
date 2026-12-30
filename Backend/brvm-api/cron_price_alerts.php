<?php
/**
 * Calcule les alertes de prix de toutes les sociétés et notifie les nouvelles.
 *
 * cron_sync_brvm.php le fait déjà après chaque synchronisation des cours. Ce
 * script sert au passage du soir, une fois les cours définitifs connus, et aux
 * relances à la main :
 *
 *   30 19 * * 1-5  php /chemin/cron_price_alerts.php >> /chemin/logs/price_alerts.log 2>&1
 *
 * Options :
 *   --no-push       aucun envoi de notification
 *   --sessions=N    recalcule les N dernières séances (5 par défaut, 250 au plus)
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/class/DbConnect.php';
require_once __DIR__ . '/class/DynamiqueCrud.php';
require_once __DIR__ . '/class/OneSignalNotifier.php';
require_once __DIR__ . '/class/PriceAlertService.php';

$say = function (string $message) {
    echo '[' . date('Y-m-d H:i:s') . "] $message" . PHP_EOL;
};
$options = getopt('', ['no-push', 'sessions:']);
$sessions = isset($options['sessions']) ? max(1, min(250, (int) $options['sessions'])) : null;

try {
    $crud = new DynamiqueCrud();
    $service = new PriceAlertService($crud);
    $result = $service->run($sessions);
    if ($result['busy']) {
        $say('Un calcul est déjà en cours, abandon');
        exit(0);
    }
    $say("Séance du {$result['session_date']} : {$result['new']} nouvelle(s) alerte(s) automatique(s), "
        . count($result['targets']['triggered']) . " seuil(s) atteint(s) sur {$result['targets']['checked_count']}");
    if (!isset($options['no-push'])) {
        $push = $service->notify(new OneSignalNotifier($crud));
        if ($push['count']) {
            $say($push['success'] ? "Notification envoyée ({$push['count']} alerte(s))" : "Notification non envoyée : {$push['error']}");
        }
    }
} catch (Throwable $e) {
    $say('ERREUR : ' . $e->getMessage());
    exit(1);
}
