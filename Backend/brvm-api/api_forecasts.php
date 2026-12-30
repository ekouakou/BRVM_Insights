<?php
/**
 * Prévisions de cours par cas semblables (class/PriceForecast.php), calculées
 * à la demande à partir des cours enregistrés. Lecture seule.
 *
 * Actions :
 *   overview  {} → {session_date, method, companies[]} : pour chaque société, ses repères et, par horizon (1s, 1m, 3m), la prévision et sa fiabilité rejouée sur le passé
 *   detail    {company_id} → {method, company, closes[]} : la même chose pour une société, avec ses cours récents et ses prévisions passées face au réel
 *
 * Endpoint: api_forecasts.php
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
require_once 'class/PriceForecastService.php';
AuthGuard::requireAuth();

$input = json_decode(file_get_contents('php://input'), true) ?: [];
try {
    $service = new PriceForecastService(new DynamiqueCrud());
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
