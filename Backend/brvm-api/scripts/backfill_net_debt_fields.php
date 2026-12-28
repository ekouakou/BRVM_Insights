<?php
/**
 * Ajoute la trésorerie passive et la capacité d'autofinancement aux analyses
 * de rapports faites avant l'ajout de ces champs (voir
 * class/ReportFieldBackfillService.php). Le cron fait le même travail par
 * petits lots ; ce script sert à tout traiter d'un coup.
 *
 * Usage:
 *   php scripts/backfill_net_debt_fields.php          # tout
 *   php scripts/backfill_net_debt_fields.php 10       # 10 rapports au plus
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../class/DbConnect.php';
require_once __DIR__ . '/../class/DynamiqueCrud.php';
require_once __DIR__ . '/../class/AiClientInterface.php';
require_once __DIR__ . '/../class/AiChatClientInterface.php';
require_once __DIR__ . '/../class/GeminiClient.php';
require_once __DIR__ . '/../class/ReportFieldBackfillService.php';

$limit = isset($argv[1]) ? max(1, (int) $argv[1]) : PHP_INT_MAX;
$service = new ReportFieldBackfillService(new DynamiqueCrud());
$stats = $service->run($limit, function ($line) { echo "$line\n"; });
echo "Terminé : {$stats['done']} complété(s), {$stats['unknown_unit']} à l'unité non reconnue, {$stats['no_text']} sans texte, {$stats['failed']} en échec (repris plus tard), {$stats['remaining']} restant(s).\n";
