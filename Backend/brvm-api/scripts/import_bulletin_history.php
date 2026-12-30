<?php
/**
 * Importe l'historique officiel depuis les Bulletins Officiels de la Cote
 * (voir class/BulletinHistoryImporter.php). La tâche planifiée le fait déjà
 * chaque soir : ce script sert aux rattrapages à la main.
 *
 *   php scripts/import_bulletin_history.php [--from=2025-01-01] [--to=2026-12-28] [--download-only]
 *
 * Sans --from : reprend une semaine avant le dernier bulletin importé.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

require_once __DIR__ . '/../class/DbConnect.php';
require_once __DIR__ . '/../class/DynamiqueCrud.php';
require_once __DIR__ . '/../class/BulletinHistoryImporter.php';

$options = getopt('', ['from:', 'to::', 'download-only']);
$importer = new BulletinHistoryImporter(new DynamiqueCrud());
$dates = BulletinHistoryImporter::weekdays($options['from'] ?? $importer->resumeDate(), !empty($options['to']) ? $options['to'] : date('Y-m-d'));
$importer->download($dates);
if (!isset($options['download-only'])) {
    $importer->import($dates);
}
