<?php
require_once __DIR__ . '/DataReliabilityRules.php';
require_once __DIR__ . '/StockSplitService.php';

/**
 * Contrôle de l'ensemble des données de l'application (rapports, comptes,
 * documents, cours, calculs dérivés, entreprises, dividendes, historique des
 * bulletins, indices, facteurs de marché, annonces, fraîcheur de chaque source)
 * et correction depuis l'écran « Fiabilité des données ».
 *
 * - Une correction ne porte que sur les champs déclarés par l'alerte, retrouvée
 *   côté serveur : le client n'envoie que sa clé et les nouvelles valeurs.
 * - Chaque correction est journalisée avec l'état avant/après et s'annule.
 * - Une analyse IA n'est jamais modifiée : le chiffre corrigé est enregistré
 *   dans une analyse « manuel », que toute l'application utilise ensuite.
 */
class DataReliabilityService {
    const DOMAINS = [
        'fraicheur' => 'Mises à jour',
        'chiffres' => 'Chiffres des rapports',
        'comptes' => 'Comptes des états financiers',
        'documents' => 'Documents',
        'cours' => 'Cours et séances',
        'calculs' => 'Calculs dérivés',
        'historique' => 'Historique des bulletins',
        'entreprises' => 'Fiches entreprises',
        'dividendes' => 'Dividendes et bulletins',
        'indices' => 'Indices',
        'facteurs' => 'Facteurs de marché',
        'actualites' => 'Annonces et actualités',
    ];
    /** Postes stables d'une année sur l'autre : un écart de mille fois y trahit une erreur d'unité. */
    const STABLE_LINES = ['total bilan', 'capitaux propres', 'chiffre d affaires', 'produit net bancaire', 'total actif immobilise', 'depots de la clientele', 'credits nets a la clientele'];
    /** Poste comptable => chiffre de l'analyse du rapport de même clôture. */
    const LINE_FIGURES = ['resultat net' => 'net_income', 'chiffre d affaires' => 'revenue', 'total bilan' => 'total_assets', 'capitaux propres' => 'total_equity'];
    /** Rapports dont les principaux montants sont attendus. */
    const FINANCIAL_TYPES = ['annuel', 'etats_financiers', 'semestriel', 'trimestriel', 'manuel'];
    const SESSION_TABLES = ['stock_quotes', 'index_values', 'technical_indicators', 'stock_daily_metrics', 'intraday_total_variation', 'intraday_execution_flow'];

    private $crud;
    private $pdo;
    private $userId;
    private $issues = [];
    private $checked = [];
    private $companies = [];
    /** Rapports analysés (voir checkFigures), repris par le contrôle des comptes. */
    private $reports = [];
    private $holidays = [];
    /** Indicateurs techniques à recalculer : entreprise => première date touchée. */
    private $toRebuild = [];

    public function __construct(DynamiqueCrud $crud, ?int $userId = null) {
        $this->crud = $crud;
        $this->pdo = $crud->getPdo();
        $this->userId = $userId;
    }

    // ------------------------------------------------------------------ Contrôle

    public function scan(): array {
        $issues = $this->collect();
        $ignored = [];
        foreach ($this->rows('SELECT issue_key, fingerprint, note FROM data_reliability_ignored') as $row) {
            $ignored[$row['issue_key']] = $row;
        }

        $public = [];
        $faulty = [];
        foreach ($issues as $issue) {
            $skip = $ignored[$issue['key']] ?? null;
            $issue['ignored'] = $skip !== null && $skip['fingerprint'] === $issue['fingerprint'];
            $issue['note'] = $issue['ignored'] ? $skip['note'] : null;
            if (!$issue['ignored'] && $issue['severity'] !== 'info') {
                foreach ($issue['elements'] as $element) {
                    $faulty[$issue['domain']][$element] = true;
                }
            }
            unset($issue['target'], $issue['elements']);
            $public[] = $issue;
        }

        $domains = [];
        foreach (self::DOMAINS as $id => $label) {
            $checked = $this->checked[$id] ?? 0;
            $bad = min($checked, count($faulty[$id] ?? []));
            $domains[] = [
                'id' => $id, 'label' => $label, 'checked' => $checked, 'faulty' => $bad,
                'reliable_percent' => $checked ? floor(($checked - $bad) / $checked * 1000) / 10 : null,
            ];
        }
        return ['domains' => $domains, 'issues' => $public];
    }

    private function collect(): array {
        $this->issues = [];
        $this->checked = [];
        $this->companies = [];
        $sql = 'SELECT c.*, (SELECT q.close_price FROM stock_quotes q WHERE q.company_id = c.id ORDER BY q.trading_date DESC LIMIT 1) AS last_close
                FROM companies c WHERE c.active = 1 ORDER BY c.symbol';
        foreach ($this->rows($sql) as $row) {
            $this->companies[(int) $row['id']] = $row;
        }
        $this->holidays = $this->column('SELECT holiday_date FROM market_holidays');
        $this->checkFigures();
        $this->checkAccounts();
        $this->checkDocuments();
        $this->checkQuotes();
        $this->checkDerived();
        $this->checkCompanies();
        $this->checkDividends();
        $this->checkBulletinHistory();
        $this->checkIndices();
        $this->checkFactors();
        $this->checkAnnouncements();
        $this->checkFreshness();
        return $this->issues;
    }

    /**
     * $issue : check, id, domain, severity, title, detail ; facultatif :
     * company_id, report, documents, date, fields, confidence, action, link, target, elements.
     */
    private function add(array $issue): void {
        $company = $this->companies[$issue['company_id'] ?? 0] ?? null;
        $issue += ['company_id' => null, 'date' => null, 'fields' => [], 'confidence' => null, 'action' => null, 'link' => null, 'target' => null, 'report' => null, 'documents' => []];
        $key = $issue['check'] . ':' . $issue['id'];
        $issue['elements'] = $issue['elements'] ?? [$key];
        $issue['key'] = $key;
        $issue['symbol'] = $company['symbol'] ?? null;
        // Sans la valeur proposée : celle d'une capitalisation change chaque jour, une alerte écartée doit le rester.
        $issue['fingerprint'] = md5(json_encode([$issue['detail'], array_column($issue['fields'], 'current', 'name')]));
        // Correction en un clic : une valeur proposée pour chaque champ, ou une action sans champ.
        $issue['auto'] = $issue['target'] !== null && $issue['confidence'] !== null;
        unset($issue['id']);
        $this->issues[] = $issue;
    }

    private static function field(string $name, string $label, $current, $suggested = null, string $type = 'number'): array {
        if ($type === 'number') {
            $current = is_numeric($current) ? (float) $current : null;
            $suggested = is_numeric($suggested) ? (float) $suggested : null;
        }
        return compact('name', 'label', 'current', 'suggested', 'type');
    }

    private function reportFields(array $figures, array $suggestions): array {
        $fields = [];
        foreach ($suggestions as $name => $suggested) {
            $type = $name === 'period_end_date' ? 'date' : 'number';
            $fields[] = self::field($name, DataReliabilityRules::LABELS[$name] ?? $name, $figures[$name] ?? null, $suggested, $type);
        }
        return $fields;
    }

    // --- Chiffres des rapports

    /** Analyse utilisée par l'application pour chaque rapport : la dernière réussie. */
    private function latestAnalyses(?int $reportId = null): array {
        $where = $reportId ? ' AND report_id = ' . $reportId : '';
        return $this->rows("SELECT a.*, r.title, r.report_type, r.publish_date, r.file_url
            FROM company_report_analyses a
            JOIN (SELECT MAX(id) AS id FROM company_report_analyses WHERE status = 'success'$where GROUP BY report_id) last ON last.id = a.id
            JOIN company_reports r ON r.id = a.report_id
            ORDER BY a.company_id, r.publish_date, r.id");
    }

    private function checkFigures(): void {
        $reports = [];
        $analyzed = [];
        foreach ($this->latestAnalyses() as $row) {
            $companyId = (int) $row['company_id'];
            if (!isset($this->companies[$companyId])) {
                continue;
            }
            $company = $this->companies[$companyId];
            $details = json_decode($row['details'] ?? '', true) ?: [];
            $figures = ($details['key_financials'] ?? []) ?: [];
            $periodEnd = $figures['period_end_date'] ?? null;
            $months = DataReliabilityRules::months($periodEnd);
            $marketCap = (float) $company['shares_outstanding'] * (float) $company['last_close'];
            $isFranc = in_array($figures['currency'] ?? 'FCFA', ['FCFA', 'XOF', null, ''], true);
            $analyzed[$companyId] = true;
            $reports[] = [
                'id' => (int) $row['report_id'], 'company_id' => $companyId, 'row' => $row, 'figures' => $figures,
                'valuation' => ($details['valuation_assessment'] ?? []) ?: [], 'period_end' => $periodEnd, 'months' => $months,
                'factor' => $isFranc ? (DataReliabilityRules::unitFactor($figures, $marketCap, $months) ?? 1.0) : 1.0,
            ];
        }
        $this->checked['chiffres'] = count($reports);
        $this->reports = $reports;

        foreach ($reports as $report) {
            $this->checkReport($report, $reports);
        }
        $this->checkContradictions($reports);

        foreach ($this->companies as $id => $company) {
            if (!isset($analyzed[$id])) {
                $this->add([
                    'check' => 'rapport_non_analyse', 'id' => $id, 'domain' => 'chiffres', 'severity' => 'info', 'company_id' => $id,
                    'title' => 'Aucun rapport analysé', 'detail' => "Pas de chiffres financiers pour {$company['name']} : absente des Fondamentaux.",
                    'link' => ['to' => '/analysis?symbol=' . $company['symbol'], 'label' => 'Analyser un rapport'],
                ]);
            }
        }
    }

    private function checkReport(array $report, array $all): void {
        $f = $report['figures'];
        $row = $report['row'];
        $add = function (string $check, string $severity, string $title, string $detail, array $suggestions = [], ?string $confidence = null, array $source = null) use ($report, $row, $f) {
            $this->add([
                'check' => $check, 'id' => $report['id'], 'domain' => 'chiffres', 'severity' => $severity, 'company_id' => $report['company_id'],
                'title' => $title, 'detail' => $detail, 'date' => $report['period_end'],
                'report' => ['id' => $report['id'], 'title' => $row['title'], 'file_url' => $row['file_url'], 'provider' => $row['provider']],
                'fields' => $this->reportFields($source ?? $f, $suggestions), 'confidence' => $confidence,
                'target' => $suggestions ? ['type' => 'report', 'report_id' => $report['id']] : null,
                'elements' => ['report:' . $report['id']],
            ]);
        };

        $revenue = DataReliabilityRules::num($f['revenue'] ?? null);
        $netIncome = DataReliabilityRules::num($f['net_income'] ?? null);
        $hasUnitIssue = $report['factor'] > 1;
        $text = null;
        $loadText = function () use (&$text, $report) {
            if ($text === null) {
                $rows = $this->rows('SELECT CONCAT_WS(\' \', extracted_text, formatted_markdown) AS t FROM company_report_contents WHERE report_id = ?', [$report['id']]);
                $text = (string) ($rows[0]['t'] ?? '');
            }
            return $text;
        };

        if ($hasUnitIssue) {
            $declared = DataReliabilityRules::declaredUnit($loadText());
            $names = [1000 => 'milliers', 1000000 => 'millions', 1000000000 => 'milliards'];
            $name = $names[(int) $report['factor']];
            $confirmed = $declared === $report['factor'];
            $rescaled = DataReliabilityRules::rescale($f, $report['factor']);
            $skipped = [];
            foreach (DataReliabilityRules::MONEY_FIELDS as $field) {
                if (!empty($f[$field]) && is_numeric($f[$field]) && !isset($rescaled[$field])) {
                    $skipped[] = DataReliabilityRules::LABELS[$field];
                }
            }
            $add('unite', 'erreur', "Montants en $name au lieu de francs",
                "Les montants sont enregistrés en $name : l'application les lit comme des francs. "
                . ($confirmed ? "Le document indique bien « en $name »." : "Unité déduite de la capitalisation, à vérifier dans le document.")
                . ($skipped ? ' Non modifié, car dans une autre unité : ' . implode(', ', $skipped) . '.' : ''),
                $rescaled, $confirmed && !$skipped ? 'haute' : 'moyenne');
        }

        $ratios = DataReliabilityRules::ratioMismatches($f, $report['months']);
        $growth = DataReliabilityRules::growthIssue($f);
        $suggestions = array_map(function ($r) { return $r['expected']; }, $ratios);
        if ($growth && $growth['type'] === 'growth') {
            $suggestions['revenue_growth_percent'] = $growth['suggested'];
        }
        if ($suggestions) {
            $add('ratios', 'erreur', 'Ratios incohérents avec les montants',
                'Ces ratios ne correspondent pas aux montants du même rapport (souvent une fraction enregistrée à la place d\'un pourcentage).', $suggestions, 'haute');
        }
        if ($growth && $growth['type'] === 'prior') {
            $add('ca_precedent', 'erreur', "Chiffre d'affaires N-1 invraisemblable",
                sprintf("Il donnerait une évolution de %s %%.", number_format($growth['computed'], 0, ',', ' '))
                . ($growth['suggested'] !== null ? ' Valeur proposée : déduite de la croissance indiquée dans le rapport.' : ' À relever dans le document.'),
                ['revenue_prior_year' => $growth['suggested']], $growth['suggested'] !== null && !$hasUnitIssue ? 'moyenne' : null);
        }

        if ($revenue === null && $netIncome === null && in_array($row['report_type'], self::FINANCIAL_TYPES, true)) {
            $add('chiffres_absents', 'alerte', 'Aucun chiffre extrait', "Ni chiffre d'affaires ni résultat net : le rapport est compté comme analysé mais n'apporte rien.",
                ['revenue' => null, 'revenue_prior_year' => null, 'net_income' => null, 'net_income_prior_year' => null]);
        }

        if (!$report['period_end']) {
            $year = preg_match('/exercice\D{0,12}(20\d{2})/iu', $row['title'], $m) && in_array($row['report_type'], ['annuel', 'etats_financiers', 'attestation_cac'], true)
                && !preg_match('/semestr|trimestr/iu', $row['title']) ? $m[1] : null;
            $add('cloture_absente', 'alerte', 'Date de clôture absente', 'Sans elle, le rapport est placé à sa date de publication dans les graphiques.',
                ['period_end_date' => $year ? "$year-12-31" : null], $year ? 'haute' : null);
        } elseif ($row['publish_date'] && $report['period_end'] > $row['publish_date']) {
            $add('cloture_future', 'erreur', 'Clôture postérieure à la publication', "Rapport publié le {$row['publish_date']}.", ['period_end_date' => null]);
        }

        $equity = DataReliabilityRules::num($f['total_equity'] ?? null);
        $assets = DataReliabilityRules::num($f['total_assets'] ?? null);
        if ($equity !== null && $assets > 0 && $equity > $assets) {
            $add('bilan', 'erreur', "Capitaux propres supérieurs au total de l'actif", 'Impossible dans un bilan équilibré.', ['total_equity' => null, 'total_assets' => null]);
        }
        $gross = DataReliabilityRules::num($f['gross_profit'] ?? null);
        $operating = DataReliabilityRules::num($f['operating_income'] ?? null);
        if ($gross > 0 && $operating > 10 * $gross) {
            $add('marge_brute', 'erreur', 'Marge brute dans une autre unité', 'Plus de dix fois inférieure au résultat opérationnel du même rapport.', ['gross_profit' => null, 'gross_margin_percent' => null]);
        }
        if ($revenue > 0 && $netIncome > $revenue) {
            $add('resultat_eleve', 'alerte', "Résultat net supérieur au chiffre d'affaires", 'Possible avec un gain exceptionnel, sinon erreur de lecture.', ['revenue' => null, 'net_income' => null]);
        }

        $this->checkShares($report, $add);
        if (!$hasUnitIssue) {
            $this->checkPriorYear($report, $all, $add);
        }
        $this->checkTraceability($report, $loadText(), $add);
    }

    private function checkShares(array $report, callable $add): void {
        $v = $report['valuation'];
        $shares = DataReliabilityRules::num($v['shares_outstanding'] ?? null);
        $official = (float) $this->companies[$report['company_id']]['shares_outstanding'];
        if (!$shares || !$official || abs($shares / $official - 1) <= 0.05) {
            return;
        }
        $netIncome = DataReliabilityRules::num($report['figures']['net_income'] ?? null);
        $suggestions = ['shares_outstanding' => $official];
        if (($v['eps'] ?? null) !== null && $netIncome !== null) {
            $suggestions['eps'] = round($netIncome * $report['factor'] / $official, 4);
        }
        // Le PER enregistré a été calculé avec l'ancien nombre d'actions.
        if (($v['pe_ratio'] ?? null) !== null) {
            $suggestions['pe_ratio'] = round((float) $v['pe_ratio'] * $official / $shares, 4);
        }
        $add('actions', 'alerte', "Nombre d'actions différent de la fiche entreprise",
            "Fiche entreprise : " . number_format($official, 0, ',', ' ') . ". Un écart peut venir d'une division ou d'une augmentation de capital.", $suggestions, 'moyenne', $v);
    }

    /** Le N-1 d'un rapport doit se retrouver dans le rapport de l'année précédente. */
    private function checkPriorYear(array $report, array $all, callable $add): void {
        if (!$report['period_end']) {
            return;
        }
        $previousEnd = ((int) substr($report['period_end'], 0, 4) - 1) . substr($report['period_end'], 4);
        foreach (['revenue' => 'revenue_prior_year', 'net_income' => 'net_income_prior_year'] as $field => $priorField) {
            $prior = DataReliabilityRules::num($report['figures'][$priorField] ?? null);
            $known = [];
            foreach ($all as $other) {
                $value = DataReliabilityRules::num($other['figures'][$field] ?? null);
                if ($value && $other['company_id'] === $report['company_id'] && $other['period_end'] === $previousEnd) {
                    $known[] = $value * $other['factor'];
                }
            }
            if (!$prior || !$known) {
                continue;
            }
            $closest = null;
            foreach ($known as $value) {
                if ($closest === null || abs($value - $prior) < abs($closest - $prior)) {
                    $closest = $value;
                }
            }
            // Signe perdu : même montant à 10 % près, de signe opposé.
            $flipped = null;
            foreach ($known as $value) {
                if ($value * $prior < 0 && abs(abs($value) / abs($prior) - 1) < 0.1) {
                    $flipped = $value;
                }
            }
            $label = DataReliabilityRules::LABELS[$priorField];
            if ($flipped !== null) {
                $add("signe_$priorField", 'erreur', "$label : signe inversé", 'Le rapport de ' . substr($previousEnd, 0, 4) . ' donne ' . number_format($flipped, 0, ',', ' ') . '.',
                    [$priorField => -$prior], 'haute');
            } elseif (abs($closest / $prior - 1) > 0.05 && DataReliabilityRules::growthIssue($report['figures']) === null) {
                $add("chaine_$priorField", 'alerte', "$label différent du rapport précédent",
                    'Le rapport de ' . substr($previousEnd, 0, 4) . ' donne ' . number_format($closest, 0, ',', ' ') . '. Retraitement, changement de norme (IFRS / SYSCOHADA) ou erreur de lecture.',
                    [$priorField => null]);
            }
        }
    }

    /** Un montant enregistré doit pouvoir être retrouvé dans le document. */
    private function checkTraceability(array $report, string $text, callable $add): void {
        if ($text === '' || $report['row']['provider'] === 'manuel') {
            return;
        }
        $digits = DataReliabilityRules::digitsOf($text);
        $missing = [];
        foreach (['revenue', 'revenue_prior_year', 'net_income', 'net_income_prior_year', 'total_equity', 'total_assets'] as $field) {
            $value = DataReliabilityRules::num($report['figures'][$field] ?? null);
            if ($value && !DataReliabilityRules::appearsIn($value * $report['factor'], $digits)) {
                $missing[$field] = null;
            }
        }
        if ($missing) {
            $add('introuvable', 'alerte', 'Montant introuvable dans le document', "Ces montants n'apparaissent pas dans le texte du rapport : recalculés par l'IA, mal lus, ou texte scanné illisible.", $missing);
        }
    }

    private function checkContradictions(array $reports): void {
        $groups = [];
        foreach ($reports as $report) {
            if ($report['period_end']) {
                $groups[$report['company_id'] . ':' . $report['period_end']][] = $report;
            }
        }
        foreach ($groups as $id => $group) {
            foreach (['revenue', 'net_income'] as $field) {
                $values = [];
                foreach ($group as $report) {
                    $value = DataReliabilityRules::num($report['figures'][$field] ?? null);
                    if ($value) {
                        $values[$report['id']] = $value * $report['factor'];
                    }
                }
                if (count($values) < 2 || max($values) - min($values) <= 0.02 * max(array_map('abs', $values))) {
                    continue;
                }
                $parts = [];
                foreach ($values as $reportId => $value) {
                    $parts[] = "rapport n° $reportId : " . number_format($value, 0, ',', ' ');
                }
                $this->add([
                    'check' => "contradiction_$field", 'id' => $id, 'domain' => 'chiffres', 'severity' => 'alerte', 'company_id' => $group[0]['company_id'],
                    'date' => $group[0]['period_end'], 'title' => DataReliabilityRules::LABELS[$field] . ' : rapports en désaccord',
                    'detail' => 'Même clôture, montants différents (' . implode(' ; ', $parts) . '). Souvent comptes IFRS et SYSCOHADA : écarter si c\'est le cas.',
                    'link' => ['to' => '/fundamentals', 'label' => 'Voir les fondamentaux'],
                    'elements' => array_map(function ($reportId) { return "report:$reportId"; }, array_keys($values)),
                ]);
            }
        }
    }

    // --- Documents

    private function checkDocuments(): void {
        $rows = $this->rows("SELECT id, company_id, report_type, title, publish_date, file_url, local_path, file_hash, text_extracted
            FROM company_reports WHERE report_type <> 'manuel' ORDER BY company_id, publish_date DESC, id");
        $this->checked['documents'] = count($rows);
        $byHash = [];
        foreach ($rows as $row) {
            $id = (int) $row['id'];
            $common = [
                'id' => $id, 'domain' => 'documents', 'company_id' => (int) $row['company_id'], 'date' => $row['publish_date'], 'elements' => ["report:$id"],
                'report' => ['id' => $id, 'title' => $row['title'], 'file_url' => $row['file_url'], 'provider' => null],
            ];
            $hasFile = $row['local_path'] && is_file($row['local_path']);
            if (!$row['text_extracted']) {
                $this->add($common + [
                    'check' => $hasFile ? 'texte_absent' : 'fichier_absent', 'severity' => 'alerte',
                    'title' => $hasFile ? 'Texte non extrait' : 'Fichier non téléchargé', 'detail' => $row['title'] . ' — ne peut pas être analysé.',
                    'action' => ['endpoint' => 'api_reports.php', 'action' => 'process', 'params' => ['id' => $id], 'label' => $hasFile ? 'Extraire le texte' : 'Télécharger et extraire'],
                ]);
            }
            $target = ['type' => 'row', 'table' => 'company_reports', 'key' => ['id' => $id]];
            if (!$row['publish_date']) {
                $this->add($common + [
                    'check' => 'publication_absente', 'severity' => 'alerte', 'title' => 'Date de publication absente', 'detail' => $row['title'],
                    'fields' => [self::field('publish_date', 'Date de publication', null, null, 'date')], 'target' => $target,
                ]);
            } elseif (preg_match_all('/\b(20\d{2})\b/', $row['title'], $m) && min($m[1]) > substr($row['publish_date'], 0, 4)) {
                $this->add($common + [
                    'check' => 'publication_incoherente', 'severity' => 'erreur', 'title' => "Publié avant l'exercice concerné", 'detail' => $row['title'],
                    // L'erreur est tantôt dans la date, tantôt dans l'année du titre : les deux se corrigent ici.
                    'fields' => [
                        self::field('publish_date', 'Date de publication', $row['publish_date'], null, 'date'),
                        self::field('title', 'Titre (année de l\'exercice lue dans le document)', $row['title'], null, 'text'),
                    ],
                    'target' => $target,
                ]);
            }
            if ($row['file_hash']) {
                $byHash[$row['file_hash']][] = $row;
            }
        }
        foreach ($byHash as $hash => $group) {
            if (count($group) < 2) {
                continue;
            }
            $periods = array_map(function ($r) { return self::titlePeriod($r['title']); }, $group);
            // Un titre muet sur l'année ou la période ne contredit rien.
            $differs = count(array_unique(array_filter(array_column($periods, 0)))) > 1
                || count(array_unique(array_filter(array_column($periods, 1)))) > 1
                || count(array_unique(array_column($group, 'company_id'))) > 1;
            $this->add([
                'check' => $differs ? 'fichier_errone' : 'doublon', 'id' => substr($hash, 0, 16), 'domain' => 'documents', 'severity' => $differs ? 'alerte' : 'info',
                'company_id' => (int) $group[0]['company_id'], 'date' => $group[0]['publish_date'],
                'title' => $differs ? 'Même fichier pour des rapports différents' : 'Document en double',
                'detail' => implode(' = ', array_map(function ($r) { return "« {$r['title']} » (n° {$r['id']})"; }, $group)),
                'documents' => array_map(function ($r) { return ['kind' => 'report', 'id' => (int) $r['id'], 'title' => $r['title'], 'file_url' => $r['file_url']]; }, $group),
                'elements' => array_map(function ($r) { return 'report:' . $r['id']; }, $group),
            ]);
        }
    }

    /** [année, « T3 » ou « S »] annoncées par un titre (null si absentes), pour distinguer un vrai doublon d'un mauvais fichier. */
    private static function titlePeriod(string $title): array {
        $year = preg_match('/\b(20\d{2})\b/', str_replace('_', ' ', $title), $m) ? $m[1] : null;
        if (preg_match('/(\d)\s*(?:er|e|è|ème|eme|nd|st|rd|th)?\s*(trim|quat|quar|t\b)/iu', $title, $m)) {
            return [$year, "T{$m[1]}"];
        }
        return [$year, preg_match('/semest|half/iu', $title) ? 'S' : null];
    }

    // --- Cours et séances

    private function checkQuotes(): void {
        $quotes = [];
        foreach ($this->rows('SELECT id, company_id, trading_date, open_price, close_price, high_price, low_price, previous_close, volume, variation_percent
                FROM stock_quotes ORDER BY trading_date, company_id') as $row) {
            $quotes[$row['trading_date']][(int) $row['company_id']] = $row;
        }
        $dates = array_keys($quotes);
        $this->checked['cours'] = array_sum(array_map('count', $quotes));
        $holidays = array_flip($this->holidays);

        $last = [];
        $previousDate = null;
        foreach ($dates as $date) {
            $session = $quotes[$date];
            $elements = array_map(function ($q) { return 'quote:' . $q['id']; }, array_values($session));
            if ($previousDate !== null && self::isCopy($session, $quotes[$previousDate])) {
                $this->add([
                    'check' => 'fausse_seance', 'id' => $date, 'domain' => 'cours', 'severity' => 'erreur', 'date' => $date, 'title' => 'Fausse séance',
                    'detail' => "Cours, volumes et variations identiques à ceux du $previousDate : la bourse était fermée. La correction retire cette séance et inscrit le jour comme férié.",
                    'confidence' => 'haute', 'target' => ['type' => 'session', 'date' => $date], 'elements' => $elements,
                ]);
                continue; // la séance suivante se compare à la dernière vraie séance
            }
            if (isset($holidays[$date]) || date('N', strtotime($date)) > 5) {
                $this->add([
                    'check' => 'seance_fermee', 'id' => $date, 'domain' => 'cours', 'severity' => 'erreur', 'date' => $date, 'title' => 'Séance un jour de fermeture',
                    'detail' => 'Des cours existent alors que la bourse était fermée. La correction retire cette séance.',
                    'confidence' => 'moyenne', 'target' => ['type' => 'session', 'date' => $date], 'elements' => $elements,
                ]);
            }
            foreach ($session as $companyId => $quote) {
                $this->checkQuote($quote, $companyId, $last[$companyId] ?? null);
                $last[$companyId] = (float) $quote['close_price'];
            }
            $previousDate = $date;
        }

        if ($dates) {
            for ($day = strtotime($dates[0] . ' 12:00'); $day < strtotime(end($dates) . ' 00:00'); $day += 86400) {
                $date = date('Y-m-d', $day);
                if (date('N', $day) <= 5 && !isset($quotes[$date]) && !isset($holidays[$date])) {
                    $this->add([
                        'check' => 'seance_manquante', 'id' => $date, 'domain' => 'cours', 'severity' => 'alerte', 'date' => $date, 'title' => 'Séance manquante',
                        'detail' => "Aucun cours ce jour ouvré. À importer sur le serveur : php scripts/import_bulletin_history.php --from=$date --to=$date. Si la bourse était fermée, corriger l'inscrit comme jour férié.",
                        'target' => ['type' => 'holiday', 'date' => $date],
                    ]);
                }
            }
        }
    }

    /** L'ancienne synchro recopiait la veille les jours fériés : mêmes cours ET mêmes volumes échangés pour presque tous les titres. */
    private static function isCopy(array $session, array $previous): bool {
        $traded = 0;
        $same = 0;
        foreach ($session as $companyId => $quote) {
            $before = $previous[$companyId] ?? null;
            if ($before && $quote['volume'] > 0) {
                $traded++;
                $same += $quote['volume'] === $before['volume'] && $quote['close_price'] === $before['close_price'];
            }
        }
        return $traded >= 10 && $same / $traded > 0.9;
    }

    private function checkQuote(array $q, int $companyId, ?float $lastClose): void {
        $close = (float) $q['close_price'];
        $common = [
            'id' => $q['id'], 'domain' => 'cours', 'company_id' => $companyId, 'date' => $q['trading_date'], 'elements' => ['quote:' . $q['id']],
            'target' => ['type' => 'row', 'table' => 'stock_quotes', 'key' => ['id' => (int) $q['id']]],
        ];
        $high = (float) $q['high_price'];
        $low = (float) $q['low_price'];
        if ($close <= 0 || $high < max($close, $low, (float) $q['open_price']) || $low > min($close, (float) $q['open_price']) || $low <= 0) {
            $this->add($common + [
                'check' => 'cours_bornes', 'severity' => 'erreur', 'title' => 'Cours hors de ses bornes', 'detail' => 'Ouverture et clôture doivent rester entre le plus bas et le plus haut du jour.',
                'fields' => [
                    self::field('open_price', 'Ouverture', $q['open_price']), self::field('close_price', 'Clôture', $close),
                    self::field('high_price', 'Plus haut', $high), self::field('low_price', 'Plus bas', $low),
                ],
            ]);
        }
        $previous = (float) $q['previous_close'];
        $variation = (float) $q['variation_percent'];
        $issue = DataReliabilityRules::quoteIssue($close, $previous, $variation, $lastClose);
        if ($issue) {
            $fixed = $issue['previous_close'];
            $this->add($common + [
                'check' => 'cloture_precedente', 'severity' => 'erreur', 'title' => $fixed ? 'Clôture précédente fausse' : 'Variation incohérente',
                'detail' => $fixed ? "La variation de $variation % est exacte par rapport à la vraie clôture de la séance d'avant."
                    : "Variation de $variation % non expliquée par la clôture précédente.",
                'fields' => $fixed ? [self::field('previous_close', 'Clôture précédente', $previous, $fixed)]
                    : [self::field('previous_close', 'Clôture précédente', $previous), self::field('variation_percent', 'Variation (%)', $variation)],
                'confidence' => $fixed ? 'haute' : null,
            ]);
        } elseif (abs($variation) > 7.6) {
            $this->add($common + [
                'check' => 'variation_limite', 'severity' => 'alerte', 'title' => 'Variation au-delà de ±7,5 %', 'detail' => 'La BRVM limite les variations quotidiennes à 7,5 %.',
                'fields' => [self::field('close_price', 'Clôture', $close), self::field('previous_close', 'Clôture précédente', $previous), self::field('variation_percent', 'Variation (%)', $variation)],
            ]);
        }
    }

    // --- Entreprises

    private function checkCompanies(): void {
        $this->checked['entreprises'] = count($this->companies);
        $ownership = [];
        foreach ($this->rows('SELECT company_id, SUM(ownership_percent) AS total FROM company_shareholders WHERE valid_to IS NULL GROUP BY company_id') as $row) {
            $ownership[(int) $row['company_id']] = (float) $row['total'];
        }
        foreach ($this->companies as $id => $c) {
            $common = ['id' => $id, 'domain' => 'entreprises', 'company_id' => $id, 'elements' => ["company:$id"], 'target' => ['type' => 'row', 'table' => 'companies', 'key' => ['id' => $id]]];
            $shares = (float) $c['shares_outstanding'];
            $capital = (float) $c['market_cap'];
            $floating = (float) $c['floating_market_cap'];
            if ($shares <= 0) {
                $this->add($common + [
                    'check' => 'actions_absentes', 'severity' => 'erreur', 'title' => "Nombre d'actions absent", 'detail' => 'Capitalisation, PER et contrôle des unités impossibles.',
                    'fields' => [self::field('shares_outstanding', "Nombre d'actions", null)],
                ]);
            } elseif ($c['last_close'] > 0 && abs($capital / ($shares * $c['last_close']) - 1) > 0.1) {
                // Le flottant est un pourcentage du capital : il suit la même évolution.
                $expected = $shares * $c['last_close'];
                $fields = [self::field('market_cap', 'Capitalisation', $capital, $expected)];
                if ($capital > 0 && $floating > 0) {
                    $fields[] = self::field('floating_market_cap', 'Capitalisation flottante', $floating, round($floating * $expected / $capital, 2));
                }
                $this->add($common + [
                    'check' => 'capitalisation', 'severity' => 'alerte', 'title' => 'Capitalisation périmée', 'detail' => "Plus de 10 % d'écart avec nombre d'actions × dernier cours.",
                    'fields' => $fields, 'confidence' => 'haute',
                ]);
            }
            if ($shares > 0 && $c['floating_market_cap'] !== null && ($floating <= 0 || $floating > $capital)) {
                $this->add($common + [
                    'check' => 'flottant', 'severity' => 'alerte', 'title' => 'Capitalisation flottante invalide', 'detail' => 'Nulle ou supérieure à la capitalisation totale.',
                    'fields' => [self::field('floating_market_cap', 'Capitalisation flottante', $floating)],
                ]);
            }
            if (!$c['isin_code']) {
                $this->add($common + [
                    'check' => 'isin', 'severity' => 'info', 'title' => 'Code ISIN absent', 'detail' => $c['name'],
                    'fields' => [self::field('isin_code', 'Code ISIN', null, null, 'text')],
                ]);
            }
            if (($ownership[$id] ?? 0) > 100.5) {
                $this->add(['target' => null] + $common + [
                    'check' => 'actionnariat', 'severity' => 'erreur', 'title' => 'Actionnariat supérieur à 100 %', 'detail' => "Total : {$ownership[$id]} %.",
                    'link' => ['to' => '/company?symbol=' . $c['symbol'], 'label' => 'Ouvrir la fiche'],
                ]);
            }
        }
    }

    // --- Dividendes et bulletins

    private function checkDividends(): void {
        $dividends = $this->rows('SELECT d.*, (SELECT q.close_price FROM stock_quotes q WHERE q.company_id = d.company_id AND q.trading_date <= d.payment_date ORDER BY q.trading_date DESC LIMIT 1) AS price
            FROM company_dividends d ORDER BY d.payment_date DESC');
        $bulletins = $this->rows('SELECT b.id, b.publish_date, b.title, b.file_url, b.text_extracted,
                (SELECT COUNT(*) FROM bulletin_stock_metrics m WHERE m.bulletin_id = b.id) AS metrics,
                c.stock_metrics_status, c.stock_metrics_error
            FROM market_bulletins b LEFT JOIN market_bulletin_contents c ON c.bulletin_id = b.id ORDER BY b.publish_date DESC');
        $names = $this->rows("SELECT company_name_raw, COUNT(*) AS n, MAX(description) AS example FROM market_bulletin_corporate_actions
            WHERE company_id IS NULL AND action_type IN ('dividende', 'assemblee_generale', 'augmentation_capital') GROUP BY company_name_raw ORDER BY n DESC");
        $linked = (int) $this->column("SELECT COUNT(DISTINCT company_name_raw) FROM market_bulletin_corporate_actions
            WHERE company_id IS NOT NULL AND action_type IN ('dividende', 'assemblee_generale', 'augmentation_capital')")[0];
        $this->checked['dividendes'] = count($dividends) + count($bulletins) + count($names) + $linked;

        foreach ($dividends as $d) {
            $yield = $d['price'] > 0 ? $d['net_amount'] / $d['price'] * 100 : null;
            if ($d['net_amount'] <= 0 || $yield > 20) {
                $this->add([
                    'check' => 'dividende', 'id' => $d['id'], 'domain' => 'dividendes', 'severity' => 'alerte', 'company_id' => (int) $d['company_id'], 'date' => $d['payment_date'],
                    'title' => 'Dividende inhabituel', 'detail' => $yield === null ? 'Montant nul.' : sprintf('%s %% du cours au paiement : dividende exceptionnel ou erreur de lecture.', number_format($yield, 1, ',', ' ')),
                    'fields' => [self::field('net_amount', 'Dividende net', $d['net_amount'])], 'target' => ['type' => 'row', 'table' => 'company_dividends', 'key' => ['id' => (int) $d['id']]],
                ]);
            }
        }
        foreach ($bulletins as $b) {
            if (!$b['text_extracted'] || !$b['metrics']) {
                $id = (int) $b['id'];
                // Trois causes derrière le même intitulé : texte jamais extrait
                // (api_bulletins.php, télécharge + extrait le PDF), texte présent
                // mais PER/rendement jamais extraits (sans IA, voir
                // BulletinStockMetricsService::extractPython — lecture par règles
                // du tableau par valeur, via le service Python), ou — constaté le
                // 30/12/2026 — un texte "extrait" qui ne contient en fait aucune
                // des pages du tableau par valeur (pages scannées jamais relues
                // par l'OCR, ex: service Python arrêté lors de la première
                // extraction) : extractPython le repère déjà (aucune ligne
                // reconnue) mais le clic "Extraire PER et rendement" ne peut rien
                // y faire puisque le texte en cause ne change pas ; il faut forcer
                // une relecture du PDF (api_bulletins.php:process, force=true).
                // Un même clic ne couvre que l'étape manquante ; l'autre réapparaît
                // au prochain contrôle une fois la première terminée.
                $noRowsFound = $b['stock_metrics_status'] === 'error' && strpos((string) $b['stock_metrics_error'], 'Aucune ligne') !== false;
                $action = !$b['text_extracted']
                    ? ['endpoint' => 'api_bulletins.php', 'action' => 'process', 'params' => ['id' => $id], 'label' => 'Extraire le texte']
                    : ($noRowsFound
                        ? ['endpoint' => 'api_bulletins.php', 'action' => 'process', 'params' => ['id' => $id, 'force' => true], 'label' => 'Relire le PDF (texte incomplet)']
                        : ['endpoint' => 'api_bulletin_stock_metrics.php', 'action' => 'extract', 'params' => ['bulletin_id' => $id, 'provider' => 'python'], 'label' => 'Extraire PER et rendement']);
                $this->add([
                    'check' => 'bulletin_incomplet', 'id' => $id, 'domain' => 'dividendes', 'severity' => 'alerte', 'date' => $b['publish_date'], 'title' => 'Bulletin non exploité',
                    'detail' => $b['title'] . ' — ' . (!$b['text_extracted'] ? 'texte non extrait.' : ($noRowsFound ? 'texte extrait incomplet (tableau par valeur introuvable).' : 'PER et rendements non extraits.')),
                    'documents' => [['kind' => 'bulletin', 'id' => $id, 'title' => $b['title'], 'file_url' => $b['file_url']]],
                    'action' => $action,
                ]);
            }
        }
        foreach ($names as $n) {
            $this->add([
                'check' => 'entreprise_non_reconnue', 'id' => md5($n['company_name_raw']), 'domain' => 'dividendes', 'severity' => 'alerte', 'title' => 'Entreprise non reconnue',
                'detail' => "« {$n['company_name_raw']} » : {$n['n']} opération(s) rattachée(s) à aucune entreprise. Exemple : {$n['example']}. À écarter si le titre n'est pas coté.",
                'fields' => [self::field('company_id', 'Entreprise', null, null, 'company')], 'target' => ['type' => 'operations', 'name' => $n['company_name_raw']],
            ]);
        }
    }

    // --- Comptes des états financiers

    private function checkAccounts(): void {
        $rows = $this->rows('SELECT v.id, v.value, v.period_end_date, l.id AS line_id, l.company_id, l.label, l.label_key
            FROM account_line_values v JOIN account_lines l ON l.id = v.line_id WHERE l.value_kind = \'montant\' ORDER BY l.id, v.period_end_date');
        $this->checked['comptes'] = count($rows);
        $byLine = [];
        foreach ($rows as $row) {
            $byLine[(int) $row['line_id']][] = $row;
        }
        $figures = [];
        foreach ($this->reports as $report) {
            foreach (self::LINE_FIGURES as $field) {
                $value = DataReliabilityRules::num($report['figures'][$field] ?? null);
                if ($value && $report['period_end']) {
                    $figures[$report['company_id'] . ':' . $report['period_end'] . ':' . $field][] = $value * $report['factor'];
                }
            }
        }
        foreach ($byLine as $values) {
            foreach ($values as $row) {
                $companyId = (int) $row['company_id'];
                $company = $this->companies[$companyId] ?? null;
                if (!$company) {
                    continue;
                }
                $value = (float) $row['value'];
                $common = [
                    'id' => $row['id'], 'domain' => 'comptes', 'company_id' => $companyId, 'date' => $row['period_end_date'], 'elements' => ['account:' . $row['id']],
                    'target' => ['type' => 'row', 'table' => 'account_line_values', 'key' => ['id' => (int) $row['id']]],
                    'link' => ['to' => '/company?symbol=' . $company['symbol'], 'label' => 'Ouvrir les comptes'],
                ];
                if (in_array($row['label_key'], self::STABLE_LINES, true)) {
                    $others = [];
                    foreach ($values as $other) {
                        if ($other['id'] !== $row['id']) {
                            $others[] = (float) $other['value'];
                        }
                    }
                    $factor = DataReliabilityRules::lineUnitFactor($value, $others);
                    if ($factor !== null) {
                        $this->add($common + [
                            'check' => 'compte_unite', 'severity' => 'erreur', 'title' => 'Poste dans une autre unité',
                            'detail' => sprintf('%s : %s, alors que les autres années sont environ %s fois %s. Valeur proposée : convertie en francs.',
                                $row['label'], number_format($value, 0, ',', ' '), number_format(max($factor, 1 / $factor), 0, ',', ' '), $factor > 1 ? 'plus grandes' : 'plus petites'),
                            'fields' => [self::field('value', $row['label'], $value, $value * $factor)], 'confidence' => 'moyenne',
                        ]);
                        continue;
                    }
                }
                $field = self::LINE_FIGURES[$row['label_key']] ?? null;
                $known = $field ? ($figures[$companyId . ':' . $row['period_end_date'] . ':' . $field] ?? []) : [];
                if ($known && $value != 0) {
                    $closest = null;
                    foreach ($known as $k) {
                        if ($closest === null || abs($k - $value) < abs($closest - $value)) {
                            $closest = $k;
                        }
                    }
                    if (abs($closest / $value - 1) > 0.02) {
                        $this->add($common + [
                            'check' => 'compte_rapport', 'severity' => 'alerte', 'title' => 'Comptes différents du rapport analysé',
                            'detail' => sprintf('%s : %s dans les comptes, %s dans le rapport analysé de même clôture. Comptes IFRS et SYSCOHADA, retraitement, ou erreur de saisie.',
                                $row['label'], number_format($value, 0, ',', ' '), number_format($closest, 0, ',', ' ')),
                            'fields' => [self::field('value', $row['label'], $value, $closest)],
                        ]);
                    }
                }
            }
        }
    }

    // --- Calculs dérivés

    private function checkDerived(): void {
        $this->checked['calculs'] = (int) $this->column('SELECT COUNT(*) FROM stock_quotes')[0];
        // La première séance d'une valeur n'a pas d'indicateur : rien avant pour le calculer.
        foreach ($this->rows('SELECT q.company_id, COUNT(*) AS n, MIN(q.trading_date) AS first_date FROM stock_quotes q
                LEFT JOIN technical_indicators t ON t.company_id = q.company_id AND t.trading_date = q.trading_date
                WHERE t.id IS NULL AND q.trading_date > (SELECT MIN(q2.trading_date) FROM stock_quotes q2 WHERE q2.company_id = q.company_id)
                GROUP BY q.company_id') as $row) {
            $id = (int) $row['company_id'];
            if (!isset($this->companies[$id])) {
                continue;
            }
            $this->add([
                'check' => 'indicateurs_manquants', 'id' => $id, 'domain' => 'calculs', 'severity' => 'alerte', 'company_id' => $id, 'date' => $row['first_date'],
                'title' => 'Indicateurs techniques manquants', 'detail' => "{$row['n']} séance(s) sans moyennes mobiles, RSI ni MACD depuis le {$row['first_date']} : signaux et graphiques incomplets.",
                'action' => ['endpoint' => 'api_data_reliability.php', 'action' => 'rebuild_indicators', 'params' => ['company_id' => $id], 'label' => 'Recalculer'],
                'elements' => ["indicators:$id"],
            ]);
        }
        // PER et rendement de la séance viennent du bulletin du même jour.
        foreach ($this->rows('SELECT q.trading_date, COUNT(*) AS n FROM stock_quotes q
                JOIN market_bulletins b ON b.publish_date = q.trading_date
                LEFT JOIN stock_daily_metrics m ON m.company_id = q.company_id AND m.trading_date = q.trading_date
                WHERE m.company_id IS NULL GROUP BY q.trading_date') as $row) {
            $this->add([
                'check' => 'per_quotidiens_manquants', 'id' => $row['trading_date'], 'domain' => 'calculs', 'severity' => 'alerte', 'date' => $row['trading_date'],
                'title' => 'PER et rendements de la séance non enregistrés',
                'detail' => "Le bulletin officiel du {$row['trading_date']} est là, mais {$row['n']} valeur(s) n'ont ni PER ni rendement pour cette séance (classements, filtres). La synchro (cron_sync_brvm.php) les reprend ; sinon : php scripts/import_bulletin_history.php --from={$row['trading_date']} --to={$row['trading_date']}.",
                'elements' => ['metrics:' . $row['trading_date']],
            ]);
        }
    }

    // --- Historique des bulletins

    private function checkBulletinHistory(): void {
        $rows = $this->rows('SELECT m.id, m.bulletin_id, m.publish_date, m.company_id, m.symbol_raw, m.company_name_raw, m.close_price, b.file_url
            FROM bulletin_stock_metrics m LEFT JOIN market_bulletins b ON b.id = m.bulletin_id ORDER BY m.company_id, m.publish_date');
        $months = $this->column("SELECT DISTINCT DATE_FORMAT(publish_date, '%Y-%m') FROM market_bulletins WHERE publish_date IS NOT NULL");
        $missing = DataReliabilityRules::missingMonths($months);
        $this->checked['historique'] = count($rows) + count($months) + count($missing);

        $orphans = [];
        foreach ($rows as $row) {
            if ($row['company_id'] === null) {
                $orphans[$row['symbol_raw']][] = $row;
            }
        }
        foreach ($orphans as $symbol => $group) {
            $this->add([
                'check' => 'bulletin_symbole', 'id' => md5($symbol), 'domain' => 'historique', 'severity' => 'alerte', 'title' => 'Symbole de bulletin non reconnu',
                'detail' => "« $symbol » ({$group[0]['company_name_raw']}) : " . count($group) . " cours de bulletin rattaché(s) à aucune entreprise, absents de l'historique. À écarter si le titre n'est plus coté.",
                'fields' => [self::field('company_id', 'Entreprise', null, null, 'company')], 'target' => ['type' => 'bulletin_symbol', 'symbol' => $symbol],
                'elements' => array_map(function ($r) { return 'bsm:' . $r['id']; }, $group),
            ]);
        }
        foreach ($missing as $month) {
            $last = date('Y-m-t', strtotime("$month-01"));
            $this->add([
                'check' => 'bulletin_mois_manquant', 'id' => $month, 'domain' => 'historique', 'severity' => 'alerte', 'date' => "$month-01", 'title' => 'Mois sans bulletin officiel',
                'detail' => "Aucun bulletin pour " . self::monthName($month) . " : ce mois manque dans l'historique des cours (saisonnalité, prévisions). À importer sur le serveur : php scripts/import_bulletin_history.php --from=$month-01 --to=$last.",
                'elements' => ["month:$month"],
            ]);
        }

        // Cours des bulletins comparés aux cours enregistrés, ajustés des divisions d'actions.
        $splits = [];
        foreach ($this->rows('SELECT company_id, effective_date, ratio FROM stock_splits WHERE ratio > 0') as $s) {
            $splits[(int) $s['company_id']][] = $s;
        }
        $adjust = function (array $row) use ($splits) {
            $close = (float) $row['close_price'];
            foreach ($splits[(int) $row['company_id']] ?? [] as $s) {
                if ($row['publish_date'] < $s['effective_date']) {
                    $close /= (float) $s['ratio'];
                }
            }
            return $close;
        };
        $quotes = [];
        foreach ($this->rows('SELECT company_id, trading_date, close_price FROM stock_quotes') as $q) {
            $quotes[$q['company_id'] . ':' . $q['trading_date']] = (float) $q['close_price'];
        }
        $firstQuote = [];
        foreach ($this->rows('SELECT company_id, MIN(trading_date) AS d FROM stock_quotes GROUP BY company_id') as $q) {
            $firstQuote[(int) $q['company_id']] = $q['d'];
        }
        $disagree = [];
        $previous = null;
        foreach ($rows as $row) {
            $companyId = (int) $row['company_id'];
            if (!$companyId || !isset($this->companies[$companyId]) || $row['close_price'] <= 0) {
                continue;
            }
            $close = $adjust($row);
            $quote = $quotes[$companyId . ':' . $row['publish_date']] ?? null;
            if ($quote > 0 && abs($close / $quote - 1) > 0.02) {
                $disagree[$companyId][] = [$row, $close, $quote];
            }
            // Avant la première cotation enregistrée, l'historique repose sur les seuls bulletins.
            if ($previous && (int) $previous['company_id'] === $companyId && $row['publish_date'] < ($firstQuote[$companyId] ?? '9999')) {
                $before = $adjust($previous);
                $sessions = DataReliabilityRules::businessDaysAfter($previous['publish_date'], $row['publish_date'], $this->holidays);
                if (DataReliabilityRules::impossibleJump($before, $close, $sessions)) {
                    // Une baisse brutale qui dure est presque toujours une division d'actions : l'enregistrer remet l'historique d'avant à l'échelle.
                    $measured = $before / $close;
                    $ratio = StockSplitService::detectRatio($before, $close) ?? round($measured, 2);
                    $this->add([
                        'check' => 'bulletin_saut', 'id' => $row['id'], 'domain' => 'historique', 'severity' => 'erreur', 'company_id' => $companyId, 'date' => $row['publish_date'],
                        'title' => $measured > 1 ? 'Division d\'actions non enregistrée ?' : 'Saut de cours impossible dans un bulletin',
                        'detail' => sprintf('%s le %s, puis %s le %s (%d séance(s)), soit %s fois %s : la bourse limite la variation à 7,5 %% par séance. ',
                            number_format($before, 2, ',', ' '), $previous['publish_date'], number_format($close, 2, ',', ' '), $row['publish_date'], $sessions,
                            number_format(max($measured, 1 / $measured), 2, ',', ' '), $measured > 1 ? 'moins' : 'plus')
                            . "Tout l'historique d'avant est faussé (saisonnalité, prévisions, performances). Vérifie le rapport (nouvelles actions pour une ancienne) dans l'avis BRVM, puis enregistre la division ; si c'est un cours mal lu, écarte l'alerte.",
                        'fields' => [self::field('ratio', 'Rapport de division (nouvelles actions pour une ancienne)', null, $ratio)],
                        'target' => ['type' => 'split', 'company_id' => $companyId, 'date' => $row['publish_date']],
                        'documents' => [['kind' => 'bulletin', 'id' => (int) $row['bulletin_id'], 'title' => 'Bulletin du ' . $row['publish_date'], 'file_url' => $row['file_url']]],
                        'elements' => ['bsm:' . $row['id']],
                    ]);
                }
            }
            $previous = $row;
        }
        foreach ($disagree as $companyId => $list) {
            $examples = array_map(function ($d) {
                return sprintf('%s : %s contre %s', $d[0]['publish_date'], number_format($d[1], 2, ',', ' '), number_format($d[2], 2, ',', ' '));
            }, array_slice($list, -3));
            $this->add([
                'check' => 'bulletin_cours', 'id' => $companyId, 'domain' => 'historique', 'severity' => 'alerte', 'company_id' => $companyId, 'date' => end($list)[0]['publish_date'],
                'title' => 'Bulletin et cours enregistré en désaccord',
                'detail' => count($list) . ' séance(s) où le cours du bulletin officiel diffère de plus de 2 % du cours enregistré (' . implode(' ; ', $examples) . '). Division d\'actions non enregistrée, ou cours de la synchro faux.',
                'link' => ['to' => '/company?symbol=' . $this->companies[$companyId]['symbol'], 'label' => 'Ouvrir la fiche'],
                'elements' => array_map(function ($d) { return 'bsm:' . $d[0]['id']; }, $list),
            ]);
        }
    }

    private static function monthName(string $month): string {
        $names = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
        return $names[(int) substr($month, 5, 2) - 1] . ' ' . substr($month, 0, 4);
    }

    // --- Facteurs de marché

    private function checkFactors(): void {
        $rows = $this->rows('SELECT v.factor_id, v.value_date, v.value, f.code, f.name, f.frequency FROM market_factor_values v
            JOIN market_factors f ON f.id = v.factor_id ORDER BY v.factor_id, v.value_date');
        $this->checked['facteurs'] = count($rows);
        $previous = null;
        foreach ($rows as $row) {
            $value = (float) $row['value'];
            $common = [
                'id' => $row['factor_id'] . ':' . $row['value_date'], 'domain' => 'facteurs', 'date' => $row['value_date'],
                'target' => ['type' => 'row', 'table' => 'market_factor_values', 'key' => ['factor_id' => (int) $row['factor_id'], 'value_date' => $row['value_date']]],
                'fields' => [self::field('value', $row['name'], $value)],
                'link' => ['to' => '/market-factors', 'label' => 'Voir les facteurs'],
            ];
            if ($value <= 0) {
                $this->add($common + ['check' => 'facteur_nul', 'severity' => 'erreur', 'title' => 'Valeur nulle ou négative', 'detail' => "{$row['name']} au {$row['value_date']}."]);
            } elseif ($previous && $previous['factor_id'] === $row['factor_id'] && $previous['value'] > 0) {
                // Un cours de matière première peut bouger fort d'un mois sur l'autre, rarement de moitié ; le change, de quelques pour cent.
                $limit = $row['frequency'] === 'quotidien' ? 1.1 : 1.6;
                $ratio = $value / (float) $previous['value'];
                if ($ratio > $limit || $ratio < 1 / $limit) {
                    $this->add($common + [
                        'check' => 'facteur_saut', 'severity' => 'alerte', 'title' => 'Saut de valeur invraisemblable',
                        'detail' => sprintf('%s : %s le %s, puis %s le %s. Unité changée à la source ou valeur mal lue.',
                            $row['name'], number_format((float) $previous['value'], 2, ',', ' '), $previous['value_date'], number_format($value, 2, ',', ' '), $row['value_date']),
                    ]);
                }
            }
            $previous = $row;
        }
    }

    // --- Annonces et actualités

    private function checkAnnouncements(): void {
        $total = (int) $this->column('SELECT COUNT(*) FROM issuer_announcements')[0];
        $news = $this->rows("SELECT COUNT(*) AS n, SUM(content_status = 'echec') AS failed,
            SUM(NOT EXISTS (SELECT 1 FROM market_news_companies l WHERE l.news_id = n.id)) AS unlinked FROM market_news n")[0];
        $this->checked['actualites'] = $total + (int) $news['n'];
        // Un État ou un émetteur d'obligations n'a pas de fiche : seules les annonces d'actionnaires (assemblée, dividende, seuil) comptent.
        foreach ($this->rows("SELECT company_name_raw, COUNT(*) AS n, MAX(publish_date) AS last_date, MAX(title) AS example,
                SUM(announcement_type IN ('convocations_ag', 'paiement_dividendes', 'franchissements_seuil', 'projets_resolution')) AS equity FROM issuer_announcements
                WHERE company_id IS NULL AND company_name_raw IS NOT NULL AND company_name_raw <> '' GROUP BY company_name_raw ORDER BY n DESC") as $row) {
            $this->add([
                'check' => 'annonce_non_rattachee', 'id' => md5($row['company_name_raw']), 'domain' => 'actualites', 'severity' => $row['equity'] > 0 ? 'alerte' : 'info', 'date' => $row['last_date'],
                'title' => 'Annonces rattachées à aucune entreprise',
                'detail' => "« {$row['company_name_raw']} » : {$row['n']} annonce(s) (convocations, dividendes, notations…) absentes des fiches. Exemple : {$row['example']}. À écarter si l'émetteur n'est pas coté.",
                'fields' => [self::field('company_id', 'Entreprise', null, null, 'company')], 'target' => ['type' => 'announcements', 'name' => $row['company_name_raw']],
                'elements' => array_map(function ($i) { return "announcement:$i"; }, $this->column('SELECT id FROM issuer_announcements WHERE company_id IS NULL AND company_name_raw = ?', [$row['company_name_raw']])),
            ]);
        }
        if ($news['failed'] > 0) {
            $this->add([
                'check' => 'actualites_illisibles', 'id' => 'contenu', 'domain' => 'actualites', 'severity' => 'info', 'title' => 'Articles non lus',
                'detail' => "{$news['failed']} article(s) dont le texte n'a pas pu être récupéré : seul le titre est utilisé.",
            ]);
        }
    }

    // --- Mises à jour

    /** Chaque source doit avoir été mise à jour récemment : sinon tout ce qui en dépend est périmé. */
    private function checkFreshness(): void {
        $today = date('Y-m-d');
        $one = function (string $sql) {
            $value = $this->column($sql)[0] ?? null;
            return $value ? substr($value, 0, 10) : null;
        };
        $lastQuote = $one('SELECT MAX(trading_date) FROM stock_quotes');
        $lastBulletin = $one('SELECT MAX(publish_date) FROM market_bulletins');
        $cron = 'Mis à jour par la synchro (cron_sync_brvm.php) à chaque passage : vérifier qu\'elle tourne.';
        $bulletinStep = 'Importé par la synchro (cron_sync_brvm.php, étape « Bulletin officiel ») après 19 h les jours de bourse : vérifier qu\'elle tourne le soir.';
        // [id, libellé, dernière date, retard permis en jours ouvrés, ce qui en dépend, comment c'est mis à jour, référence (null = aujourd'hui)]
        $sources = [
            ['cours', 'Cours des actions', $lastQuote, 1, 'tous les écrans de cours, alertes, signaux', $cron],
            ['indices', 'Indices', $one('SELECT MAX(trading_date) FROM index_values'), 1, 'performance du marché, comparaisons', $cron],
            ['intraday', 'Cours en séance', $one('SELECT MAX(quote_datetime) FROM intraday_quotes'), 1, 'suivi en séance, VWAP', $cron],
            ['bulletins', 'Bulletins officiels', $lastBulletin, 2, 'PER, rendements, opérations sur titres', 'Repérés sur brvm.org par la synchro toutes les 2 heures : vérifier qu\'elle tourne.'],
            ['per', 'PER, rendements et cours définitifs', $one('SELECT MAX(trading_date) FROM stock_daily_metrics'), 2, 'classements, filtres de valorisation', $bulletinStep],
            ['carnet', "Carnet d'ordres", $one('SELECT MAX(snapshot_datetime) FROM order_book_snapshots'), 2, 'liquidité, écarts achat / vente', $bulletinStep . ' Il est lu dans le même bulletin que les PER.'],
            ['actualites', 'Actualités', $one('SELECT MAX(published_at) FROM market_news'), 5, 'fil d\'actualités, étude des sociétés', 'Relevées par la synchro toutes les 3 heures.'],
            ['annonces', 'Annonces des émetteurs', $one('SELECT MAX(publish_date) FROM issuer_announcements'), 20, 'convocations, dividendes, notations',
                'La synchro ne les relève pas : bouton « Découvrir les annonces » de l\'écran Opérations sur titres.'],
            ['rapports', 'Rapports des sociétés', $one('SELECT MAX(publish_date) FROM company_reports'), 40, 'fondamentaux, comptes', 'Repérés par la synchro, deux sociétés par passage, à tour de rôle.'],
            ['indicateurs', 'Indicateurs techniques', $one('SELECT MAX(trading_date) FROM technical_indicators'), 0, 'signaux techniques', 'Recalculés par la synchro après chaque relevé des cours.', $lastQuote],
            ['secteurs', 'Classements par secteur', $one('SELECT MAX(session_date) FROM sector_score_history'), 0, 'leaders par secteur', 'Recalculés par la synchro après chaque relevé des cours.', $lastQuote],
        ];
        foreach ($this->rows("SELECT code, name, frequency, last_synced_at, (SELECT MAX(value_date) FROM market_factor_values v WHERE v.factor_id = f.id) AS last_date
                FROM market_factors f WHERE frequency <> 'decision'") as $factor) {
            // Les séries mensuelles paraissent avec un à deux mois de décalage.
            $sources[] = ['facteur_' . $factor['code'], $factor['name'], $factor['last_date'], $factor['frequency'] === 'quotidien' ? 5 : 50, 'facteurs de marché des sociétés exposées',
                'Relevé une fois par jour par la synchro (Banque mondiale, BCE, BCEAO).', null, $factor['last_synced_at']];
        }
        $this->checked['fraicheur'] = count($sources);
        foreach ($sources as $source) {
            list($id, $label, $last, $allowed, $uses, $how) = $source;
            $reference = $source[6] ?? $today;
            $lag = $last && $reference ? DataReliabilityRules::businessDaysAfter($last, $reference, $this->holidays) : null;
            if ($last !== null && $lag <= $allowed) {
                continue;
            }
            // Relevé réussi il y a moins de trois jours : c'est la source qui n'a rien publié de plus récent, la synchro n'y peut rien.
            $synced = $source[7] ?? null;
            $sourceLate = $synced && DataReliabilityRules::businessDaysAfter(substr($synced, 0, 10), $today, $this->holidays) <= 2;
            $this->add([
                'check' => 'fraicheur', 'id' => $id, 'domain' => 'fraicheur', 'severity' => $sourceLate ? 'info' : 'alerte', 'date' => $last,
                'title' => $sourceLate ? "$label : la source publie en retard" : "$label : pas à jour",
                'detail' => $last === null ? "Aucune donnée. $how Sert à : $uses."
                    : (isset($source[6]) ? "Calculé jusqu'au $last, alors que les données d'origine vont jusqu'au $reference. $how Sert à : $uses."
                        : ($sourceLate ? "Dernière valeur publiée : $last. Relevé fait le " . substr($synced, 0, 10) . " sans valeur plus récente : la source n'a pas encore publié les mois suivants. Sert à : $uses."
                            : "Dernière donnée le $last, soit $lag jour(s) ouvré(s) de retard (au plus $allowed attendu(s)). $how Sert à : $uses.")),
                'elements' => ["source:$id"],
            ]);
        }
        foreach ($this->rows("SELECT s.sync_type, s.started_at, s.error_message FROM sync_logs s
                JOIN (SELECT sync_type, MAX(id) AS id FROM sync_logs GROUP BY sync_type) last ON last.id = s.id WHERE s.sync_status = 'failed'") as $row) {
            $this->add([
                'check' => 'synchro_echec', 'id' => $row['sync_type'], 'domain' => 'fraicheur', 'severity' => 'erreur', 'date' => substr($row['started_at'], 0, 10),
                'title' => "Dernière synchro « {$row['sync_type']} » en échec", 'detail' => mb_substr((string) $row['error_message'], 0, 300) ?: 'Sans message d\'erreur.',
                'elements' => ['sync:' . $row['sync_type']],
            ]);
        }
    }

    // --- Indices

    private function checkIndices(): void {
        $indices = $this->rows('SELECT i.*, COUNT(v.id) AS n FROM market_indices i LEFT JOIN index_values v ON v.index_id = i.id WHERE i.active = 1 GROUP BY i.id');
        foreach ($indices as $index) {
            foreach ($indices as $other) {
                if ($other['id'] !== $index['id'] && $other['name'] === $index['name'] && $other['n'] > $index['n']) {
                    $this->add([
                        'check' => 'indice_double', 'id' => $index['id'], 'domain' => 'indices', 'severity' => 'erreur', 'title' => 'Indice en double',
                        'detail' => "{$index['code']} ({$index['n']} valeur(s)) fait doublon avec {$other['code']} ({$other['n']} valeurs). La correction le désactive.",
                        'fields' => [self::field('active', 'Actif (1 = oui, 0 = non)', 1, 0)], 'confidence' => 'haute',
                        'target' => ['type' => 'row', 'table' => 'market_indices', 'key' => ['id' => (int) $index['id']]],
                    ]);
                    break;
                }
            }
        }

        foreach ($this->rows('SELECT i.id, i.code, SUM(c.weight) AS total, COUNT(*) AS n FROM index_composition c JOIN market_indices i ON i.id = c.index_id
                WHERE c.active = 1 AND i.active = 1 GROUP BY i.id') as $composition) {
            if (abs($composition['total'] - 100) > 1) {
                $this->add([
                    'check' => 'indice_poids', 'id' => $composition['id'], 'domain' => 'indices', 'severity' => 'alerte', 'title' => 'Poids des valeurs de l\'indice',
                    'detail' => sprintf('%s : les poids de ses %d valeurs font %s %% au lieu de 100 %%.', $composition['code'], $composition['n'], number_format($composition['total'], 2, ',', ' ')),
                ]);
            }
        }

        $fakeDates = [];
        foreach ($this->issues as $issue) {
            if ($issue['check'] === 'fausse_seance') {
                $fakeDates[$issue['date']] = true;
            }
        }
        $values = $this->rows('SELECT v.*, i.code FROM index_values v JOIN market_indices i ON i.id = v.index_id WHERE i.active = 1 ORDER BY v.index_id, v.trading_date');
        $sessions = array_flip($this->column('SELECT DISTINCT trading_date FROM stock_quotes ORDER BY trading_date'));
        $order = array_flip(array_keys($sessions));
        $this->checked['indices'] = count($values);
        $previous = null;
        $isFirst = false;
        foreach ($values as $v) {
            if (isset($fakeDates[$v['trading_date']])) {
                continue;
            }
            $gap = $previous && $previous['index_id'] === $v['index_id'] ? ($order[$v['trading_date']] ?? 0) - ($order[$previous['trading_date']] ?? 0) : null;
            $fake = $previous ? count(array_filter(array_keys($fakeDates), function ($d) use ($previous, $v) { return $d > $previous['trading_date'] && $d < $v['trading_date']; })) : 0;
            // Seulement entre deux séances qui se suivent : un trou explique un écart.
            if ($gap !== null && $gap - $fake === 1 && $previous['close_value'] > 0 && !$this->missingBetween($previous['trading_date'], $v['trading_date'])) {
                $computed = ($v['close_value'] / $previous['close_value'] - 1) * 100;
                if (abs($computed - $v['variation_percent']) > 0.1) {
                    // Première valeur de la série : c'est elle qui est fausse, rien avant ne la confirme.
                    $row = $isFirst ? $previous : $v;
                    $this->add([
                        'check' => 'indice_variation', 'id' => $row['id'], 'domain' => 'indices', 'severity' => 'alerte', 'date' => $row['trading_date'], 'title' => "Variation d'indice incohérente",
                        'detail' => sprintf('%s : %s %% enregistré, %s %% entre les deux clôtures.', $v['code'], number_format($v['variation_percent'], 2, ',', ' '), number_format($computed, 2, ',', ' ')),
                        'fields' => $isFirst ? [self::field('close_value', 'Clôture', $row['close_value'], round($v['close_value'] / (1 + $v['variation_percent'] / 100), 2))]
                            : [self::field('close_value', 'Clôture', $v['close_value']), self::field('variation_percent', 'Variation (%)', $v['variation_percent'])],
                        'confidence' => $isFirst ? 'moyenne' : null,
                        'target' => ['type' => 'row', 'table' => 'index_values', 'key' => ['id' => (int) $row['id']]],
                    ]);
                }
            }
            $isFirst = !$previous || $previous['index_id'] !== $v['index_id'];
            $previous = $v;
        }
    }

    private function missingBetween(string $from, string $to): bool {
        foreach ($this->issues as $issue) {
            if ($issue['check'] === 'seance_manquante' && $issue['date'] > $from && $issue['date'] < $to) {
                return true;
            }
        }
        return false;
    }

    // ------------------------------------------------------------------ Correction

    /**
     * @param array $items [{key, fingerprint, values: {champ: valeur}}]
     * @return array{applied: int, errors: array}
     */
    public function apply(array $items, ?string $note = null): array {
        $byKey = [];
        foreach ($this->collect() as $issue) {
            $byKey[$issue['key']] = $issue;
        }
        $applied = 0;
        $errors = [];
        foreach ($items as $item) {
            $issue = $byKey[$item['key'] ?? ''] ?? null;
            $this->pdo->beginTransaction();
            try {
                if (!$issue || $issue['fingerprint'] !== ($item['fingerprint'] ?? '')) {
                    throw new InvalidArgumentException('La donnée a changé depuis le contrôle : relance-le.');
                }
                if (!$issue['target']) {
                    throw new InvalidArgumentException("Cette alerte ne se corrige pas depuis cet écran.");
                }
                $values = $this->validate($issue, is_array($item['values'] ?? null) ? $item['values'] : []);
                $changes = $this->write($issue, $values);
                if (!$changes) {
                    throw new InvalidArgumentException('Aucune valeur modifiée.');
                }
                $summary = [];
                foreach ($issue['fields'] as $field) {
                    if (array_key_exists($field['name'], $values)) {
                        $summary[] = ['label' => $field['label'], 'before' => $field['current'], 'after' => $values[$field['name']]];
                    }
                }
                $this->run('INSERT INTO data_corrections (issue_key, title, summary, changes, note, admin_user_id) VALUES (?, ?, ?, ?, ?, ?)', [
                    $issue['key'], mb_substr(implode(' — ', array_filter([$issue['symbol'], $issue['title'], $issue['date']])), 0, 500),
                    json_encode($summary, JSON_UNESCAPED_UNICODE), json_encode($changes, JSON_UNESCAPED_UNICODE), $note ?: null, $this->userId,
                ]);
                $this->pdo->commit();
                $applied++;
            } catch (Exception $e) {
                $this->pdo->rollBack();
                $errors[] = ['key' => $item['key'] ?? '', 'message' => $e instanceof PDOException ? 'Valeur refusée par la base de données.' : $e->getMessage()];
                if ($e instanceof PDOException) {
                    error_log('Fiabilité des données : ' . $e->getMessage());
                }
            }
        }
        $this->rebuildIndicators();
        return ['applied' => $applied, 'errors' => $errors];
    }

    /** Ne garde que les champs de l'alerte réellement modifiés, avec un type valide. */
    private function validate(array $issue, array $values): array {
        $clean = [];
        foreach ($issue['fields'] as $field) {
            if (!array_key_exists($field['name'], $values)) {
                continue;
            }
            $value = $values[$field['name']];
            $value = is_string($value) ? trim($value) : $value;
            if ($value === '' || $value === null) {
                // Vider un chiffre faux est permis dans un rapport (« non renseigné »), pas dans une table de cours.
                if ($issue['target']['type'] !== 'report') {
                    throw new InvalidArgumentException("{$field['label']} : valeur requise.");
                }
                $value = null;
            } elseif ($field['type'] === 'date') {
                $date = DateTime::createFromFormat('!Y-m-d', (string) $value);
                if (!$date || $date->format('Y-m-d') !== $value) {
                    throw new InvalidArgumentException("{$field['label']} : date invalide.");
                }
            } elseif ($field['type'] === 'company') {
                if (!isset($this->companies[(int) $value])) {
                    throw new InvalidArgumentException('Entreprise inconnue.');
                }
                $value = (int) $value;
            } elseif ($field['type'] === 'text') {
                $value = (string) $value;
                if ($field['name'] === 'isin_code' && !preg_match('/^[A-Z]{2}[A-Z0-9]{9}\d$/', $value)) {
                    throw new InvalidArgumentException('Code ISIN : 12 caractères attendus (ex. CI0000000001).');
                }
            } else {
                if (!is_numeric($value)) {
                    throw new InvalidArgumentException("{$field['label']} : nombre invalide.");
                }
                $value = (float) $value;
            }
            if ($value !== $field['current']) {
                $clean[$field['name']] = $value;
            }
        }
        return $clean;
    }

    private function write(array $issue, array $values): array {
        $target = $issue['target'];
        switch ($target['type']) {
            case 'report':
                return $values ? $this->writeReport($target['report_id'], $issue, $values) : [];
            case 'session':
                return $this->removeSession($target['date']);
            case 'holiday':
                return [$this->insert('market_holidays', ['holiday_date' => $target['date'], 'reason' => 'Jour de fermeture (écran Fiabilité des données)'], ['holiday_date'])];
            case 'operations':
                return $values ? $this->link('market_bulletin_corporate_actions', 'company_name_raw', $target['name'], $values['company_id'], true) : [];
            case 'announcements':
                return $values ? $this->link('issuer_announcements', 'company_name_raw', $target['name'], $values['company_id'], true) : [];
            case 'split':
                if (empty($values['ratio']) || $values['ratio'] <= 0) {
                    throw new InvalidArgumentException('Rapport de division : nombre positif attendu.');
                }
                $source = 'Écran Fiabilité des données : saut de cours du bulletin du ' . $target['date'];
                return [$this->insert('stock_splits', ['company_id' => $target['company_id'], 'effective_date' => $target['date'], 'ratio' => $values['ratio'], 'source' => $source], ['company_id', 'effective_date'])];
            case 'bulletin_symbol':
                return $values ? $this->link('bulletin_stock_metrics', 'symbol_raw', $target['symbol'], $values['company_id'], false) : [];
            default:
                return $values ? [$this->writeRow($target['table'], $target['key'], $values)] : [];
        }
    }

    /** Rattache à une entreprise toutes les lignes orphelines portant ce nom ou ce symbole. */
    private function link(string $table, string $column, string $name, int $companyId, bool $withConfidence): array {
        $changes = [];
        $values = ['company_id' => $companyId] + ($withConfidence ? ['match_confidence' => 'manuel'] : []);
        foreach ($this->column("SELECT id FROM `$table` WHERE company_id IS NULL AND `$column` = ?", [$name]) as $id) {
            $changes[] = $this->update($table, ['id' => (int) $id], $values);
        }
        return $changes;
    }

    private function writeRow(string $table, array $key, array $values): array {
        if ($table === 'stock_quotes') {
            $row = array_merge($this->rows('SELECT * FROM stock_quotes WHERE id = ? FOR UPDATE', [$key['id']])[0], $values);
            foreach (['close_price', 'previous_close'] as $field) {
                if ($row[$field] <= 0) {
                    throw new InvalidArgumentException('Un cours doit être supérieur à zéro.');
                }
            }
            // La variation en francs découle des deux clôtures : jamais laissée en désaccord.
            $values['variation_value'] = round($row['close_price'] - $row['previous_close'], 2);
            $this->pricesChanged($row, $values);
        }
        return $this->update($table, $key, $values);
    }

    /**
     * Enregistre les chiffres corrigés dans l'analyse « manuel » du rapport,
     * copie complète de l'analyse utilisée jusque-là (textes et date de cours
     * compris). Toujours réinsérée : l'application retient l'id le plus élevé.
     */
    private function writeReport(int $reportId, array $issue, array $values): array {
        $source = $this->latestAnalyses($reportId)[0];
        $details = json_decode($source['details'], true);
        foreach ($values as $name => $value) {
            $section = in_array($name, ['shares_outstanding', 'eps', 'pe_ratio'], true) ? 'valuation_assessment' : 'key_financials';
            $current = $details[$section][$name] ?? null;
            foreach ($issue['fields'] as $field) {
                if ($field['name'] === $name && (is_numeric($current) ? (float) $current : $current) !== $field['current']) {
                    throw new InvalidArgumentException("{$field['label']} vient d'être modifié par une autre correction : relance le contrôle.");
                }
            }
            $details[$section][$name] = $value;
        }
        if (strpos((string) ($details['data_quality_note'] ?? ''), 'Chiffres corrigés') === false) {
            $details['data_quality_note'] = trim("Chiffres corrigés depuis l'écran Fiabilité des données. " . ($details['data_quality_note'] ?? ''));
        }

        $changes = [];
        foreach ($this->column("SELECT id FROM company_report_analyses WHERE report_id = ? AND provider = 'manuel'", [$reportId]) as $id) {
            $changes[] = $this->remove('company_report_analyses', ['id' => (int) $id]);
        }
        $changes[] = $this->insert('company_report_analyses', [
            'report_id' => $reportId, 'company_id' => $source['company_id'], 'provider' => 'manuel', 'model' => 'manuel',
            'market_context_date' => $source['market_context_date'], 'summary' => $source['summary'],
            'details' => json_encode($details, JSON_UNESCAPED_UNICODE), 'status' => 'success',
            'rating' => $source['rating'], 'notes' => $source['notes'],
        ], ['id']);
        return $changes;
    }

    private function removeSession(string $date): array {
        $changes = [];
        foreach (self::SESSION_TABLES as $table) {
            $keys = $this->primaryKey($table);
            foreach ($this->rows("SELECT * FROM $table WHERE trading_date = ?", [$date]) as $row) {
                if ($table === 'stock_quotes') {
                    $this->pricesChanged($row, $row);
                }
                $changes[] = ['table' => $table, 'key' => array_intersect_key($row, array_flip($keys)), 'before' => $row, 'after' => null];
            }
            $this->run("DELETE FROM $table WHERE trading_date = ?", [$date]);
        }
        if (!$this->rows('SELECT 1 FROM market_holidays WHERE holiday_date = ?', [$date])) {
            $changes[] = $this->insert('market_holidays', ['holiday_date' => $date, 'reason' => 'Séance recopiée de la veille, retirée'], ['holiday_date']);
        }
        return $changes;
    }

    // ------------------------------------------------------------------ Journal

    public function corrections(int $limit = 200): array {
        $rows = $this->rows('SELECT c.id, c.title, c.summary, c.note, c.created_at, c.reverted_at, u.username FROM data_corrections c
            LEFT JOIN admin_users u ON u.id = c.admin_user_id ORDER BY c.id DESC LIMIT ' . $limit);
        return array_map(function ($row) {
            $row['id'] = (int) $row['id'];
            $row['summary'] = json_decode($row['summary'] ?? '[]', true) ?: [];
            return $row;
        }, $rows);
    }

    /** Rétablit l'état d'avant, sauf si une valeur a été modifiée depuis : elle ne doit pas être écrasée. */
    public function undo(int $id): void {
        $this->pdo->beginTransaction();
        try {
            $row = $this->rows('SELECT * FROM data_corrections WHERE id = ? FOR UPDATE', [$id])[0] ?? null;
            if (!$row) {
                throw new InvalidArgumentException('Correction introuvable.');
            }
            if ($row['reverted_at']) {
                throw new InvalidArgumentException('Cette correction est déjà annulée.');
            }
            foreach (array_reverse(json_decode($row['changes'], true)) as $change) {
                $this->revert($change);
            }
            $this->run('UPDATE data_corrections SET reverted_at = NOW() WHERE id = ?', [$id]);
            $this->pdo->commit();
        } catch (Exception $e) {
            $this->pdo->rollBack();
            throw $e;
        }
        $this->rebuildIndicators();
    }

    private function revert(array $change): void {
        list($where, $params) = $this->where($change['key']);
        $table = $change['table'];
        $current = $this->rows("SELECT * FROM `$table` WHERE $where FOR UPDATE", $params)[0] ?? null;
        if ($change['after'] !== null) {
            foreach ($change['after'] as $column => $value) {
                if (!$current || (string) $current[$column] !== (string) $value) {
                    throw new InvalidArgumentException("La donnée a été modifiée après cette correction (annule d'abord la plus récente).");
                }
            }
        }
        if ($change['before'] === null) {
            $this->run("DELETE FROM `$table` WHERE $where", $params);
        } elseif ($change['after'] === null) {
            // Les indicateurs sont recalculés après coup : la ligne peut déjà exister de nouveau.
            if ($current) {
                throw new InvalidArgumentException('Une donnée a été recréée depuis à la même place.');
            }
            $this->insert($table, $change['before'], array_keys($change['key']));
            if ($table === 'stock_quotes') {
                $this->pricesChanged($change['before'], $change['before']);
            }
        } else {
            $this->update($table, $change['key'], $change['before']);
            if ($table === 'stock_quotes') {
                $this->pricesChanged($current, $change['before']);
            }
        }
    }

    public function ignore(array $items, ?string $note): int {
        $count = 0;
        foreach ($items as $item) {
            if (!empty($item['key']) && preg_match('/^[a-f0-9]{32}$/', $item['fingerprint'] ?? '')) {
                $this->run('REPLACE INTO data_reliability_ignored (issue_key, fingerprint, note, admin_user_id) VALUES (?, ?, ?, ?)',
                    [mb_substr($item['key'], 0, 190), $item['fingerprint'], $note ? mb_substr($note, 0, 500) : null, $this->userId]);
                $count++;
            }
        }
        return $count;
    }

    public function restore(string $key): void {
        $this->run('DELETE FROM data_reliability_ignored WHERE issue_key = ?', [$key]);
    }

    // ------------------------------------------------------------------ Accès base

    /** Les indicateurs ne dépendent que de ces colonnes : inutile de les recalculer pour une clôture précédente. */
    private function pricesChanged(array $quote, array $changed): void {
        if (array_intersect_key($changed, array_flip(['close_price', 'high_price', 'low_price', 'volume']))) {
            $id = (int) $quote['company_id'];
            $this->toRebuild[$id] = min($this->toRebuild[$id] ?? $quote['trading_date'], $quote['trading_date']);
        }
    }

    private function rebuildIndicators(): void {
        if ($this->toRebuild) {
            $calculator = new TechnicalIndicatorsCalculator($this->crud);
            foreach ($this->toRebuild as $companyId => $from) {
                $calculator->rebuildCompany($companyId, $from);
            }
            $this->toRebuild = [];
        }
    }

    private function run(string $sql, array $params = []): PDOStatement {
        $statement = $this->pdo->prepare($sql);
        $statement->execute($params);
        return $statement;
    }

    private function rows(string $sql, array $params = []): array {
        return $this->run($sql, $params)->fetchAll(PDO::FETCH_ASSOC);
    }

    private function column(string $sql, array $params = []): array {
        return $this->run($sql, $params)->fetchAll(PDO::FETCH_COLUMN);
    }

    private function where(array $key): array {
        return [implode(' AND ', array_map(function ($c) { return "`$c` = ?"; }, array_keys($key))), array_values($key)];
    }

    private function primaryKey(string $table): array {
        return array_column($this->rows("SHOW KEYS FROM `$table` WHERE Key_name = 'PRIMARY'"), 'Column_name');
    }

    /** Met à jour une ligne et renvoie l'avant/après relu en base (arrondis de la base compris). */
    private function update(string $table, array $key, array $values): array {
        list($where, $params) = $this->where($key);
        $columns = array_flip(array_keys($values));
        $before = $this->rows("SELECT * FROM `$table` WHERE $where FOR UPDATE", $params)[0] ?? null;
        if (!$before) {
            throw new InvalidArgumentException('Donnée introuvable : relance le contrôle.');
        }
        $set = implode(', ', array_map(function ($c) { return "`$c` = ?"; }, array_keys($values)));
        $this->run("UPDATE `$table` SET $set WHERE $where", array_merge(array_values($values), $params));
        $after = $this->rows("SELECT * FROM `$table` WHERE $where", $params)[0];
        return ['table' => $table, 'key' => $key, 'before' => array_intersect_key($before, $columns), 'after' => array_intersect_key($after, $columns)];
    }

    private function insert(string $table, array $values, array $keyColumns): array {
        $columns = implode(', ', array_map(function ($c) { return "`$c`"; }, array_keys($values)));
        $this->run("INSERT INTO `$table` ($columns) VALUES (" . implode(', ', array_fill(0, count($values), '?')) . ')', array_values($values));
        $key = $keyColumns === ['id'] && !isset($values['id']) ? ['id' => (int) $this->pdo->lastInsertId()] : array_intersect_key($values, array_flip($keyColumns));
        // `after` : de quoi détecter une modification ultérieure avant d'annuler.
        return ['table' => $table, 'key' => $key, 'before' => null, 'after' => isset($values['details']) ? ['details' => $values['details']] : []];
    }

    private function remove(string $table, array $key): array {
        list($where, $params) = $this->where($key);
        $before = $this->rows("SELECT * FROM `$table` WHERE $where FOR UPDATE", $params)[0];
        $this->run("DELETE FROM `$table` WHERE $where", $params);
        return ['table' => $table, 'key' => $key, 'before' => $before, 'after' => null];
    }
}
