<?php
require_once __DIR__ . '/ReturnsCalculator.php';
require_once __DIR__ . '/MarketAnalytics.php';
require_once __DIR__ . '/FundamentalRanking.php';

/**
 * Compare les sociétés d'un même secteur et désigne la plus performante, à
 * partir des derniers cours synchronisés. Appelé après chaque synchronisation
 * des cours (cron_sync_brvm.php et bouton « Synchroniser maintenant »).
 *
 * La note (0 à 100) dit combien de titres de la cote une société bat, en
 * moyenne sur quatre durées : la séance, 5, 21 et 63 séances. Une seule durée
 * tromperait : le meilleur titre du jour n'est souvent qu'un rebond. La note
 * se calcule sur toute la cote, elle est donc comparable d'un secteur à l'autre.
 *
 * Compatible PHP 7.4.
 */
class SectorLeaderService {
    /** Poids de chaque durée dans la note (somme = 100). */
    const WEIGHTS = ['session' => 20, 'week' => 20, 'month' => 30, 'quarter' => 30];
    /** Durées en séances. */
    const SESSIONS = ['session' => 1, 'week' => 5, 'month' => 21, 'quarter' => 63];
    /** Part minimale de la note qui doit être calculable : une société tout juste cotée n'est pas classée. */
    const MIN_COVERAGE = 70;

    private $crud;

    public function __construct($crud) {
        $this->crud = $crud;
    }

    // ------------------------------------------------------------------
    // Règles pures (testées dans tests/run.php)
    // ------------------------------------------------------------------

    /**
     * Performance en % depuis la clôture de $startDate, dividendes inclus.
     * null si la société n'était pas encore cotée à cette date : une période
     * plus courte ne se compare pas à celle des autres.
     */
    public static function performanceSince(array $dates, array $closes, array $dividends, ?string $startDate): ?float {
        if ($startDate === null) {
            return null;
        }
        $from = null;
        foreach ($dates as $i => $date) {
            if ($date > $startDate) {
                break;
            }
            $from = $i;
        }
        if ($from === null || $closes[$from] <= 0) {
            return null;
        }
        $kept = array_values(array_filter($dividends, function ($d) use ($dates, $from) { return $d['date'] > $dates[$from]; }));
        $total = ReturnsCalculator::totalReturnSeries(array_slice($dates, $from), array_slice($closes, $from), $kept);
        return round((end($total) / $total[0] - 1) * 100, 2);
    }

    /**
     * Part des autres titres battus, de 0 (dernier) à 100 (premier) ; les ex
     * æquo partagent la même valeur. Les null restent null.
     */
    public static function percentiles(array $values): array {
        $known = array_filter($values, function ($v) { return $v !== null; });
        $others = count($known) - 1;
        $result = [];
        foreach ($values as $key => $value) {
            if ($value === null) {
                $result[$key] = null;
                continue;
            }
            $beaten = 0;
            foreach ($known as $other) {
                $beaten += $value > $other ? 1 : ($value == $other ? 0.5 : 0);
            }
            $result[$key] = $others > 0 ? ($beaten - 0.5) / $others * 100 : 50.0;
        }
        return $result;
    }

    /**
     * Ajoute note, rang dans le secteur et rang sur la cote.
     * @param array<int, array> $rows company_id => ['sector_id', 'perf' => [session, week, month, quarter]]
     */
    public static function rank(array $rows): array {
        $percentiles = [];
        foreach (array_keys(self::WEIGHTS) as $period) {
            $percentiles[$period] = self::percentiles(array_map(function ($r) use ($period) { return $r['perf'][$period]; }, $rows));
        }
        foreach ($rows as $id => $row) {
            $sum = 0;
            $covered = 0;
            foreach (self::WEIGHTS as $period => $weight) {
                if ($percentiles[$period][$id] !== null) {
                    $sum += $percentiles[$period][$id] * $weight;
                    $covered += $weight;
                }
            }
            $rows[$id]['score'] = $covered >= self::MIN_COVERAGE ? round($sum / $covered, 1) : null;
            $rows[$id]['sector_rank'] = null;
            $rows[$id]['market_rank'] = null;
        }

        $ranked = array_filter(array_keys($rows), function ($id) use ($rows) { return $rows[$id]['score'] !== null; });
        // À note égale, la performance sur un mois départage.
        usort($ranked, function ($a, $b) use ($rows) {
            return [$rows[$b]['score'], $rows[$b]['perf']['month'], $a] <=> [$rows[$a]['score'], $rows[$a]['perf']['month'], $b];
        });
        $position = [];
        foreach ($ranked as $i => $id) {
            $rows[$id]['market_rank'] = $i + 1;
            if ($rows[$id]['sector_id'] !== null) {
                $sector = $rows[$id]['sector_id'];
                $position[$sector] = ($position[$sector] ?? 0) + 1;
                $rows[$id]['sector_rank'] = $position[$sector];
            }
        }
        return $rows;
    }

    public static function assertDates(string ...$dates): void {
        foreach ($dates as $date) {
            $parsed = DateTime::createFromFormat('!Y-m-d', $date);
            if (!$parsed || $parsed->format('Y-m-d') !== $date) {
                throw new InvalidArgumentException('Dates attendues au format AAAA-MM-JJ');
            }
        }
    }

    // ------------------------------------------------------------------
    // Calcul et enregistrement
    // ------------------------------------------------------------------

    /** Vrai si des cours ont changé depuis le dernier calcul (synchro, import d'un bulletin, correction). */
    public function isStale(): bool {
        $row = $this->crud->executeCustomQuery(
            'SELECT (SELECT MAX(updated_at) FROM stock_quotes WHERE trading_date >= CURDATE() - INTERVAL 100 DAY) AS quotes_at,
                    (SELECT MIN(computed_at) FROM sector_rankings) AS computed_at'
        )[0];
        return $row['quotes_at'] !== null && ($row['computed_at'] === null || $row['quotes_at'] > $row['computed_at']);
    }

    /**
     * Recalcule le classement et note les changements de tête.
     * @return array{ranked: int, session_date: ?string, changes: array<int, string>}
     */
    public function recompute(): array {
        $pdo = $this->crud->getPdo();
        // Un seul calcul à la fois : deux passages simultanés noteraient deux fois le même changement de tête.
        if ((int) $pdo->query("SELECT GET_LOCK('brvm_sector_leaders', 20)")->fetchColumn() !== 1) {
            return ['ranked' => 0, 'session_date' => null, 'changes' => []];
        }
        try {
            return $this->computeAndStore($pdo);
        } finally {
            $pdo->query("SELECT RELEASE_LOCK('brvm_sector_leaders')")->closeCursor();
        }
    }

    private function computeAndStore(PDO $pdo): array {
        $computedAt = $pdo->query('SELECT NOW()')->fetchColumn();
        $analytics = new MarketAnalytics($this->crud);
        $session = $analytics->sessionsAgo(1);
        if ($session === null) {
            return ['ranked' => 0, 'session_date' => null, 'changes' => []];
        }

        $starts = [];
        foreach (self::SESSIONS as $period => $sessions) {
            $starts[$period] = $analytics->sessionsAgo($sessions + 1, $session);
        }
        $previousYearEnd = (substr($session, 0, 4) - 1) . '-12-31';
        $ytd = $this->crud->executeCustomQuery('SELECT MAX(trading_date) AS d FROM stock_quotes WHERE trading_date <= ?', [$previousYearEnd]);
        $starts['ytd'] = $ytd[0]['d'] ?? null;
        $from = min(array_filter($starts));

        // Un titre suspendu a un cours figé : le comparer aux autres n'a pas de sens.
        $companies = $this->crud->executeCustomQuery(
            "SELECT id, symbol, sector_id FROM companies WHERE active = 1 AND listing_status = 'cotee'"
        ) ?: [];
        $quotes = $this->crud->executeCustomQuery(
            'SELECT company_id, trading_date, close_price, volume FROM stock_quotes WHERE trading_date >= ? AND trading_date <= ? ORDER BY company_id, trading_date',
            [$from, $session]
        ) ?: [];
        $series = [];
        foreach ($quotes as $q) {
            $id = (int) $q['company_id'];
            $series[$id]['dates'][] = $q['trading_date'];
            $series[$id]['closes'][] = (float) $q['close_price'];
            $series[$id]['volume'] = (int) $q['volume'];
        }
        $dividends = $analytics->dividends($from, $session);
        $liquidity = $analytics->liquidityLabels();

        $rows = [];
        $symbols = [];
        foreach ($companies as $company) {
            $id = (int) $company['id'];
            // Pas de cours à la dernière séance : la société n'est pas comparable aujourd'hui.
            if (!isset($series[$id]) || end($series[$id]['dates']) !== $session) {
                continue;
            }
            $symbols[$id] = $company['symbol'];
            $perf = [];
            foreach ($starts as $period => $start) {
                $perf[$period] = self::performanceSince($series[$id]['dates'], $series[$id]['closes'], $dividends[$id] ?? [], $start);
            }
            $rows[$id] = [
                'sector_id' => $company['sector_id'] !== null ? (int) $company['sector_id'] : null,
                'perf' => $perf,
                'close' => end($series[$id]['closes']),
                'volume' => $series[$id]['volume'],
                'liquidity' => $liquidity[$id] ?? null,
            ];
        }
        $rows = self::rank($rows);

        $pdo->beginTransaction();
        try {
            $pdo->exec('DELETE FROM sector_rankings');
            $insert = $pdo->prepare(
                'INSERT INTO sector_rankings (company_id, sector_id, session_date, close_price, volume, perf_session, perf_week, perf_month,
                                              perf_quarter, perf_ytd, score, sector_rank, market_rank, liquidity, computed_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($rows as $id => $r) {
                $insert->execute([
                    $id, $r['sector_id'], $session, $r['close'], $r['volume'], $r['perf']['session'], $r['perf']['week'], $r['perf']['month'],
                    $r['perf']['quarter'], $r['perf']['ytd'], $r['score'], $r['sector_rank'], $r['market_rank'], $r['liquidity'], $computedAt,
                ]);
            }
            $changes = $this->recordLeaderChanges($pdo, $rows, $symbols, $session);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        $ranked = count(array_filter($rows, function ($r) { return $r['score'] !== null; }));
        return ['ranked' => $ranked, 'session_date' => $session, 'changes' => $changes];
    }

    private function recordLeaderChanges(PDO $pdo, array $rows, array $symbols, string $session): array {
        $last = $pdo->prepare('SELECT company_id FROM sector_leader_changes WHERE sector_id <=> ? ORDER BY id DESC LIMIT 1');
        $insert = $pdo->prepare(
            'INSERT INTO sector_leader_changes (sector_id, company_id, previous_company_id, score, session_date) VALUES (?, ?, ?, ?, ?)'
        );
        $changes = [];
        foreach ($rows as $id => $r) {
            $scopes = [];
            if ($r['market_rank'] === 1) {
                $scopes[] = null;
            }
            if ($r['sector_rank'] === 1) {
                $scopes[] = $r['sector_id'];
            }
            foreach ($scopes as $scope) {
                $last->execute([$scope]);
                $previous = $last->fetchColumn();
                $last->closeCursor();
                if ($previous !== false && (int) $previous === $id) {
                    continue;
                }
                $insert->execute([$scope, $id, $previous !== false ? (int) $previous : null, $r['score'], $session]);
                $changes[] = ($scope === null ? 'toute la cote' : "secteur $scope") . ' : ' . $symbols[$id];
            }
        }
        return $changes;
    }

    // ------------------------------------------------------------------
    // Lecture
    // ------------------------------------------------------------------

    /**
     * Performance de chaque société entre deux dates choisies, dividendes nets
     * inclus : de la clôture de la première séance de la période à celle de la
     * dernière (même règle que l'écran Classements). Calculé à la demande.
     *
     * @return array{start_session: string, end_session: string, not_listed: array<int, string>, companies: array<int, array>}
     */
    public function period(string $startDate, string $endDate): array {
        self::assertDates($startDate, $endDate);
        $bounds = $this->crud->executeCustomQuery(
            'SELECT MIN(trading_date) AS first, MAX(trading_date) AS last FROM stock_quotes WHERE trading_date >= ? AND trading_date <= ?',
            [$startDate, $endDate]
        )[0];
        if ($bounds['first'] === null || $bounds['first'] === $bounds['last']) {
            throw new InvalidArgumentException('Il faut au moins deux séances de bourse dans la période choisie');
        }

        $quotes = $this->crud->executeCustomQuery(
            "SELECT q.company_id, c.symbol, q.trading_date, q.close_price
             FROM stock_quotes q JOIN companies c ON c.id = q.company_id
             WHERE q.trading_date >= ? AND q.trading_date <= ? AND c.active = 1 AND c.listing_status = 'cotee'
             ORDER BY q.company_id, q.trading_date",
            [$bounds['first'], $bounds['last']]
        ) ?: [];
        $series = [];
        foreach ($quotes as $q) {
            $id = (int) $q['company_id'];
            $series[$id]['symbol'] = $q['symbol'];
            $series[$id]['dates'][] = $q['trading_date'];
            $series[$id]['closes'][] = (float) $q['close_price'];
        }
        $dividends = (new MarketAnalytics($this->crud))->dividends($bounds['first'], $bounds['last']);

        $companies = [];
        $notListed = [];
        foreach ($series as $id => $s) {
            $performance = end($s['dates']) === $bounds['last']
                ? self::performanceSince($s['dates'], $s['closes'], $dividends[$id] ?? [], $bounds['first'])
                : null;
            if ($performance === null) {
                $notListed[] = $s['symbol'];
                continue;
            }
            $companies[] = [
                'company_id' => $id,
                'performance' => $performance,
                'start_price' => $s['closes'][0],
                'end_price' => end($s['closes']),
                'dividends' => round(array_sum(array_column($dividends[$id] ?? [], 'amount')), 2),
            ];
        }
        return ['start_session' => $bounds['first'], 'end_session' => $bounds['last'], 'not_listed' => $notListed, 'companies' => $companies];
    }

    /**
     * Classement actuel et derniers changements de tête. Les heures sont
     * données en secondes Unix : elles ne dépendent pas du fuseau du serveur.
     */
    public function overview(): array {
        if ($this->isStale()) {
            $this->recompute();
        }
        $rows = $this->crud->executeCustomQuery(
            'SELECT r.company_id, c.symbol, c.name, r.sector_id, s.name AS sector, r.close_price, r.volume, r.perf_session, r.perf_week,
                    r.perf_month, r.perf_quarter, r.perf_ytd, r.score, r.sector_rank, r.market_rank, r.liquidity, r.session_date,
                    UNIX_TIMESTAMP(r.computed_at) AS computed_at
             FROM sector_rankings r JOIN companies c ON c.id = r.company_id LEFT JOIN sectors s ON s.id = r.sector_id
             ORDER BY r.market_rank IS NULL, r.market_rank'
        ) ?: [];
        $changes = $this->crud->executeCustomQuery(
            'SELECT l.id, l.sector_id, s.name AS sector, c.symbol, p.symbol AS previous_symbol, l.score, l.session_date,
                    UNIX_TIMESTAMP(l.changed_at) AS changed_at
             FROM sector_leader_changes l JOIN companies c ON c.id = l.company_id
             LEFT JOIN companies p ON p.id = l.previous_company_id LEFT JOIN sectors s ON s.id = l.sector_id
             WHERE l.previous_company_id IS NOT NULL
             ORDER BY l.id DESC LIMIT 30'
        ) ?: [];

        $banks = [];
        foreach ($rows as $r) {
            $banks[(int) $r['company_id']] = stripos((string) $r['sector'], 'banque') !== false;
        }
        $fundamentals = (new FundamentalRanking($this->crud))->forCompanies($banks);

        $number = function ($v) { return $v === null ? null : (float) $v; };
        return [
            'session_date' => $rows[0]['session_date'] ?? null,
            'computed_at' => isset($rows[0]) ? (int) $rows[0]['computed_at'] : null,
            'weights' => self::WEIGHTS,
            'companies' => array_map(function ($r) use ($number, $fundamentals) {
                return [
                    'company_id' => (int) $r['company_id'], 'symbol' => $r['symbol'], 'name' => $r['name'],
                    'sector_id' => $r['sector_id'] === null ? null : (int) $r['sector_id'], 'sector' => $r['sector'],
                    'close_price' => (float) $r['close_price'], 'volume' => (int) $r['volume'],
                    'perf' => [
                        'session' => $number($r['perf_session']), 'week' => $number($r['perf_week']), 'month' => $number($r['perf_month']),
                        'quarter' => $number($r['perf_quarter']), 'ytd' => $number($r['perf_ytd']),
                    ],
                    'score' => $number($r['score']), 'liquidity' => $r['liquidity'],
                    'fundamentals' => $fundamentals[(int) $r['company_id']],
                ];
            }, $rows),
            'changes' => array_map(function ($l) use ($number) {
                return [
                    'id' => (int) $l['id'], 'sector' => $l['sector_id'] === null ? null : $l['sector'], 'symbol' => $l['symbol'],
                    'previous_symbol' => $l['previous_symbol'], 'score' => $number($l['score']), 'changed_at' => (int) $l['changed_at'],
                ];
            }, $changes),
        ];
    }

    /** Comptes des sociétés classées (FundamentalRanking::accountDetails). */
    public function accounts(): array {
        $rows = $this->crud->executeCustomQuery('SELECT company_id FROM sector_rankings') ?: [];
        return (new FundamentalRanking($this->crud))->accountDetails(array_map('intval', array_column($rows, 'company_id')));
    }
}
