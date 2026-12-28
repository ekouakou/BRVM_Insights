<?php
/**
 * Complète les analyses de rapports faites avant l'ajout de deux champs à la
 * consigne d'extraction : la trésorerie passive (bank_overdrafts) et la
 * capacité d'autofinancement (cash_flow_before_working_capital).
 *
 * Ne relance PAS l'analyse complète : une nouvelle analyse passerait devant
 * une correction manuelle (unité, chiffres repris à la main) et la ferait
 * perdre. Ici, une question courte est posée à l'IA sur le texte du rapport,
 * et seuls les deux champs sont ajoutés à l'analyse retenue de chaque rapport
 * (la plus récente), sans toucher au reste.
 *
 * L'IA rend parfois les montants dans l'unité du document (milliers,
 * millions) alors que l'analyse enregistrée est en francs : l'unité est
 * déduite en comparant des montants que les deux connaissent (trésorerie,
 * total du bilan, chiffre d'affaires...). Sans accord sur l'unité, rien n'est
 * écrit et le rapport est marqué pour ne pas être redemandé à chaque passage.
 */
class ReportFieldBackfillService {
    const FIELDS = ['bank_overdrafts', 'cash_flow_before_working_capital'];
    /** Montants servant à retrouver l'unité de la réponse. */
    const REFERENCES = ['cash_position', 'total_assets', 'revenue', 'total_equity', 'net_income', 'operating_cash_flow'];
    const FACTORS = [1.0, 1000.0, 1000000.0, 0.001, 0.000001];
    /** Clé posée dans details.backfills une fois le rapport traité. */
    const MARK = 'net_debt_fields';
    const MAX_REPORT_CHARS = 500000;
    const MODEL = 'gemini-flash-lite-latest';

    private $crud;
    private $client;

    public function __construct($crud, ?AiClientInterface $client = null) {
        $this->crud = $crud;
        $this->client = $client;
    }

    /** L'analyse retenue de chaque rapport (la plus récente réussie) à qui les champs manquent encore. */
    public function pending(): array {
        $rows = $this->crud->executeCustomQuery(
            "SELECT a.id, a.report_id, a.company_id, a.details
             FROM company_report_analyses a
             INNER JOIN (SELECT report_id, MAX(id) AS id FROM company_report_analyses WHERE status = 'success' GROUP BY report_id) latest ON latest.id = a.id
             ORDER BY a.id DESC"
        ) ?: [];
        return array_values(array_filter($rows, function ($row) {
            return self::needsBackfill(json_decode($row['details'] ?? 'null', true));
        }));
    }

    public static function needsBackfill($details): bool {
        if (!is_array($details) || !is_array($details['key_financials'] ?? null)) {
            return false;
        }
        if (isset($details['backfills'][self::MARK])) {
            return false;
        }
        foreach (self::FIELDS as $field) {
            if (!array_key_exists($field, $details['key_financials'])) {
                return true;
            }
        }
        return false;
    }

    /**
     * Traite au plus $limit rapports. Une erreur de l'IA (réseau, quota) ne
     * marque pas le rapport : il sera repris au passage suivant.
     *
     * @return array{done:int, unknown_unit:int, no_text:int, failed:int, remaining:int}
     */
    public function run(int $limit, ?callable $log = null): array {
        $pending = $this->pending();
        $stats = ['done' => 0, 'unknown_unit' => 0, 'no_text' => 0, 'failed' => 0, 'remaining' => count($pending)];
        foreach (array_slice($pending, 0, $limit) as $row) {
            $details = json_decode($row['details'], true);
            $text = $this->reportText((int) $row['report_id']);
            if ($text === null) {
                $status = 'no_text';
                $details = self::mark($details, 'sans_texte');
            } else {
                $client = $this->client ?: ($this->client = new GeminiClient());
                $answer = // Les rapports annuels complets dépassent la minute accordée par défaut.
                $answer = $client->generateContent(self::prompt($text), self::MODEL, null, ['timeout_seconds' => 240]);
                if (empty($answer['success']) || !is_array($answer['data'] ?? null)) {
                    $stats['failed']++;
                    if ($log) {
                        $log("rapport #{$row['report_id']} : " . ($answer['error'] ?? 'réponse illisible'));
                    }
                    continue;
                }
                list($details, $status) = self::merge($details, $answer['data']);
            }
            $this->crud->executeCustomQuery("UPDATE company_report_analyses SET details = ? WHERE id = ?", [json_encode($details, JSON_UNESCAPED_UNICODE), (int) $row['id']]);
            $stats[$status]++;
            $stats['remaining']--;
            if ($log) {
                $kf = $details['key_financials'];
                $log("rapport #{$row['report_id']} (analyse #{$row['id']}) : $status"
                    . ($status === 'done' ? ' — trésorerie passive ' . json_encode($kf['bank_overdrafts']) . ', capacité d\'autofinancement ' . json_encode($kf['cash_flow_before_working_capital']) : ''));
            }
        }
        return $stats;
    }

    /**
     * Ajoute les deux champs aux chiffres enregistrés, ramenés à leur unité.
     * @return array{0:array, 1:string} détails mis à jour, puis 'done' ou 'unknown_unit'
     */
    public static function merge(array $details, array $fresh): array {
        $values = [];
        foreach (self::FIELDS as $field) {
            $values[$field] = is_numeric($fresh[$field] ?? null) ? (float) $fresh[$field] : null;
        }
        $factor = 1.0;
        if (array_filter($values, function ($v) { return $v !== null && $v != 0; })) {
            $factor = self::unitFactor($details['key_financials'], $fresh);
            if ($factor === null) {
                return [self::mark($details, 'unite_inconnue'), 'unknown_unit'];
            }
        }
        foreach ($values as $field => $value) {
            // Une valeur déjà saisie à la main n'est jamais écrasée.
            if (!array_key_exists($field, $details['key_financials'])) {
                $details['key_financials'][$field] = $value === null ? null : round($value * $factor, 2);
            }
        }
        return [self::mark($details, 'fait'), 'done'];
    }

    /** Par combien multiplier la réponse pour retrouver l'unité de l'analyse enregistrée ; null si les montants communs ne s'accordent pas. */
    public static function unitFactor(array $stored, array $fresh): ?float {
        $votes = [];
        foreach (self::REFERENCES as $field) {
            $a = $stored[$field] ?? null;
            $b = $fresh[$field] ?? null;
            if (!is_numeric($a) || !is_numeric($b) || (float) $a == 0 || (float) $b == 0) {
                continue;
            }
            $ratio = (float) $a / (float) $b;
            foreach (self::FACTORS as $factor) {
                if (abs($ratio / $factor - 1) < 0.02) {
                    $key = (string) $factor;
                    $votes[$key] = ($votes[$key] ?? 0) + 1;
                }
            }
        }
        if (!$votes) {
            return null;
        }
        arsort($votes);
        $counts = array_values($votes);
        // Deux unités à égalité : on ne tranche pas.
        if (isset($counts[1]) && $counts[1] === $counts[0]) {
            return null;
        }
        return (float) array_keys($votes)[0];
    }

    private static function mark(array $details, string $status): array {
        $details['backfills'][self::MARK] = ['status' => $status, 'date' => date('Y-m-d')];
        return $details;
    }

    private function reportText(int $reportId): ?string {
        $rows = $this->crud->find('company_report_contents', ['report_id' => $reportId]);
        $row = $rows[0] ?? null;
        $text = (!empty($row['formatted_markdown']) && ($row['markdown_status'] ?? null) === 'success') ? $row['formatted_markdown'] : ($row['extracted_text'] ?? null);
        if (empty($text)) {
            return null;
        }
        return mb_strlen($text) > self::MAX_REPORT_CHARS ? mb_substr($text, 0, self::MAX_REPORT_CHARS) : $text;
    }

    private static function prompt(string $text): string {
        return <<<PROMPT
Tu lis les états financiers d'une société cotée à la BRVM (normes SYSCOHADA ou IFRS).
Relève uniquement les montants ci-dessous, pour l'exercice ou la période LE PLUS RÉCENT du document,
tous dans la même unité (celle du document). Ne calcule rien, n'estime rien : null si le montant n'est pas écrit.

Réponds UNIQUEMENT avec un objet JSON de cette forme exacte :

{
  "cash_position": "trésorerie active / disponibilités (pour une banque : caisse et banques centrales), nombre ou null",
  "total_assets": "total du bilan, nombre ou null",
  "revenue": "chiffre d'affaires (pour une banque : produit net bancaire), nombre ou null",
  "total_equity": "capitaux propres, nombre ou null",
  "net_income": "résultat net, nombre ou null",
  "operating_cash_flow": "flux de trésorerie provenant des activités opérationnelles, nombre ou null",
  "bank_overdrafts": "trésorerie-passif : découverts, concours bancaires courants, crédits d'escompte et de trésorerie (rubrique 'Trésorerie-Passif' du bilan SYSCOHADA) — montant positif ; 0 si le bilan est fourni et n'en porte pas ; null si le bilan n'est pas dans le texte ou pour une banque",
  "cash_flow_before_working_capital": "capacité d'autofinancement globale (CAFG), c'est-à-dire le flux d'exploitation AVANT variation du besoin en fonds de roulement, lue dans le tableau des flux de trésorerie ; null si le texte ne la donne pas"
}

Document :
$text
PROMPT;
    }
}
