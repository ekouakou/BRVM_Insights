<?php
/**
 * Bulletin reconstitué pour un jour où la BRVM n'a pas mis son Bulletin
 * Officiel de la Cote (BOC) à disposition : recompose les sections
 * calculables depuis les cotations déjà en base (voir
 * class/BulletinGeneratorService.php). Lecture seule — aucune ligne n'est
 * créée dans market_bulletins, le PDF est généré côté client à partir de la
 * réponse de cet endpoint.
 * Endpoint: api_bulletin_generate.php
 *
 * Actions:
 *   build   {date: 'YYYY-MM-DD'} -> données du bulletin reconstitué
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
require_once 'class/BulletinGeneratorService.php';
AuthGuard::requireAuth();

class BulletinGenerateAPI {
    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest() {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = $input['action'] ?? $_GET['action'] ?? '';

        try {
            switch ($action) {
                case 'build':
                    return $this->build($input);

                default:
                    throw new Exception("Action non reconnue: $action");
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function build($input) {
        $date = trim((string) ($input['date'] ?? ''));
        $service = new BulletinGeneratorService($this->crud->getPdo());
        return ['success' => true, 'data' => $service->build($date)];
    }
}

// Exécution
$api = new BulletinGenerateAPI();
$response = $api->handleRequest();
echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
