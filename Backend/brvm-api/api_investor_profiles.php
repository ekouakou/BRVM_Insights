<?php
/**
 * Sociétés adaptées à chaque profil d'investisseur (class/InvestorProfileService.php,
 * migration 053), recalculées après chaque synchronisation des cours.
 *
 * Actions :
 *   overview  {} → {session_date, computed_at, part_labels, limits, profiles[], companies[], changes[]}
 *
 * Endpoint: api_investor_profiles.php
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
require_once 'class/InvestorProfileService.php';
AuthGuard::requireAuth();

$input = json_decode(file_get_contents('php://input'), true) ?: [];
try {
    if (($input['action'] ?? '') !== 'overview') {
        throw new Exception('Action non reconnue: ' . ($input['action'] ?? ''));
    }
    $data = (new InvestorProfileService(new DynamiqueCrud()))->overview();
    $response = ['success' => true, 'data' => $data];
} catch (Throwable $e) {
    $response = ['success' => false, 'message' => $e->getMessage()];
}
echo json_encode($response, JSON_UNESCAPED_UNICODE);
