<?php
/**
 * API de l'historique des lignes comptables (account_lines,
 * account_line_values — migration 049).
 *
 * Les rapports donnent chaque ligne pour la période N et pour la même
 * période N-1. On les garde toutes, sous le nom que la société leur donne,
 * pour les comparer d'une année sur l'autre.
 *
 * Les montants sont stockés en francs CFA : la grille est saisie dans l'unité
 * du rapport (millions, milliers…) et convertie à l'enregistrement. Les
 * pourcentages et les nombres sont stockés tels quels.
 *
 * Actions :
 *   history      {company_id}                          → {lines[], periods[], reports[]} : toutes les lignes, leurs valeurs et les rapports d'où elles viennent,
 *                                                         complétées par les chiffres des Fondamentaux (source « fondamentaux », jamais recopiés en base)
 *   reports      {company_id}                          → rapports de la société dont le texte est disponible
 *   extract      {report_id}                           → proposition de grille lue dans le rapport (rien n'est enregistré)
 *   save_table   {company_id, unit_multiplier, periods[], rows[{label, section, value_kind, values[]}], source_report_id?}
 *   value_save   {line_id, period_end_date, value}     → corrige une case ; value null l'efface
 *                {company_id, label, period_end_date, value} → même chose pour une ligne reprise des Fondamentaux : elle est
 *                                                         enregistrée ici, Fondamentaux ne change pas ; value null rend la valeur d'origine
 *   line_update  {line_id, label, section, value_kind} → renomme ; si le nom existe déjà, les deux lignes sont fusionnées
 *   line_delete  {line_id}                             → supprime la ligne et tout son historique
 *
 * Endpoint: api_account_lines.php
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
require_once 'class/AccountTableExtractor.php';
require_once 'class/AccountHistoryReader.php';
AuthGuard::requireAuth();

class AccountLinesAPI {
    const SECTIONS = ['resultat', 'bilan', 'flux', 'ratios', 'autre'];
    const KINDS = ['montant', 'pourcentage', 'nombre'];
    const UNITS = [1, 1000, 1000000, 1000000000];
    const MAX_LABEL = 200;
    const MAX_ROWS = 500;
    const MAX_PERIODS = 12;

    private $crud;
    private $reader;

    public function __construct() {
        $this->crud = new DynamiqueCrud();
        $this->reader = new AccountHistoryReader($this->crud);
    }

    public function handleRequest() {
        $input = json_decode(file_get_contents('php://input'), true) ?: [];
        $action = $input['action'] ?? '';

        try {
            switch ($action) {
                case 'history':
                    return $this->history($input);
                case 'reports':
                    return $this->reports($input);
                case 'extract':
                    return $this->extract($input);
                case 'save_table':
                    return $this->saveTable($input);
                case 'value_save':
                    return $this->saveValue($input);
                case 'line_update':
                    return $this->updateLine($input);
                case 'line_delete':
                    return $this->deleteLine($input);
                default:
                    throw new Exception("Action non reconnue: $action");
            }
        } catch (Exception $e) {
            http_response_code(500);
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function history($input) {
        $companyId = $this->companyId($input);
        $lines = $this->reader->lines([$companyId])[$companyId] ?? [];
        $periods = [];
        $reportIds = [];
        foreach ($lines as $line) {
            foreach ($line['values'] as $value) {
                $periods[$value['period_end_date']] = true;
                $reportIds[(int) ($value['source_report_id'] ?? $value['reference_report_id'] ?? 0)] = true;
            }
        }
        ksort($periods);
        unset($reportIds[0]);
        $reports = !$reportIds ? [] : ($this->crud->executeCustomQuery(
            'SELECT id, title, report_type, publish_date FROM company_reports WHERE id IN (' . implode(',', array_keys($reportIds)) . ') ORDER BY publish_date, id'
        ) ?: []);
        foreach ($reports as &$report) {
            $report['id'] = (int) $report['id'];
        }
        unset($report);

        return ['success' => true, 'data' => ['lines' => $lines, 'periods' => array_keys($periods), 'reports' => $reports]];
    }

    private function fundamentalLines(int $companyId): array {
        return $this->reader->fundamentalLines([$companyId])[$companyId] ?? [];
    }

    private function reports($input) {
        $companyId = $this->companyId($input);
        $rows = $this->crud->executeCustomQuery(
            "SELECT r.id, r.title, r.report_type, r.publish_date,
                    (SELECT COUNT(DISTINCT v.line_id) FROM account_line_values v WHERE v.source_report_id = r.id) AS saved_lines
             FROM company_reports r
             JOIN company_report_contents c ON c.report_id = r.id
             WHERE r.company_id = ? AND c.char_count > 200
             ORDER BY r.publish_date DESC, r.id DESC",
            [$companyId]
        ) ?: [];
        foreach ($rows as &$row) {
            $row['id'] = (int) $row['id'];
            $row['saved_lines'] = (int) $row['saved_lines'];
        }
        unset($row);
        return ['success' => true, 'data' => $rows];
    }

    private function extract($input) {
        $reportId = (int) ($input['report_id'] ?? 0);
        $rows = $this->crud->executeCustomQuery(
            "SELECT r.title, r.report_type, c.extracted_text
             FROM company_reports r JOIN company_report_contents c ON c.report_id = r.id WHERE r.id = ?",
            [$reportId]
        );
        if (!$rows || trim((string) $rows[0]['extracted_text']) === '') {
            throw new Exception("Le texte de ce rapport n'est pas disponible : saisis les lignes à la main.");
        }
        $proposal = AccountTableExtractor::extract(
            $rows[0]['extracted_text'],
            AccountTableExtractor::defaultMonthDay((string) $rows[0]['title'], (string) $rows[0]['report_type'])
        );
        // La grille attend une valeur par période, dans l'ordre des périodes.
        foreach ($proposal['rows'] as &$row) {
            $cells = [];
            foreach ($proposal['periods'] as $period) {
                $cells[] = $row['values'][$period] ?? null;
            }
            $row['values'] = $cells;
        }
        unset($row);
        return ['success' => true, 'data' => $proposal];
    }

    private function saveTable($input) {
        $companyId = $this->companyId($input);
        $unit = (int) ($input['unit_multiplier'] ?? 1);
        if (!in_array($unit, self::UNITS, true)) {
            throw new Exception('Unité inconnue.');
        }
        $periods = is_array($input['periods'] ?? null) ? array_values($input['periods']) : [];
        if (!$periods || count($periods) > self::MAX_PERIODS) {
            throw new Exception('Indique entre 1 et ' . self::MAX_PERIODS . ' périodes.');
        }
        foreach ($periods as $period) {
            $this->assertDate($period);
        }
        if (count(array_unique($periods)) !== count($periods)) {
            throw new Exception('Deux colonnes portent la même date de fin de période.');
        }
        $rows = is_array($input['rows'] ?? null) ? $input['rows'] : [];
        if (!$rows || count($rows) > self::MAX_ROWS) {
            throw new Exception('La grille est vide ou trop longue.');
        }
        $reportId = (int) ($input['source_report_id'] ?? 0);
        if ($reportId > 0 && !$this->crud->executeCustomQuery('SELECT id FROM company_reports WHERE id = ? AND company_id = ?', [$reportId, $companyId])) {
            throw new Exception("Ce rapport n'appartient pas à cette société.");
        }

        $pdo = $this->crud->getPdo();
        $pdo->beginTransaction();
        try {
            $order = (int) $pdo->query('SELECT COALESCE(MAX(sort_order), 0) FROM account_lines WHERE company_id = ' . $companyId)->fetchColumn();
            $find = $pdo->prepare('SELECT id FROM account_lines WHERE company_id = ? AND label_key = ?');
            $create = $pdo->prepare('INSERT INTO account_lines (company_id, label, label_key, section, value_kind, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
            $write = $pdo->prepare(
                'INSERT INTO account_line_values (line_id, period_end_date, value, source, source_report_id) VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE value = VALUES(value), source = VALUES(source), source_report_id = VALUES(source_report_id)'
            );
            $lineCount = 0;
            $created = 0;
            $valueCount = 0;
            foreach ($rows as $row) {
                $label = $this->label($row['label'] ?? '');
                $cells = is_array($row['values'] ?? null) ? array_values($row['values']) : [];
                $filled = [];
                foreach ($periods as $i => $period) {
                    if (isset($cells[$i]) && $cells[$i] !== '' && is_numeric($cells[$i])) {
                        $filled[$period] = (float) $cells[$i];
                    }
                }
                // Ligne sans libellé ou sans aucun chiffre : rien à garder.
                if ($label === '' || !$filled) {
                    continue;
                }
                $key = AccountTableExtractor::key($label);
                if ($key === '') {
                    continue;
                }
                $section = in_array($row['section'] ?? '', self::SECTIONS, true) ? $row['section'] : 'autre';
                $kind = in_array($row['value_kind'] ?? '', self::KINDS, true) ? $row['value_kind'] : 'montant';
                $find->execute([$companyId, $key]);
                $lineId = (int) $find->fetchColumn();
                if (!$lineId) {
                    $create->execute([$companyId, $label, $key, $section, $kind, ++$order]);
                    $lineId = (int) $pdo->lastInsertId();
                    $created++;
                } else {
                    // La ligne existe : son type de valeur fait foi, sinon deux rapports mélangeraient des francs et des pourcentages.
                    $existing = $pdo->query('SELECT value_kind FROM account_lines WHERE id = ' . $lineId)->fetchColumn();
                    $kind = $existing ?: $kind;
                }
                foreach ($filled as $period => $value) {
                    $write->execute([$lineId, $period, $kind === 'montant' ? $value * $unit : $value, $reportId > 0 ? 'rapport' : 'manuel', $reportId > 0 ? $reportId : null]);
                    $valueCount++;
                }
                $lineCount++;
            }
            if ($lineCount === 0) {
                throw new Exception('Aucune ligne à enregistrer : il faut un libellé et au moins un chiffre.');
            }
            $pdo->commit();
        } catch (Exception $e) {
            $pdo->rollBack();
            throw $e;
        }
        return ['success' => true, 'data' => ['lines' => $lineCount, 'created' => $created, 'values' => $valueCount]];
    }

    private function saveValue($input) {
        $period = (string) ($input['period_end_date'] ?? '');
        $this->assertDate($period);
        $value = $input['value'] ?? null;
        $clear = $value === null || $value === '';
        if (!$clear && !is_numeric($value)) {
            throw new Exception("La valeur n'est pas un nombre.");
        }
        $line = (int) ($input['line_id'] ?? 0) > 0 ? $this->line($input) : $this->borrowedLine($input);
        if ($clear) {
            $this->crud->executeCustomQuery('DELETE FROM account_line_values WHERE line_id = ? AND period_end_date = ?', [$line['id'], $period]);
            // Plus aucune valeur propre : la ligne redevient une simple reprise des Fondamentaux.
            $left = $this->crud->executeCustomQuery('SELECT id FROM account_line_values WHERE line_id = ? LIMIT 1', [$line['id']]);
            if (!$left && FundamentalAccountLines::find($this->fundamentalLines($line['company_id']), $line['label'])) {
                $this->crud->executeCustomQuery('DELETE FROM account_lines WHERE id = ?', [$line['id']]);
            }
            return ['success' => true, 'data' => ['deleted' => true]];
        }
        $this->crud->executeCustomQuery(
            "INSERT INTO account_line_values (line_id, period_end_date, value, source, source_report_id) VALUES (?, ?, ?, 'manuel', NULL)
             ON DUPLICATE KEY UPDATE value = VALUES(value), source = 'manuel', source_report_id = NULL",
            [$line['id'], $period, (float) $value]
        );
        return ['success' => true, 'data' => ['deleted' => false]];
    }

    private function updateLine($input) {
        $line = $this->line($input);
        $label = $this->label($input['label'] ?? '');
        $key = AccountTableExtractor::key($label);
        if ($label === '' || $key === '') {
            throw new Exception('Le libellé est vide.');
        }
        $section = in_array($input['section'] ?? '', self::SECTIONS, true) ? $input['section'] : $line['section'];
        $kind = in_array($input['value_kind'] ?? '', self::KINDS, true) ? $input['value_kind'] : $line['value_kind'];

        $other = $this->crud->executeCustomQuery(
            'SELECT id FROM account_lines WHERE company_id = ? AND label_key = ? AND id <> ?',
            [$line['company_id'], $key, $line['id']]
        );
        if (!$other) {
            $this->crud->executeCustomQuery(
                'UPDATE account_lines SET label = ?, label_key = ?, section = ?, value_kind = ? WHERE id = ?',
                [$label, $key, $section, $kind, $line['id']]
            );
            return ['success' => true, 'data' => ['merged' => false]];
        }

        // Même nom qu'une autre ligne : c'est la même ligne publiée sous deux libellés. On réunit les deux historiques ;
        // quand les deux ont une valeur à la même date, celle de la ligne d'arrivée est gardée.
        $target = (int) $other[0]['id'];
        $pdo = $this->crud->getPdo();
        $pdo->beginTransaction();
        try {
            $pdo->prepare('UPDATE IGNORE account_line_values SET line_id = ? WHERE line_id = ?')->execute([$target, $line['id']]);
            $pdo->prepare('DELETE FROM account_lines WHERE id = ?')->execute([$line['id']]);
            $pdo->commit();
        } catch (Exception $e) {
            $pdo->rollBack();
            throw $e;
        }
        return ['success' => true, 'data' => ['merged' => true, 'line_id' => $target]];
    }

    private function deleteLine($input) {
        $line = $this->line($input);
        $this->crud->executeCustomQuery('DELETE FROM account_lines WHERE id = ?', [$line['id']]);
        return ['success' => true, 'data' => ['deleted' => true]];
    }

    // ----------------------------------------------------------------- //

    private function companyId($input) {
        $companyId = (int) ($input['company_id'] ?? 0);
        if ($companyId <= 0 || !$this->crud->executeCustomQuery('SELECT id FROM companies WHERE id = ?', [$companyId])) {
            throw new Exception('Société inconnue.');
        }
        return $companyId;
    }

    private function line($input) {
        $rows = $this->crud->executeCustomQuery('SELECT id, company_id, label, section, value_kind FROM account_lines WHERE id = ?', [(int) ($input['line_id'] ?? 0)]);
        if (!$rows) {
            throw new Exception('Ligne inconnue.');
        }
        $rows[0]['id'] = (int) $rows[0]['id'];
        $rows[0]['company_id'] = (int) $rows[0]['company_id'];
        return $rows[0];
    }

    /** Enregistre une ligne jusque-là reprise des Fondamentaux, pour pouvoir y modifier une valeur. */
    private function borrowedLine($input) {
        $companyId = $this->companyId($input);
        $line = FundamentalAccountLines::find($this->fundamentalLines($companyId), $this->label($input['label'] ?? ''));
        if (!$line) {
            throw new Exception('Ligne inconnue.');
        }
        // La ligne a pu être créée entre-temps (deux cases modifiées de suite) : la clé unique évite le doublon.
        $pdo = $this->crud->getPdo();
        $pdo->prepare(
            'INSERT INTO account_lines (company_id, label, label_key, section, value_kind, sort_order)
             SELECT ?, ?, ?, ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM account_lines WHERE company_id = ?
             ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(account_lines.id)'
        )->execute([$companyId, $line['label'], AccountTableExtractor::key($line['label']), $line['section'], $line['value_kind'], $companyId]);
        return $this->line(['line_id' => (int) $pdo->lastInsertId()]);
    }

    private function label($value) {
        return mb_substr(trim(preg_replace('/\s+/u', ' ', (string) $value)), 0, self::MAX_LABEL, 'UTF-8');
    }

    private function assertDate($value) {
        $date = is_string($value) ? DateTime::createFromFormat('Y-m-d', $value) : false;
        if (!$date || $date->format('Y-m-d') !== $value || $value < '1990-01-01' || $value > date('Y-m-d', strtotime('+1 year'))) {
            throw new Exception('Date de fin de période invalide : ' . (is_string($value) ? $value : ''));
        }
    }
}

$api = new AccountLinesAPI();
$response = $api->handleRequest();
header('Content-Type: application/json');
echo json_encode($response, JSON_UNESCAPED_UNICODE);
