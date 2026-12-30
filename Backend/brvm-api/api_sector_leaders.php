<?php
/**
 * Classement des sociétés par secteur (class/SectorLeaderService.php,
 * migration 050), recalculé après chaque synchronisation des cours.
 *
 * Actions :
 *   overview  {} → {session_date, computed_at, weights, companies[], changes[]} ; chaque société porte aussi ses `fundamentals` (class/FundamentalRanking.php)
 *   accounts  {} → {companies[], reports[]} : dernier exercice et dernière période publiée de chaque société, comme dans l'onglet « Fondamentaux »
 *   period    {start_date, end_date} → {start_session, end_session, not_listed[], companies[]} : performance entre deux dates
 *   history   {start_date, end_date} → {dates[], first_available, sectors[], companies[]} : note et leader de chaque séance (migration 051)
 *
 * Endpoint: api_sector_leaders.php
 */

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'config.php';
require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
require_once 'class/SectorLeaderService.php';
require_once 'class/SectorLeaderHistory.php';
AuthGuard::requireAuth();

$input = json_decode(file_get_contents('php://input'), true) ?: [];
try {
    $crud = new DynamiqueCrud();
    $service = new SectorLeaderService($crud);
    switch ($input['action'] ?? '') {
        case 'overview':
            $data = $service->overview();
            break;
        case 'accounts':
            $data = $service->accounts();
            break;
        case 'period':
            $data = $service->period((string) ($input['start_date'] ?? ''), (string) ($input['end_date'] ?? ''));
            break;
        case 'history':
            $data = (new SectorLeaderHistory($crud))->period((string) ($input['start_date'] ?? ''), (string) ($input['end_date'] ?? ''));
            break;
        default:
            throw new Exception('Action non reconnue: ' . ($input['action'] ?? ''));
    }
    $response = ['success' => true, 'data' => $data];
} catch (Throwable $e) {
    $response = ['success' => false, 'message' => $e->getMessage()];
}
echo json_encode($response, JSON_UNESCAPED_UNICODE);
