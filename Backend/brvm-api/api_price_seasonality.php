<?php
/**
 * Saisonnalité des cours (class/PriceSeasonality.php), calculée à la demande
 * à partir des cours enregistrés. Lecture seule.
 *
 * Actions :
 *   overview  {} → {session_date, rules, market, target, advice_test, test, test_excess, companies[]} : pour chaque société, le conseil pour le mois qui vient, ses mois forts et faibles, le mois habituel de son plus bas et de son plus haut, et si sa saison s'est répétée
 *   detail    {company_id} → {rules, company} : la même chose avec la variation de chaque mois de chaque année et les extrêmes de chaque année
 *
 * Endpoint: api_price_seasonality.php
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
require_once 'class/PriceSeasonalityService.php';
AuthGuard::requireAuth();

$input = json_decode(file_get_contents('php://input'), true) ?: [];
try {
    $service = new PriceSeasonalityService(new DynamiqueCrud());
    switch ($input['action'] ?? '') {
        case 'overview':
            $data = $service->overview();
            break;
        case 'detail':
            $data = $service->detail((int) ($input['company_id'] ?? 0));
            break;
        default:
            throw new Exception('Action non reconnue: ' . ($input['action'] ?? ''));
    }
    $response = ['success' => true, 'data' => $data];
} catch (Throwable $e) {
    $response = ['success' => false, 'message' => $e->getMessage()];
}
echo json_encode($response, JSON_UNESCAPED_UNICODE);
