<?php
require_once __DIR__ . '/SectorLeaderService.php';

/**
 * Note de Bourse de chaque société, séance par séance : qui menait chaque
 * secteur, et combien de temps. Même règle que le classement du jour
 * (SectorLeaderService::rank), appliquée aux seuls cours connus à cette date.
 *
 * Compatible PHP 7.4.
 */
class SectorLeaderHistory {
    /** Cours relus avant une séance : la plus longue durée de la note, avec une marge pour les séances sans cotation. */
    const WINDOW = 80;

    private $crud;

    public function __construct($crud) {
        $this->crud = $crud;
    }

    // ------------------------------------------------------------------
    // Règle pure (testée dans tests/run.php)
    // ------------------------------------------------------------------

    /**
     * @param string[] $sessions toutes les séances, dans l'ordre
     * @param int $first indice de la première séance à noter
     * @param array<int, array{sector_id: ?int, dates: string[], closes: float[]}> $series company_id => cours
     * @param array<int, array> $dividends company_id => [{date, amount}]
     * @return array<string, array<int, array>> séance => company_id => ligne notée (score, sector_rank)
     */
    public static function rankSessions(array $sessions, int $first, array $series, array $dividends): array {
        $position = array_map(function ($s) { return array_flip($s['dates']); }, $series);
        $result = [];
        for ($i = $first; $i < count($sessions); $i++) {
            $session = $sessions[$i];
            $rows = [];
            foreach ($series as $id => $s) {
                if (!isset($position[$id][$session])) {
                    continue; // pas de cours ce jour-là : non comparable
                }
                $end = $position[$id][$session];
                $start = max(0, $end - self::WINDOW + 1);
                $dates = array_slice($s['dates'], $start, $end - $start + 1);
                $closes = array_slice($s['closes'], $start, $end - $start + 1);
                $perf = [];
                foreach (SectorLeaderService::SESSIONS as $period => $length) {
                    $perf[$period] = SectorLeaderService::performanceSince($dates, $closes, $dividends[$id] ?? [], $sessions[$i - $length] ?? null);
                }
                $rows[$id] = ['sector_id' => $s['sector_id'], 'perf' => $perf];
            }
            $result[$session] = SectorLeaderService::rank($rows);
        }
        return $result;
    }

    // ------------------------------------------------------------------
    // Calcul et enregistrement
    // ------------------------------------------------------------------

    /**
     * Note les séances manquantes, et reprend celles dont un cours a changé
     * depuis (ainsi que les suivantes, qui en dépendent).
     * @return int nombre de séances calculées
     */
    public function update(): int {
        $pdo = $this->crud->getPdo();
        if ((int) $pdo->query("SELECT GET_LOCK('brvm_sector_history', 20)")->fetchColumn() !== 1) {
            return 0;
        }
        try {
            $from = $this->firstSessionToCompute();
            return $from === null ? 0 : $this->computeFrom($pdo, $from);
        } finally {
            $pdo->query("SELECT RELEASE_LOCK('brvm_sector_history')")->closeCursor();
        }
    }

    private function firstSessionToCompute(): ?string {
        $row = $this->crud->executeCustomQuery(
            'SELECT (SELECT MIN(trading_date) FROM stock_quotes WHERE updated_at >= h.computed_at) AS changed,
                    (SELECT MIN(trading_date) FROM stock_quotes WHERE h.last IS NULL OR trading_date > h.last) AS missing
             FROM (SELECT MAX(computed_at) AS computed_at, MAX(session_date) AS last FROM sector_score_history) h'
        )[0];
        $dates = array_filter([$row['changed'], $row['missing']]);
        return $dates ? min($dates) : null;
    }

    private function computeFrom(PDO $pdo, string $from): int {
        // Heure prise avant la lecture : un cours modifié pendant le calcul sera repris au passage suivant.
        $computedAt = $pdo->query('SELECT NOW()')->fetchColumn();
        $sessions = array_column($this->crud->executeCustomQuery('SELECT DISTINCT trading_date FROM stock_quotes ORDER BY trading_date') ?: [], 'trading_date');
        $first = array_search($from, $sessions, true);
        if ($first === false) {
            return 0;
        }
        // Le double de la fenêtre : un titre peu coté a moins de cours que de séances.
        $loadFrom = $sessions[max(0, $first - 2 * self::WINDOW)];
        $quotes = $this->crud->executeCustomQuery(
            "SELECT q.company_id, c.sector_id, q.trading_date, q.close_price
             FROM stock_quotes q JOIN companies c ON c.id = q.company_id
             WHERE q.trading_date >= ? AND c.active = 1 AND c.listing_status = 'cotee'
             ORDER BY q.company_id, q.trading_date",
            [$loadFrom]
        ) ?: [];
        $series = [];
        foreach ($quotes as $q) {
            $id = (int) $q['company_id'];
            $series[$id]['sector_id'] = $q['sector_id'] !== null ? (int) $q['sector_id'] : null;
            $series[$id]['dates'][] = $q['trading_date'];
            $series[$id]['closes'][] = (float) $q['close_price'];
        }
        $dividends = (new MarketAnalytics($this->crud))->dividends($loadFrom, end($sessions));
        $ranked = self::rankSessions($sessions, $first, $series, $dividends);

        $pdo->beginTransaction();
        try {
            $pdo->prepare('DELETE FROM sector_score_history WHERE session_date >= ?')->execute([$from]);
            foreach ($ranked as $session => $rows) {
                if (!$rows) {
                    continue;
                }
                $values = [];
                foreach ($rows as $id => $r) {
                    array_push($values, $session, $id, $r['sector_id'], $r['score'], $r['sector_rank'], $computedAt);
                }
                $pdo->prepare(
                    'INSERT INTO sector_score_history (session_date, company_id, sector_id, score, sector_rank, computed_at) VALUES '
                    . implode(', ', array_fill(0, count($rows), '(?, ?, ?, ?, ?, ?)'))
                )->execute($values);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        return count($ranked);
    }

    // ------------------------------------------------------------------
    // Lecture
    // ------------------------------------------------------------------

    /**
     * Notes de la période, une valeur par séance (null = pas de note ce jour-là).
     * @return array{dates: string[], first_available: ?string, sectors: array<int, array{name: string, leaders: array<int, ?int>}>, companies: array<int, array>}
     */
    public function period(string $startDate, string $endDate): array {
        SectorLeaderService::assertDates($startDate, $endDate);
        $this->update();
        $rows = $this->crud->executeCustomQuery(
            "SELECT h.session_date, h.company_id, h.score, h.sector_rank, c.symbol, c.name, COALESCE(s.name, 'Sans secteur') AS sector
             FROM sector_score_history h JOIN companies c ON c.id = h.company_id LEFT JOIN sectors s ON s.id = h.sector_id
             WHERE h.session_date >= ? AND h.session_date <= ? AND h.score IS NOT NULL
             ORDER BY h.session_date, c.symbol",
            [$startDate, $endDate]
        ) ?: [];
        $dates = array_values(array_unique(array_column($rows, 'session_date')));
        $index = array_flip($dates);
        $empty = array_fill(0, max(1, count($dates)), null);
        $sectors = [];
        $companies = [];
        foreach ($rows as $r) {
            $id = (int) $r['company_id'];
            $i = $index[$r['session_date']];
            if (!isset($companies[$id])) {
                $companies[$id] = ['company_id' => $id, 'symbol' => $r['symbol'], 'name' => $r['name'], 'sector' => $r['sector'], 'scores' => $empty];
            }
            if (!isset($sectors[$r['sector']])) {
                $sectors[$r['sector']] = ['name' => $r['sector'], 'leaders' => $empty];
            }
            $companies[$id]['scores'][$i] = (float) $r['score'];
            if ((int) $r['sector_rank'] === 1) {
                $sectors[$r['sector']]['leaders'][$i] = $id;
            }
        }
        $first = $this->crud->executeCustomQuery('SELECT MIN(session_date) AS d FROM sector_score_history WHERE score IS NOT NULL')[0]['d'];
        return ['dates' => $dates, 'first_available' => $first, 'sectors' => array_values($sectors), 'companies' => array_values($companies)];
    }
}
