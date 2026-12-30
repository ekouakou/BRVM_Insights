<?php
require_once __DIR__ . '/PriceAlertRules.php';
require_once __DIR__ . '/MarketAnalytics.php';

/**
 * Calcule les alertes de prix après chaque synchronisation des cours
 * (cron_sync_brvm.php, bouton « Synchroniser maintenant ») ou à la demande
 * (cron_price_alerts.php, écran Alertes de prix) :
 *  - alertes automatiques de PriceAlertRules, pour toutes les sociétés ;
 *  - seuils saisis à la main par société (table price_alerts).
 *
 * Relançable sans risque : une alerte existe une seule fois par société, règle
 * et séance, et n'est notifiée qu'une fois.
 *
 * Compatible PHP 7.4.
 */
class PriceAlertService {
    /** Séances réexaminées à chaque passage : le bulletin officiel corrige parfois un cours après coup. */
    const REVIEW_SESSIONS = 5;
    /** Séances reconstituées au premier passage et après un changement de réglage : un an, la profondeur de l'historique affiché. */
    const HISTORY_SESSIONS = 250;
    const MAX_NOTIFICATION_LINES = 15;

    private $crud;
    private $pdo;

    public function __construct($crud) {
        $this->crud = $crud;
        $this->pdo = $crud->getPdo();
        // Les échecs SQL doivent se voir dans le journal du cron, pas passer pour « aucune alerte ».
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    }

    /**
     * @return array{busy: bool, session_date: ?string, new: int, targets: array{triggered: array, checked_count: int}}
     */
    public function run(?int $sessions = null): array {
        $result = ['busy' => false, 'session_date' => null, 'new' => 0, 'targets' => ['triggered' => [], 'checked_count' => 0]];
        if (!$this->lock()) {
            return ['busy' => true] + $result;
        }
        try {
            $result['targets'] = $this->checkTargets();
            return array_merge($result, $this->detect($sessions));
        } finally {
            $this->unlock();
        }
    }

    private function detect(?int $sessions): array {
        $thresholds = [];
        foreach ($this->rules() as $rule) {
            if ($rule['enabled']) {
                $thresholds[$rule['key']] = $rule['threshold'];
            }
        }
        $empty = !$this->pdo->query('SELECT 1 FROM price_alert_events LIMIT 1')->fetchColumn();
        $sessions = $sessions ?? ($empty ? self::HISTORY_SESSIONS : self::REVIEW_SESSIONS);
        $analytics = new MarketAnalytics($this->crud);
        $last = $analytics->sessionsAgo(1);
        if ($last === null) {
            return ['session_date' => null, 'new' => 0];
        }
        $dates = $this->pdo->query('SELECT DISTINCT trading_date FROM stock_quotes ORDER BY trading_date DESC LIMIT ' . (int) $sessions)->fetchAll(PDO::FETCH_COLUMN);
        $first = end($dates);

        $known = [];
        $select = $this->pdo->prepare('SELECT id, company_id, rule_key, session_date, notified_at FROM price_alert_events WHERE session_date >= ?');
        $select->execute([$first]);
        foreach ($select->fetchAll(PDO::FETCH_ASSOC) as $event) {
            $known[$event['company_id'] . '|' . $event['rule_key'] . '|' . $event['session_date']] = $event;
        }

        $new = 0;
        $now = date('Y-m-d H:i:s');
        $this->pdo->beginTransaction();
        try {
            $save = $this->pdo->prepare(
                'INSERT INTO price_alert_events (company_id, rule_key, session_date, direction, message, close_price, detected_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE message = VALUES(message), close_price = VALUES(close_price), still_valid = 1'
            );
            foreach ($this->loadSeries($last) as $companyId => $series) {
                for ($i = count($series['dates']) - 1; $i >= 0 && $series['dates'][$i] >= $first; $i--) {
                    foreach (PriceAlertRules::evaluate($series, $thresholds, $i) as $rule => $message) {
                        $key = "$companyId|$rule|" . $series['dates'][$i];
                        $new += isset($known[$key]) ? 0 : 1;
                        unset($known[$key]);
                        $save->execute([$companyId, $rule, $series['dates'][$i], PriceAlertRules::RULES[$rule]['direction'], $message, $series['closes'][$i], $now]);
                    }
                }
            }
            // Ce qui n'est plus vrai au dernier cours disparaît, sauf si la notification est déjà partie : l'écran le dit alors.
            $delete = $this->pdo->prepare('DELETE FROM price_alert_events WHERE id = ?');
            $withdraw = $this->pdo->prepare('UPDATE price_alert_events SET still_valid = 0 WHERE id = ?');
            foreach ($known as $event) {
                ($event['notified_at'] === null ? $delete : $withdraw)->execute([$event['id']]);
            }
            $this->pdo->prepare('UPDATE price_alert_rules SET checked_at = ?')->execute([$now]);
            $this->pdo->commit();
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
        return ['session_date' => $last, 'new' => $new];
    }

    /** Cours de chaque société cotée ; un titre suspendu a un cours figé. */
    private function loadSeries(string $last): array {
        $rows = $this->pdo->query(
            "SELECT q.company_id, q.trading_date, q.close_price, q.volume, q.variation_percent
             FROM stock_quotes q JOIN companies c ON c.id = q.company_id
             WHERE c.active = 1 AND c.listing_status = 'cotee' AND q.close_price > 0
             ORDER BY q.company_id, q.trading_date"
        );
        $series = [];
        foreach ($rows as $q) {
            $id = (int) $q['company_id'];
            $series[$id]['dates'][] = $q['trading_date'];
            $series[$id]['closes'][] = (float) $q['close_price'];
            $series[$id]['volumes'][] = (int) $q['volume'];
            $series[$id]['variations'][] = $q['variation_percent'] !== null ? (float) $q['variation_percent'] : null;
        }
        $dividends = (new MarketAnalytics($this->crud))->dividends('1900-01-01', $last);
        foreach ($series as $id => $s) {
            $series[$id]['dividends'] = $dividends[$id] ?? [];
            $series[$id]['rsi'] = TechnicalIndicatorsCalculator::rsiSeries($s['closes']);
        }
        return $series;
    }

    /** Compare les seuils saisis à la main au dernier cours connu. */
    private function checkTargets(): array {
        $alerts = $this->pdo->query(
            'SELECT pa.id, pa.alert_type, pa.target_price, pa.target_percent, c.symbol, c.name,
                    sq.close_price AS current_price, sq.variation_percent AS current_variation
             FROM price_alerts pa
             JOIN companies c ON c.id = pa.company_id
             LEFT JOIN stock_quotes sq ON sq.company_id = pa.company_id
                AND sq.trading_date = (SELECT MAX(trading_date) FROM stock_quotes WHERE company_id = pa.company_id)
             WHERE pa.active = 1 AND pa.triggered = 0'
        )->fetchAll(PDO::FETCH_ASSOC);
        $mark = $this->pdo->prepare('UPDATE price_alerts SET triggered = 1, triggered_at = ?, notified_at = NULL WHERE id = ?');
        $triggered = [];
        foreach ($alerts as $a) {
            if ($a['current_price'] === null || !self::targetReached($a)) {
                continue;
            }
            $mark->execute([date('Y-m-d H:i:s'), $a['id']]);
            $triggered[] = [
                'id' => (int) $a['id'], 'symbol' => $a['symbol'], 'name' => $a['name'], 'alert_type' => $a['alert_type'],
                'current_price' => (float) $a['current_price'],
                'current_variation' => $a['current_variation'] !== null ? (float) $a['current_variation'] : null,
            ];
        }
        return ['triggered' => $triggered, 'checked_count' => count($alerts)];
    }

    public static function targetReached(array $alert): bool {
        switch ($alert['alert_type']) {
            case 'above':
                return (float) $alert['current_price'] >= (float) $alert['target_price'];
            case 'below':
                return (float) $alert['current_price'] <= (float) $alert['target_price'];
            default:
                return $alert['current_variation'] !== null && abs((float) $alert['current_variation']) >= abs((float) $alert['target_percent']);
        }
    }

    /**
     * Envoie en une seule notification les alertes du jour pas encore
     * annoncées. Rien pour une séance passée : l'information n'est plus fraîche.
     * @return array{count: int, success: bool, error: ?string}
     */
    public function notify(OneSignalNotifier $notifier): array {
        $none = ['count' => 0, 'success' => true, 'error' => null];
        if (!$this->lock()) {
            return $none;
        }
        try {
            $today = date('Y-m-d');
            $targets = $this->pdo->prepare(
                "SELECT pa.id, c.symbol, pa.alert_type, pa.target_price, pa.target_percent
                 FROM price_alerts pa JOIN companies c ON c.id = pa.company_id
                 WHERE pa.triggered = 1 AND pa.notified_at IS NULL AND pa.triggered_at >= ? ORDER BY c.symbol"
            );
            $targets->execute([$today]);
            $targets = $targets->fetchAll(PDO::FETCH_ASSOC);
            $events = $this->pdo->prepare(
                'SELECT e.id, c.symbol, e.rule_key, e.message FROM price_alert_events e JOIN companies c ON c.id = e.company_id
                 WHERE e.session_date = ? AND e.still_valid = 1 AND e.notified_at IS NULL ORDER BY c.symbol'
            );
            $events->execute([$today]);
            $events = $events->fetchAll(PDO::FETCH_ASSOC);
            $count = count($targets) + count($events);
            if (!$count) {
                return $none;
            }

            $response = $notifier->send(
                "BRVM Insights — $count alerte" . ($count > 1 ? 's' : '') . ' de prix',
                self::notificationText($targets, $events),
                ['data' => ['type' => 'price_alerts', 'date' => $today, 'count' => $count]]
            );
            if ($response['success']) {
                foreach (['price_alerts' => $targets, 'price_alert_events' => $events] as $table => $rows) {
                    $mark = $this->pdo->prepare("UPDATE $table SET notified_at = ? WHERE id = ?");
                    foreach ($rows as $row) {
                        $mark->execute([date('Y-m-d H:i:s'), $row['id']]);
                    }
                }
            }
            return ['count' => $count, 'success' => $response['success'], 'error' => $response['error']];
        } finally {
            $this->unlock();
        }
    }

    /** Seuils saisis à la main d'abord, puis les alertes automatiques par ordre d'importance. */
    public static function notificationText(array $targets, array $events): string {
        $lines = [];
        foreach ($targets as $t) {
            $lines[] = $t['symbol'] . ' : ' . ($t['alert_type'] === 'change_percent'
                ? 'variation d’au moins ' . (float) $t['target_percent'] . ' %'
                : 'cours ' . ($t['alert_type'] === 'above' ? 'au-dessus de ' : 'en dessous de ') . number_format((float) $t['target_price'], 0, ',', ' ') . ' FCFA');
        }
        $order = array_flip(array_keys(PriceAlertRules::RULES));
        usort($events, function ($a, $b) use ($order) {
            return [$order[$a['rule_key']] ?? 99, $a['symbol']] <=> [$order[$b['rule_key']] ?? 99, $b['symbol']];
        });
        foreach ($events as $e) {
            $lines[] = $e['symbol'] . ' : ' . $e['message'];
        }
        $hidden = count($lines) - self::MAX_NOTIFICATION_LINES;
        if ($hidden > 0) {
            $lines = array_slice($lines, 0, self::MAX_NOTIFICATION_LINES);
            $lines[] = "… et $hidden de plus dans l’écran Alertes de prix";
        }
        return implode("\n", $lines);
    }

    /** Règles avec leur réglage actuel ; crée les réglages manquants. */
    public function rules(): array {
        $insert = $this->pdo->prepare('INSERT IGNORE INTO price_alert_rules (rule_key, threshold) VALUES (?, ?)');
        $stored = [];
        foreach ($this->pdo->query('SELECT * FROM price_alert_rules')->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $stored[$row['rule_key']] = $row;
        }
        $rules = [];
        foreach (PriceAlertRules::RULES as $key => $rule) {
            if (!isset($stored[$key])) {
                $insert->execute([$key, $rule['threshold']]);
            }
            $threshold = $stored[$key]['threshold'] ?? $rule['threshold'];
            $rules[] = [
                'key' => $key, 'label' => $rule['label'], 'description' => $rule['description'], 'direction' => $rule['direction'],
                'enabled' => (bool) ($stored[$key]['enabled'] ?? true),
                'threshold' => $threshold !== null ? (float) $threshold : null,
                'default_threshold' => $rule['threshold'] !== null ? (float) $rule['threshold'] : null,
                'unit' => $rule['unit'], 'min' => $rule['min'] ?? null, 'max' => $rule['max'] ?? null,
            ];
        }
        return $rules;
    }

    public function saveRule(string $key, bool $enabled, ?float $threshold): void {
        $rule = PriceAlertRules::RULES[$key] ?? null;
        if ($rule === null) {
            throw new InvalidArgumentException('Règle inconnue');
        }
        if ($rule['threshold'] === null) {
            $threshold = null;
        } elseif ($threshold === null || $threshold < $rule['min'] || $threshold > $rule['max']) {
            throw new InvalidArgumentException("« {$rule['label']} » : le seuil doit être compris entre {$rule['min']} et {$rule['max']}");
        } elseif ($rule['unit'] === 'séances' && floor($threshold) !== $threshold) {
            throw new InvalidArgumentException("« {$rule['label']} » : le seuil est un nombre entier de séances");
        }
        $this->pdo->prepare(
            'INSERT INTO price_alert_rules (rule_key, enabled, threshold) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), threshold = VALUES(threshold)'
        )->execute([$key, $enabled ? 1 : 0, $threshold]);
    }

    /** Alertes automatiques des $sessions dernières séances. */
    public function overview(int $sessions): array {
        $sessions = max(1, min(self::HISTORY_SESSIONS, $sessions));
        $dates = $this->pdo->query("SELECT DISTINCT trading_date FROM stock_quotes ORDER BY trading_date DESC LIMIT $sessions")->fetchAll(PDO::FETCH_COLUMN);
        $events = $this->pdo->prepare(
            'SELECT e.id, e.company_id, c.symbol, c.name, e.rule_key, e.session_date, e.direction, e.message, e.close_price,
                    e.still_valid, e.detected_at, e.notified_at
             FROM price_alert_events e JOIN companies c ON c.id = e.company_id
             WHERE e.session_date >= ? ORDER BY e.session_date DESC, c.symbol, e.id'
        );
        $events->execute([$dates ? end($dates) : date('Y-m-d')]);
        $rows = array_map(function ($e) {
            return [
                'id' => (int) $e['id'], 'company_id' => (int) $e['company_id'], 'close_price' => (float) $e['close_price'], 'still_valid' => (bool) $e['still_valid'],
            ] + $e;
        }, $events->fetchAll(PDO::FETCH_ASSOC));
        return [
            'session_date' => $dates[0] ?? null,
            'checked_at' => $this->pdo->query('SELECT MAX(checked_at) FROM price_alert_rules')->fetchColumn() ?: null,
            'rules' => $this->rules(),
            'events' => $rows,
        ];
    }

    /**
     * Historique sur les $sessions dernières séances. Avec une société : ses
     * cours et ses alertes. Sans : nombre d'alertes par séance et par société.
     * Les alertes démenties en séance ne comptent pas.
     */
    public function history(int $sessions, ?int $companyId, string $ruleKey = ''): array {
        $sessions = max(2, min(self::HISTORY_SESSIONS, $sessions));
        if ($ruleKey !== '' && !isset(PriceAlertRules::RULES[$ruleKey])) {
            throw new InvalidArgumentException('Règle inconnue');
        }
        $dates = array_reverse($this->pdo->query("SELECT DISTINCT trading_date FROM stock_quotes ORDER BY trading_date DESC LIMIT $sessions")->fetchAll(PDO::FETCH_COLUMN));
        $result = ['rules' => $this->rules(), 'dates' => $dates];
        $where = 'e.still_valid = 1 AND e.session_date >= ?' . ($ruleKey !== '' ? ' AND e.rule_key = ?' : '');
        $params = array_merge([$dates[0] ?? date('Y-m-d')], $ruleKey !== '' ? [$ruleKey] : []);

        if ($companyId !== null) {
            $quotes = $this->pdo->prepare('SELECT trading_date, close_price FROM stock_quotes WHERE company_id = ? AND trading_date >= ? AND close_price > 0 ORDER BY trading_date');
            $quotes->execute([$companyId, $params[0]]);
            $events = $this->pdo->prepare("SELECT e.id, e.rule_key, e.session_date, e.direction, e.message FROM price_alert_events e WHERE $where AND e.company_id = ? ORDER BY e.session_date DESC, e.id");
            $events->execute(array_merge($params, [$companyId]));
            return $result + [
                'quotes' => array_map(function ($q) { return ['date' => $q['trading_date'], 'close' => (float) $q['close_price']]; }, $quotes->fetchAll(PDO::FETCH_ASSOC)),
                'events' => array_map(function ($e) { return ['id' => (int) $e['id']] + $e; }, $events->fetchAll(PDO::FETCH_ASSOC)),
            ];
        }

        $counts = "SUM(e.direction = 'hausse') AS hausse, SUM(e.direction = 'baisse') AS baisse, SUM(e.direction = 'neutre') AS neutre";
        $toInt = function ($row) {
            return ['hausse' => (int) $row['hausse'], 'baisse' => (int) $row['baisse'], 'neutre' => (int) $row['neutre']];
        };
        $bySession = $this->pdo->prepare("SELECT e.session_date, $counts FROM price_alert_events e WHERE $where GROUP BY e.session_date");
        $bySession->execute($params);
        $found = array_column($bySession->fetchAll(PDO::FETCH_ASSOC), null, 'session_date');
        $byCompany = $this->pdo->prepare(
            "SELECT c.id, c.symbol, c.name, $counts FROM price_alert_events e JOIN companies c ON c.id = e.company_id
             WHERE $where GROUP BY c.id, c.symbol, c.name ORDER BY COUNT(*) DESC, c.symbol"
        );
        $byCompany->execute($params);
        return $result + [
            'sessions' => array_map(function ($date) use ($found, $toInt) {
                return ['date' => $date] + (isset($found[$date]) ? $toInt($found[$date]) : ['hausse' => 0, 'baisse' => 0, 'neutre' => 0]);
            }, $dates),
            'companies' => array_map(function ($c) use ($toInt) {
                return ['company_id' => (int) $c['id'], 'symbol' => $c['symbol'], 'name' => $c['name']] + $toInt($c);
            }, $byCompany->fetchAll(PDO::FETCH_ASSOC)),
        ];
    }

    private function lock(): bool {
        return (int) $this->pdo->query("SELECT GET_LOCK('brvm_price_alerts', 20)")->fetchColumn() === 1;
    }

    private function unlock(): void {
        $this->pdo->query("SELECT RELEASE_LOCK('brvm_price_alerts')")->closeCursor();
    }
}
