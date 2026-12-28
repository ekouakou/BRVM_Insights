<?php
/**
 * API des étiquettes d'entreprise (company_tags, company_tag_links —
 * migration 045).
 *
 * Une étiquette dit comment étudier une société : cyclique, défensive,
 * valeur de rendement, banque, peu liquide… Le catalogue fourni
 * (is_system = 1) a un guide d'étude côté application, retrouvé par le code
 * de l'étiquette. L'utilisateur peut créer ses propres étiquettes.
 *
 * Actions :
 *   overview    {}                              → {tags[], links[], exclusions[]} : tout le classement (léger : ~50 sociétés)
 *   set         {company_id, tag_id, note?}     → pose l'étiquette à la main (ou met à jour sa note)
 *   unset       {company_id, tag_id}            → la retire ; si une règle la pose, on s'en souvient pour ne pas la reposer
 *   reset       {company_id, tag_id}            → oublie le choix manuel et rend l'étiquette à sa règle automatique
 *   recompute   {}                              → recalcule les étiquettes automatiques (aussi fait chaque jour par le cron)
 *   tag_save    {label, description?, id?}      → crée une étiquette personnelle, ou la modifie
 *   tag_delete  {id}                            → supprime une étiquette personnelle et ses classements
 *
 * Endpoint: api_company_tags.php
 */

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

require_once 'config.php';
require_once 'class/DbConnect.php';
require_once 'class/DynamiqueCrud.php';
require_once 'class/AuthGuard.php';
require_once 'class/CompanyTagService.php';
AuthGuard::requireAuth();

class CompanyTagsAPI {
    const MAX_LABEL = 80;
    const MAX_TEXT = 500;

    private $crud;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
    }

    public function handleRequest() {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = $input['action'] ?? '';

        try {
            switch ($action) {
                case 'overview':
                    return $this->overview();
                case 'set':
                    return $this->setTag($input);
                case 'unset':
                    return $this->unsetTag($input);
                case 'reset':
                    return $this->resetTag($input);
                case 'recompute':
                    return $this->recompute();
                case 'tag_save':
                    return $this->saveTag($input);
                case 'tag_delete':
                    return $this->deleteTag($input);
                default:
                    throw new Exception("Action non reconnue: $action");
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function overview() {
        $tags = $this->crud->executeCustomQuery(
            "SELECT t.id, t.code, t.label, t.family, t.description, t.is_system,
                    (SELECT COUNT(*) FROM company_tag_links l WHERE l.tag_id = t.id AND l.excluded = 0) AS company_count
             FROM company_tags t ORDER BY t.sort_order, t.label"
        ) ?: [];
        $links = $this->crud->executeCustomQuery(
            "SELECT l.company_id, c.symbol, c.name AS company_name, l.tag_id, l.note, l.source, l.created_at
             FROM company_tag_links l
             JOIN companies c ON c.id = l.company_id
             JOIN company_tags t ON t.id = l.tag_id
             WHERE l.excluded = 0
             ORDER BY c.symbol, t.sort_order, t.label"
        ) ?: [];
        $exclusions = $this->crud->executeCustomQuery("SELECT company_id, tag_id FROM company_tag_links WHERE excluded = 1") ?: [];

        $data = ['tags' => [], 'links' => [], 'exclusions' => []];
        foreach ($exclusions as $row) {
            $data['exclusions'][] = ['company_id' => (int) $row['company_id'], 'tag_id' => (int) $row['tag_id']];
        }
        foreach ($tags as $row) {
            $data['tags'][] = [
                'id' => (int) $row['id'],
                'code' => $row['code'],
                'label' => $row['label'],
                'family' => $row['family'],
                'description' => $row['description'],
                'is_system' => (int) $row['is_system'] === 1,
                // Règle qui pose et retire cette étiquette toute seule ; null = étiquette purement manuelle.
                'auto_rule' => CompanyTagRules::DESCRIPTIONS[$row['code']] ?? null,
                'company_count' => (int) $row['company_count'],
            ];
        }
        foreach ($links as $row) {
            $data['links'][] = [
                'company_id' => (int) $row['company_id'],
                'symbol' => $row['symbol'],
                'company_name' => $row['company_name'],
                'tag_id' => (int) $row['tag_id'],
                'note' => $row['note'],
                'source' => $row['source'],
                'created_at' => $row['created_at'],
            ];
        }
        return ['success' => true, 'data' => $data];
    }

    /** Texte libre nettoyé et borné ; null quand il est vide. */
    private function cleanText($value, $max, $label) {
        $value = trim((string) ($value ?? ''));
        if ($value === '') {
            return null;
        }
        if (mb_strlen($value) > $max) {
            throw new Exception("$label : $max caractères au plus");
        }
        return $value;
    }

    private function requireRow($table, $id, $message) {
        $id = (int) $id;
        $rows = $id ? ($this->crud->executeCustomQuery("SELECT * FROM $table WHERE id = ?", [$id]) ?: []) : [];
        if (empty($rows)) {
            throw new Exception($message);
        }
        return $rows[0];
    }

    private function setTag($input) {
        $company = $this->requireRow('companies', $input['company_id'] ?? 0, "Entreprise introuvable");
        $tag = $this->requireRow('company_tags', $input['tag_id'] ?? 0, "Étiquette introuvable");
        $note = $this->cleanText($input['note'] ?? null, self::MAX_TEXT, 'Note');

        // Poser à la main une étiquette déjà posée automatiquement la fait passer en « manuel » :
        // l'utilisateur vient de la confirmer.
        $stmt = $this->crud->getPdo()->prepare(
            "INSERT INTO company_tag_links (company_id, tag_id, note, source) VALUES (?, ?, ?, 'manuel')
             ON DUPLICATE KEY UPDATE note = VALUES(note), source = 'manuel', excluded = 0"
        );
        $stmt->execute([(int) $company['id'], (int) $tag['id'], $note]);
        return ['success' => true, 'message' => "Étiquette « {$tag['label']} » posée sur {$company['symbol']}"];
    }

    private function unsetTag($input) {
        $companyId = (int) ($input['company_id'] ?? 0);
        $tagId = (int) ($input['tag_id'] ?? 0);
        if (!$companyId || !$tagId) {
            throw new Exception("company_id et tag_id requis");
        }
        $tag = $this->requireRow('company_tags', $tagId, "Étiquette introuvable");
        $pdo = $this->crud->getPdo();
        if (isset(CompanyTagRules::DESCRIPTIONS[$tag['code']])) {
            // Une règle pose cette étiquette : on retient le refus, sinon le prochain recalcul la reposerait.
            $this->requireRow('companies', $companyId, "Entreprise introuvable");
            $pdo->prepare(
                "INSERT INTO company_tag_links (company_id, tag_id, note, source, excluded) VALUES (?, ?, NULL, 'manuel', 1)
                 ON DUPLICATE KEY UPDATE source = 'manuel', excluded = 1"
            )->execute([$companyId, $tagId]);
            return ['success' => true, 'message' => "Étiquette retirée. Le recalcul automatique ne la reposera pas."];
        }
        $stmt = $pdo->prepare("DELETE FROM company_tag_links WHERE company_id = ? AND tag_id = ?");
        $stmt->execute([$companyId, $tagId]);
        return ['success' => true, 'message' => $stmt->rowCount() ? "Étiquette retirée" : "Cette étiquette n'était pas posée"];
    }

    /** Oublie le choix manuel (étiquette posée ou refusée à la main) : la règle décide de nouveau. */
    private function resetTag($input) {
        $companyId = (int) ($input['company_id'] ?? 0);
        $tag = $this->requireRow('company_tags', $input['tag_id'] ?? 0, "Étiquette introuvable");
        if (!$companyId) {
            throw new Exception("company_id requis");
        }
        if (!isset(CompanyTagRules::DESCRIPTIONS[$tag['code']])) {
            throw new Exception("Cette étiquette n'a pas de règle automatique");
        }
        $this->crud->getPdo()->prepare("DELETE FROM company_tag_links WHERE company_id = ? AND tag_id = ? AND source = 'manuel'")
            ->execute([$companyId, (int) $tag['id']]);
        (new CompanyTagService($this->crud))->recompute();
        return ['success' => true, 'message' => "« {$tag['label']} » suit de nouveau sa règle automatique"];
    }

    private function recompute() {
        $summary = (new CompanyTagService($this->crud))->recompute();
        $message = "{$summary['added']} étiquette(s) posée(s), {$summary['removed']} retirée(s), {$summary['updated']} mise(s) à jour";
        return ['success' => true, 'data' => $summary, 'message' => $message];
    }

    /** Code technique d'une étiquette personnelle : « Suivi 2027 ! » → « perso_suivi_2027 ». */
    private function codeFromLabel($label) {
        $ascii = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $label);
        $slug = trim(preg_replace('/[^a-z0-9]+/', '_', strtolower($ascii !== false ? $ascii : $label)), '_');
        return 'perso_' . substr($slug !== '' ? $slug : 'etiquette', 0, 30);
    }

    private function saveTag($input) {
        $label = $this->cleanText($input['label'] ?? null, self::MAX_LABEL, 'Nom');
        if ($label === null) {
            throw new Exception("Nom de l'étiquette requis");
        }
        $description = $this->cleanText($input['description'] ?? null, self::MAX_TEXT, 'Description');
        $pdo = $this->crud->getPdo();

        if (!empty($input['id'])) {
            $tag = $this->requireRow('company_tags', $input['id'], "Étiquette introuvable");
            if ((int) $tag['is_system'] === 1) {
                throw new Exception("Les étiquettes du catalogue ne se modifient pas : leur guide d'étude en dépend");
            }
            $pdo->prepare("UPDATE company_tags SET label = ?, description = ? WHERE id = ?")->execute([$label, $description, (int) $tag['id']]);
            return ['success' => true, 'data' => ['id' => (int) $tag['id']], 'message' => "Étiquette modifiée"];
        }

        $same = $this->crud->executeCustomQuery("SELECT id FROM company_tags WHERE LOWER(label) = LOWER(?)", [$label]) ?: [];
        if (!empty($same)) {
            throw new Exception("Une étiquette porte déjà ce nom");
        }
        // Deux noms différents peuvent donner le même code (« Suivi ! » et « Suivi ? ») : on numérote.
        $base = $this->codeFromLabel($label);
        $code = $base;
        for ($i = 2; !empty($this->crud->executeCustomQuery("SELECT id FROM company_tags WHERE code = ?", [$code])); $i++) {
            $code = $base . '_' . $i;
        }
        $pdo->prepare("INSERT INTO company_tags (code, label, family, description, is_system, sort_order) VALUES (?, ?, 'perso', ?, 0, 900)")
            ->execute([$code, $label, $description]);
        return ['success' => true, 'data' => ['id' => (int) $pdo->lastInsertId(), 'code' => $code], 'message' => "Étiquette « $label » créée"];
    }

    private function deleteTag($input) {
        $tag = $this->requireRow('company_tags', $input['id'] ?? 0, "Étiquette introuvable");
        if ((int) $tag['is_system'] === 1) {
            throw new Exception("Les étiquettes du catalogue ne se suppriment pas. Retire-la simplement des sociétés concernées.");
        }
        // Les classements partent avec elle (clé étrangère ON DELETE CASCADE).
        $this->crud->getPdo()->prepare("DELETE FROM company_tags WHERE id = ?")->execute([(int) $tag['id']]);
        return ['success' => true, 'message' => "Étiquette « {$tag['label']} » supprimée"];
    }
}

// Exécution
$api = new CompanyTagsAPI();
$response = $api->handleRequest();
header('Content-Type: application/json');
echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
