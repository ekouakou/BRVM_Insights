<?php
/**
 * Alertes de prix : automatiques (class/PriceAlertRules.php, calculées après
 * chaque synchronisation des cours) et seuils saisis à la main par société.
 * Endpoint: api_price_alerts.php
 *
 * Actions :
 *   list / create / update / delete   seuils saisis à la main (table price_alerts)
 *   overview   {sessions} → {session_date, checked_at, rules[], events[]}
 *   history    {sessions, company_id?, rule_key?} → {rules[], dates[]} + {quotes[], events[]} pour une société, {sessions[], companies[]} pour toute la cote
 *   save_rule  {rule_key, enabled, threshold} : règle le seuil puis recalcule
 *   check      {} : lance le calcul tout de suite, sans notification
 *
 * notification_email / notification_webhook sont stockés mais inutilisés :
 * l'envoi se fait par notification push (class/OneSignalNotifier.php), depuis
 * les tâches planifiées.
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
require_once 'class/PriceAlertService.php';
AuthGuard::requireAuth();

class PriceAlertsAPI {
    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest() {
        $input = json_decode(file_get_contents('php://input'), true);
        $action = $input['action'] ?? $_GET['action'] ?? '';

        try {
            switch ($action) {
                case 'list':
                    return $this->listAlerts($input);

                case 'create':
                    return $this->createAlert($input);

                case 'update':
                    return $this->updateAlert($input);

                case 'delete':
                    return $this->deleteAlert($input);

                case 'check':
                    return $this->checkAlerts();

                case 'overview':
                    return ['success' => true, 'data' => (new PriceAlertService($this->crud))->overview((int) ($input['sessions'] ?? 5))];

                case 'history':
                    $companyId = (int) ($input['company_id'] ?? 0);
                    return ['success' => true, 'data' => (new PriceAlertService($this->crud))->history(
                        (int) ($input['sessions'] ?? 120), $companyId ?: null, (string) ($input['rule_key'] ?? '')
                    )];

                case 'save_rule':
                    return $this->saveRule($input);

                default:
                    throw new Exception("Action non reconnue: $action");
            }
        } catch (Exception $e) {
            http_response_code(500);
            return [
                'success' => false,
                'message' => $e->getMessage()
            ];
        }
    }

    private function listAlerts($input) {
        $sql = "
            SELECT
                pa.id, pa.company_id, c.symbol, c.name,
                pa.alert_type, pa.target_price, pa.target_percent,
                pa.notification_email, pa.notification_webhook,
                pa.triggered, pa.triggered_at, pa.active, pa.created_at
            FROM price_alerts pa
            INNER JOIN companies c ON c.id = pa.company_id
        ";
        $params = [];

        if (!empty($input['company_id'])) {
            $sql .= " WHERE pa.company_id = ?";
            $params[] = (int) $input['company_id'];
        }

        $sql .= " ORDER BY pa.active DESC, pa.triggered ASC, pa.created_at DESC";

        $rows = $this->crud->executeCustomQuery($sql, $params) ?: [];

        return [
            'success' => true,
            'data' => $rows,
            'count' => count($rows)
        ];
    }

    private function createAlert($input) {
        $companyId = (int) ($input['company_id'] ?? 0);
        $alertType = $input['alert_type'] ?? '';

        if (!$companyId) {
            throw new Exception("ID de l'entreprise requis");
        }

        if (!in_array($alertType, ['above', 'below', 'change_percent'], true)) {
            throw new Exception("alert_type doit être 'above', 'below' ou 'change_percent'");
        }

        $company = $this->crud->find('companies', ['id' => $companyId]);
        if (empty($company)) {
            throw new Exception("Entreprise non trouvée");
        }

        $data = [
            'company_id' => $companyId,
            'alert_type' => $alertType,
            'target_price' => in_array($alertType, ['above', 'below'], true) ? (float) ($input['target_price'] ?? 0) : null,
            'target_percent' => $alertType === 'change_percent' ? (float) ($input['target_percent'] ?? 0) : null,
            'notification_email' => $input['notification_email'] ?? null,
            'notification_webhook' => $input['notification_webhook'] ?? null,
            'triggered' => 0,
            'active' => 1
        ];

        if (in_array($alertType, ['above', 'below'], true) && !$data['target_price']) {
            throw new Exception("target_price requis pour une alerte 'above'/'below'");
        }
        if ($alertType === 'change_percent' && !$data['target_percent']) {
            throw new Exception("target_percent requis pour une alerte 'change_percent'");
        }

        $id = $this->crud->persist('price_alerts', $data);

        return [
            'success' => true,
            'data' => ['id' => $id]
        ];
    }

    private function updateAlert($input) {
        $id = (int) ($input['id'] ?? 0);
        if (!$id) {
            throw new Exception("ID de l'alerte requis");
        }

        $existing = $this->crud->find('price_alerts', ['id' => $id]);
        if (empty($existing)) {
            throw new Exception("Alerte non trouvée");
        }

        $update = [];
        if (isset($input['active'])) {
            $update['active'] = (int) $input['active'] ? 1 : 0;
        }
        if (isset($input['triggered'])) {
            $update['triggered'] = (int) $input['triggered'] ? 1 : 0;
            $update['triggered_at'] = $update['triggered'] ? date('Y-m-d H:i:s') : null;
            $update['notified_at'] = null;
        }

        if (empty($update)) {
            throw new Exception("Rien à mettre à jour (active et/ou triggered attendus)");
        }

        $this->crud->merge('price_alerts', $update, ['id' => $id]);

        return ['success' => true];
    }

    private function deleteAlert($input) {
        $id = (int) ($input['id'] ?? 0);
        if (!$id) {
            throw new Exception("ID de l'alerte requis");
        }

        $this->crud->remove('price_alerts', ['id' => $id]);

        return ['success' => true];
    }

    private function checkAlerts() {
        $result = (new PriceAlertService($this->crud))->run();
        if ($result['busy']) {
            throw new Exception('Un calcul des alertes est déjà en cours, réessaie dans un instant');
        }
        return [
            'success' => true,
            'data' => [
                'new_events' => $result['new'],
                'triggered' => $result['targets']['triggered'],
                'checked_count' => $result['targets']['checked_count'],
                'triggered_count' => count($result['targets']['triggered'])
            ]
        ];
    }

    private function saveRule($input) {
        $service = new PriceAlertService($this->crud);
        $threshold = $input['threshold'] ?? null;
        $service->saveRule((string) ($input['rule_key'] ?? ''), !empty($input['enabled']), is_numeric($threshold) ? (float) $threshold : null);
        // Tout l'historique affiché suit le même réglage.
        $service->run(PriceAlertService::HISTORY_SESSIONS);
        return ['success' => true];
    }
}

// Exécution
$api = new PriceAlertsAPI();
$response = $api->handleRequest();
echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
