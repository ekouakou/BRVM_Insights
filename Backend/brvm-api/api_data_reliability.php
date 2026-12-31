<?php
/**
 * Écran « Fiabilité des données » : contrôle, correction, journal.
 * Actions : scan, apply, ignore, restore, corrections, undo.
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
AuthGuard::requireAuth();
require_once 'class/TechnicalIndicatorsCalculator.php';
require_once 'class/DataReliabilityService.php';

$input = json_decode(file_get_contents('php://input'), true) ?: [];
$items = array_slice(is_array($input['items'] ?? null) ? $input['items'] : [], 0, 500);
$note = isset($input['note']) ? trim((string) $input['note']) : null;

try {
    $service = new DataReliabilityService(new DynamiqueCrud(), AuthGuard::getCurrentUserId());
    switch ($input['action'] ?? '') {
        case 'scan':
            $data = $service->scan();
            break;
        case 'apply':
            // Une correction commencée va à son terme même si le navigateur est fermé.
            ignore_user_abort(true);
            set_time_limit(120);
            $data = $service->apply($items, $note);
            break;
        case 'ignore':
            $data = ['ignored' => $service->ignore($items, $note)];
            break;
        case 'restore':
            $service->restore((string) ($input['key'] ?? ''));
            $data = null;
            break;
        case 'rebuild_indicators':
            // Recalcule les indicateurs techniques d'une valeur à partir de ses cours (aucune saisie : rien à journaliser).
            ignore_user_abort(true);
            set_time_limit(120);
            $companyId = (int) ($input['company_id'] ?? 0);
            if ($companyId <= 0) {
                throw new InvalidArgumentException('Entreprise manquante.');
            }
            $data = ['rows' => (new TechnicalIndicatorsCalculator(new DynamiqueCrud()))->rebuildCompany($companyId)];
            break;
        case 'corrections':
            $data = $service->corrections();
            break;
        case 'undo':
            ignore_user_abort(true);
            set_time_limit(120);
            $service->undo((int) ($input['id'] ?? 0));
            $data = null;
            break;
        default:
            throw new InvalidArgumentException('Action non reconnue.');
    }
    $response = ['success' => true, 'data' => $data];
} catch (InvalidArgumentException $e) {
    http_response_code(400);
    $response = ['success' => false, 'message' => $e->getMessage()];
} catch (Exception $e) {
    error_log('api_data_reliability : ' . $e->getMessage());
    http_response_code(500);
    $response = ['success' => false, 'message' => 'Erreur serveur pendant le contrôle des données.'];
}
echo json_encode($response, JSON_UNESCAPED_UNICODE);
