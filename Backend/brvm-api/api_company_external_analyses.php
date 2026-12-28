<?php
/**
 * API de l'historique des analyses externes (company_external_analyses,
 * migrations 041 et 046) : celles d'une entreprise, et celles de l'écran
 * Classements, qui portent sur toute la cote.
 *
 * Une analyse externe est faite HORS de l'application — typiquement par un
 * assistant IA à qui l'on a donné le dossier complet exporté depuis le
 * Tableau de bord. On la range ici sous les formes dans lesquelles elle a
 * été rendue : code HTML collé, texte Markdown collé, fichier PDF joint.
 * Rien n'est interprété ni recalculé : c'est un classeur daté.
 *
 * Actions :
 *   list        {company_id} ou {scope: "classements"} → fiches sans les contenus (légères)
 *   get         {id}                         → fiche complète (HTML + Markdown)
 *   save        {company_id ou scope, title, ...} → crée ; avec {id} → met à jour
 *   upload_pdf  multipart {id, file}         → joint ou remplace le PDF
 *   remove_pdf  {id}                         → retire le PDF joint
 *   delete      {id}                         → supprime la fiche et son PDF
 *   download    ?action=download&id=         → renvoie le PDF (pas de JSON)
 *
 * Endpoint: api_company_external_analyses.php
 */

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');
header('Access-Control-Expose-Headers: Content-Disposition');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'config.php';
require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
AuthGuard::requireAuth();

define('EXTERNAL_ANALYSES_STORAGE_DIR', __DIR__ . '/storage/external_analyses');

class CompanyExternalAnalysesAPI {
    /** Taille maximale d'un contenu collé (HTML ou Markdown), en octets. */
    const MAX_CONTENT_BYTES = 8388608; // 8 Mo
    /** Taille maximale du PDF joint, en octets. */
    const MAX_PDF_BYTES = 31457280; // 30 Mo

    /** Portées sans entreprise : l'analyse concerne toute la cote. */
    const MARKET_SCOPES = ['classements'];

    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest() {
        // upload_pdf arrive en multipart/form-data, le reste en JSON.
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = $input['action'] ?? $_POST['action'] ?? $_GET['action'] ?? '';

        try {
            switch ($action) {
                case 'list':
                    return $this->listAnalyses($input);
                case 'get':
                    return $this->getAnalysis($input);
                case 'save':
                    return $this->saveAnalysis($input);
                case 'upload_pdf':
                    return $this->uploadPdf();
                case 'remove_pdf':
                    return $this->removePdf($input);
                case 'delete':
                    return $this->deleteAnalysis($input);
                case 'download':
                    $this->downloadPdf(); // termine par exit(), ne renvoie jamais de JSON
                    return null;
                default:
                    throw new Exception("Action non reconnue: $action");
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    /** Fiche sans les contenus : ce qu'il faut pour afficher l'historique. */
    private function summaryRow($row) {
        return [
            'id' => (int) $row['id'],
            'company_id' => $row['company_id'] !== null ? (int) $row['company_id'] : null,
            'scope' => $row['scope'],
            'title' => $row['title'],
            'analysis_date' => $row['analysis_date'],
            'source' => $row['source'],
            'period_start' => $row['period_start'],
            'period_end' => $row['period_end'],
            'summary' => $row['summary'],
            'has_html' => (int) $row['html_size'] > 0,
            'html_size' => (int) $row['html_size'],
            'has_markdown' => (int) $row['markdown_size'] > 0,
            'markdown_size' => (int) $row['markdown_size'],
            'has_pdf' => !empty($row['pdf_path']),
            'pdf_original_name' => $row['pdf_original_name'],
            'pdf_size' => $row['pdf_size'] !== null ? (int) $row['pdf_size'] : null,
            'created_at' => $row['created_at'],
            'updated_at' => $row['updated_at'],
        ];
    }

    private function selectSummary() {
        return "SELECT id, company_id, scope, title, analysis_date, source, period_start, period_end, summary,
                       COALESCE(LENGTH(html_content), 0) AS html_size,
                       COALESCE(LENGTH(markdown_content), 0) AS markdown_size,
                       pdf_path, pdf_original_name, pdf_size, created_at, updated_at
                FROM company_external_analyses";
    }

    /** À qui appartient la fiche : [scope, company_id] ; company_id est null pour une portée de marché. */
    private function owner($input) {
        $scope = trim((string) ($input['scope'] ?? ''));
        if ($scope !== '' && $scope !== 'entreprise') {
            if (!in_array($scope, self::MARKET_SCOPES, true)) {
                throw new Exception("Portée inconnue : $scope");
            }
            return [$scope, null];
        }
        $companyId = (int) ($input['company_id'] ?? 0);
        if (!$companyId) {
            throw new Exception("company_id requis");
        }
        return ['entreprise', $companyId];
    }

    private function listAnalyses($input) {
        list($scope, $companyId) = $this->owner($input);
        $where = $companyId !== null ? 'company_id = ?' : 'scope = ?';
        $value = $companyId !== null ? $companyId : $scope;
        $rows = $this->crud->executeCustomQuery(
            $this->selectSummary() . " WHERE $where ORDER BY analysis_date DESC, id DESC",
            [$value]
        ) ?: [];

        // with_content : l'export du dossier complet a besoin du Markdown de chaque analyse.
        $withContent = !empty($input['with_content']);
        $contents = [];
        if ($withContent && !empty($rows)) {
            $full = $this->crud->executeCustomQuery(
                "SELECT id, markdown_content FROM company_external_analyses WHERE $where",
                [$value]
            ) ?: [];
            foreach ($full as $row) {
                $contents[(int) $row['id']] = $row['markdown_content'];
            }
        }

        $data = [];
        foreach ($rows as $row) {
            $item = $this->summaryRow($row);
            if ($withContent) {
                $item['markdown_content'] = $contents[$item['id']] ?? null;
            }
            $data[] = $item;
        }
        return ['success' => true, 'data' => $data, 'count' => count($data)];
    }

    private function findOrFail($id) {
        $id = (int) $id;
        if (!$id) {
            throw new Exception("id requis");
        }
        $rows = $this->crud->executeCustomQuery("SELECT * FROM company_external_analyses WHERE id = ?", [$id]) ?: [];
        if (empty($rows)) {
            throw new Exception("Analyse introuvable");
        }
        return $rows[0];
    }

    private function getAnalysis($input) {
        $row = $this->findOrFail($input['id'] ?? 0);
        $summary = $this->crud->executeCustomQuery($this->selectSummary() . " WHERE id = ?", [(int) $row['id']]);
        $data = $this->summaryRow($summary[0]);
        $data['html_content'] = $row['html_content'];
        $data['markdown_content'] = $row['markdown_content'];
        return ['success' => true, 'data' => $data];
    }

    private function validDate($value, $label, $required) {
        $value = trim((string) ($value ?? ''));
        if ($value === '') {
            if ($required) {
                throw new Exception("$label requise");
            }
            return null;
        }
        $date = DateTime::createFromFormat('Y-m-d', $value);
        if (!$date || $date->format('Y-m-d') !== $value) {
            throw new Exception("$label invalide (format attendu : AAAA-MM-JJ)");
        }
        return $value;
    }

    private function content($value, $label) {
        if ($value === null) {
            return null;
        }
        $value = (string) $value;
        if (trim($value) === '') {
            return null;
        }
        if (strlen($value) > self::MAX_CONTENT_BYTES) {
            throw new Exception("$label trop volumineux (8 Mo au maximum)");
        }
        return $value;
    }

    private function saveAnalysis($input) {
        $id = (int) ($input['id'] ?? 0);
        $existing = $id ? $this->findOrFail($id) : null;

        // Une fiche existante garde son propriétaire, quoi que dise la requête.
        list($scope, $companyId) = $this->owner($existing ?: $input);
        if (!$existing && $companyId !== null) {
            $company = $this->crud->executeCustomQuery("SELECT id FROM companies WHERE id = ?", [$companyId]) ?: [];
            if (empty($company)) {
                throw new Exception("Entreprise non trouvée");
            }
        }

        $title = trim((string) ($input['title'] ?? ''));
        if ($title === '') {
            throw new Exception("Titre requis");
        }
        if (mb_strlen($title) > 255) {
            throw new Exception("Titre trop long (255 caractères au maximum)");
        }

        $analysisDate = $this->validDate($input['analysis_date'] ?? null, "Date de l'analyse", true);
        $periodStart = $this->validDate($input['period_start'] ?? null, 'Date de début de période', false);
        $periodEnd = $this->validDate($input['period_end'] ?? null, 'Date de fin de période', false);
        if ($periodStart !== null && $periodEnd !== null && $periodStart > $periodEnd) {
            throw new Exception("La période analysée commence après sa fin");
        }

        $source = trim((string) ($input['source'] ?? ''));
        $summary = trim((string) ($input['summary'] ?? ''));
        // En modification, un contenu absent de la requête est conservé ; envoyé vide, il est effacé.
        $html = ($existing && !array_key_exists('html_content', $input))
            ? $existing['html_content']
            : $this->content($input['html_content'] ?? null, 'Code HTML');
        $markdown = ($existing && !array_key_exists('markdown_content', $input))
            ? $existing['markdown_content']
            : $this->content($input['markdown_content'] ?? null, 'Texte Markdown');

        $params = [
            $title,
            $analysisDate,
            $source !== '' ? mb_substr($source, 0, 150) : null,
            $periodStart,
            $periodEnd,
            $summary !== '' ? $summary : null,
            $html,
            $markdown,
        ];

        $pdo = $this->crud->getPdo();
        if ($existing) {
            $stmt = $pdo->prepare(
                "UPDATE company_external_analyses
                 SET title = ?, analysis_date = ?, source = ?, period_start = ?, period_end = ?, summary = ?,
                     html_content = ?, markdown_content = ?
                 WHERE id = ?"
            );
            $params[] = $id;
            $stmt->execute($params);
        } else {
            $stmt = $pdo->prepare(
                "INSERT INTO company_external_analyses
                     (title, analysis_date, source, period_start, period_end, summary, html_content, markdown_content, company_id, scope)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            );
            $params[] = $companyId;
            $params[] = $scope;
            $stmt->execute($params);
            $id = (int) $pdo->lastInsertId();
        }

        return $this->getAnalysis(['id' => $id]);
    }

    private function deleteStoredPdf($row) {
        // Ne supprime qu'à l'intérieur du dossier de stockage, quoi que contienne la base.
        $path = $row['pdf_path'] ?? null;
        if (!$path) {
            return;
        }
        $real = realpath($path);
        $root = realpath(EXTERNAL_ANALYSES_STORAGE_DIR);
        if ($real && $root && strpos($real, $root . DIRECTORY_SEPARATOR) === 0 && is_file($real)) {
            @unlink($real);
        }
    }

    private function uploadPdf() {
        $row = $this->findOrFail($_POST['id'] ?? 0);

        if (empty($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
            $code = $_FILES['file']['error'] ?? null;
            if ($code === UPLOAD_ERR_INI_SIZE || $code === UPLOAD_ERR_FORM_SIZE) {
                throw new Exception("Fichier trop volumineux pour le serveur");
            }
            throw new Exception("Fichier PDF requis");
        }
        $originalName = $_FILES['file']['name'];
        if (strtolower(pathinfo($originalName, PATHINFO_EXTENSION)) !== 'pdf') {
            throw new Exception("Le fichier doit être un PDF");
        }
        if ($_FILES['file']['size'] > self::MAX_PDF_BYTES) {
            throw new Exception("PDF trop volumineux (30 Mo au maximum)");
        }
        // L'extension ne prouve rien : un vrai PDF commence par « %PDF- ».
        $handle = fopen($_FILES['file']['tmp_name'], 'rb');
        $head = $handle ? fread($handle, 5) : '';
        if ($handle) {
            fclose($handle);
        }
        if ($head !== '%PDF-') {
            throw new Exception("Ce fichier n'est pas un PDF valide");
        }

        if ($row['company_id'] !== null) {
            $company = $this->crud->executeCustomQuery("SELECT symbol FROM companies WHERE id = ?", [(int) $row['company_id']]) ?: [];
            $folder = $company[0]['symbol'] ?? 'inconnu';
        } else {
            // Minuscules : ne peut pas se confondre avec le symbole d'une entreprise.
            $folder = $row['scope'];
        }
        $dir = EXTERNAL_ANALYSES_STORAGE_DIR . '/' . preg_replace('/[^A-Za-z0-9_-]/', '_', $folder);
        if (!is_dir($dir) && !mkdir($dir, 0755, true)) {
            throw new Exception("Impossible de créer le dossier de stockage");
        }
        $safeName = preg_replace('/[^A-Za-z0-9._-]/', '_', $originalName);
        $localPath = $dir . '/' . (int) $row['id'] . '_' . time() . '_' . $safeName;
        if (!move_uploaded_file($_FILES['file']['tmp_name'], $localPath)) {
            throw new Exception("Échec de l'enregistrement du fichier envoyé");
        }

        $this->deleteStoredPdf($row);
        $stmt = $this->crud->getPdo()->prepare(
            "UPDATE company_external_analyses SET pdf_path = ?, pdf_original_name = ?, pdf_size = ? WHERE id = ?"
        );
        $stmt->execute([$localPath, mb_substr($originalName, 0, 255), filesize($localPath), (int) $row['id']]);

        return $this->getAnalysis(['id' => (int) $row['id']]);
    }

    private function removePdf($input) {
        $row = $this->findOrFail($input['id'] ?? 0);
        $this->deleteStoredPdf($row);
        $stmt = $this->crud->getPdo()->prepare(
            "UPDATE company_external_analyses SET pdf_path = NULL, pdf_original_name = NULL, pdf_size = NULL WHERE id = ?"
        );
        $stmt->execute([(int) $row['id']]);
        return $this->getAnalysis(['id' => (int) $row['id']]);
    }

    private function deleteAnalysis($input) {
        $row = $this->findOrFail($input['id'] ?? 0);
        $this->deleteStoredPdf($row);
        $stmt = $this->crud->getPdo()->prepare("DELETE FROM company_external_analyses WHERE id = ?");
        $stmt->execute([(int) $row['id']]);
        return ['success' => true, 'data' => ['id' => (int) $row['id']]];
    }

    private function downloadPdf() {
        $id = (int) ($_GET['id'] ?? 0);
        $rows = $id ? ($this->crud->executeCustomQuery("SELECT * FROM company_external_analyses WHERE id = ?", [$id]) ?: []) : [];
        $path = $rows[0]['pdf_path'] ?? null;
        if (!$path || !is_file($path)) {
            http_response_code(404);
            header('Content-Type: application/json');
            echo json_encode(['success' => false, 'message' => 'Aucun PDF joint à cette analyse'], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $name = preg_replace('/[^A-Za-z0-9._-]/', '_', $rows[0]['pdf_original_name'] ?: 'analyse.pdf');
        header('Content-Type: application/pdf');
        header('Content-Disposition: inline; filename="' . $name . '"');
        header('Content-Length: ' . filesize($path));
        readfile($path);
        exit;
    }
}

// Exécution
$api = new CompanyExternalAnalysesAPI();
$response = $api->handleRequest();
if ($response !== null) {
    header('Content-Type: application/json');
    echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
}
