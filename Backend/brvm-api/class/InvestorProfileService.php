<?php
require_once __DIR__ . '/InvestorProfileRules.php';
require_once __DIR__ . '/SectorLeaderService.php';
require_once __DIR__ . '/CompositeScoreCalculator.php';
require_once __DIR__ . '/BacktestEngine.php';

/**
 * Sociétés adaptées à chaque profil d'investisseur, à partir des mêmes chiffres
 * que « Leaders par secteur ». Appelé après chaque synchronisation des cours,
 * juste après le classement des leaders. Règles : InvestorProfileRules.
 *
 * Compatible PHP 7.4.
 */
class InvestorProfileService {
    /** Même règle que la note « Prix attractif » de l'écran des leaders (src/lib/leaderInsights.ts). */
    const EXCEPTIONAL_YIELD = 20;

    private $crud;

    public function __construct($crud) {
        $this->crud = $crud;
    }

    /**
     * Prix attractif, de 0 (cher) à 100 (bon marché) : PER et rendement face au
     * passé du titre, et prix face au secteur. Il faut un PER et deux éléments.
     */
    public static function priceScore(?int $perPosition, ?float $yield, ?int $yieldPosition, ?float $sectorScore): ?float {
        if ($perPosition === null) {
            return null;
        }
        $parts = [100 - $perPosition];
        if ($yieldPosition !== null && $yield !== null && $yield <= self::EXCEPTIONAL_YIELD) {
            $parts[] = $yieldPosition;
        }
        if ($sectorScore !== null) {
            $parts[] = $sectorScore;
        }
        return count($parts) < 2 ? null : array_sum($parts) / count($parts);
    }

    /** Vrai si des cours, un bulletin ou une analyse de comptes sont arrivés depuis le dernier calcul. */
    public function isStale(): bool {
        $row = $this->crud->executeCustomQuery(
            'SELECT (SELECT MIN(computed_at) FROM investor_profile_rankings) AS computed_at,
                    (SELECT COUNT(DISTINCT profile) FROM investor_profile_rankings) AS profiles,
                    (SELECT MAX(updated_at) FROM stock_quotes WHERE trading_date >= CURDATE() - INTERVAL 100 DAY) AS quotes_at,
                    (SELECT MAX(updated_at) FROM company_report_analyses) AS reports_at'
        )[0];
        return $row['computed_at'] === null
            || (int) $row['profiles'] !== count(InvestorProfileRules::profiles())
            || max((string) $row['quotes_at'], (string) $row['reports_at']) > $row['computed_at'];
    }

    /** @return array{companies: int, changes: string[]} */
    public function recompute(): array {
        $pdo = $this->crud->getPdo();
        // Un seul calcul à la fois : deux passages simultanés noteraient deux fois la même entrée.
        if ((int) $pdo->query("SELECT GET_LOCK('brvm_investor_profiles', 20)")->fetchColumn() !== 1) {
            return ['companies' => 0, 'changes' => []];
        }
        try {
            return $this->computeAndStore($pdo);
        } finally {
            $pdo->query("SELECT RELEASE_LOCK('brvm_investor_profiles')")->closeCursor();
        }
    }

    private function computeAndStore(PDO $pdo): array {
        // Heure prise avant la lecture : un cours modifié pendant le calcul sera repris au passage suivant.
        $computedAt = $pdo->query('SELECT NOW()')->fetchColumn();
        $overview = (new SectorLeaderService($this->crud))->overview();
        if ($overview['session_date'] === null) {
            return ['companies' => 0, 'changes' => []];
        }
        $companies = $this->figures($overview);
        $parts = InvestorProfileRules::parts($companies);

        $previous = [];
        foreach ($this->crud->executeCustomQuery('SELECT profile, company_id, selected FROM investor_profile_rankings') ?: [] as $r) {
            $previous[$r['profile']] = $previous[$r['profile']] ?? [];
            if ((int) $r['selected'] === 1) {
                $previous[$r['profile']][] = (int) $r['company_id'];
            }
        }

        $changes = [];
        $pdo->beginTransaction();
        try {
            $pdo->exec('DELETE FROM investor_profile_rankings');
            $insert = $pdo->prepare(
                'INSERT INTO investor_profile_rankings (profile, company_id, score, profile_rank, selected, excluded_reason, details, session_date, computed_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $record = $pdo->prepare('INSERT INTO investor_profile_changes (profile, company_id, entered, score, reason, session_date) VALUES (?, ?, ?, ?, ?, ?)');
            foreach (InvestorProfileRules::profiles() as $profile => $definition) {
                $ranked = InvestorProfileRules::rank($profile, $companies, $parts, $previous[$profile] ?? []);
                foreach ($ranked as $id => $r) {
                    $details = [
                        'parts' => array_map(function ($v) { return $v === null ? null : round($v, 1); }, array_intersect_key($parts[$id], $definition['weights'])),
                        'strengths' => InvestorProfileRules::strengths($profile, $parts[$id]),
                        'warnings' => InvestorProfileRules::warnings($profile, $companies[$id]),
                    ];
                    $insert->execute([
                        $profile, $id, $r['score'], $r['rank'], (int) $r['selected'], $r['excluded_reason'],
                        json_encode($details, JSON_UNESCAPED_UNICODE), $overview['session_date'], $computedAt,
                    ]);
                }
                // Tout premier calcul : rien à comparer, donc aucun changement à noter.
                if (!isset($previous[$profile])) {
                    continue;
                }
                $selected = array_keys(array_filter($ranked, function ($r) { return $r['selected']; }));
                foreach (array_diff($selected, $previous[$profile]) as $id) {
                    $record->execute([$profile, $id, 1, $ranked[$id]['score'], null, $overview['session_date']]);
                    $changes[] = "{$definition['label']} : + {$companies[$id]['symbol']}";
                }
                foreach (array_diff($previous[$profile], $selected) as $id) {
                    $now = $ranked[$id] ?? null;
                    $reason = $now === null ? 'pas de cours à la dernière séance' : ($now['excluded_reason'] ?? 'dépassée par d’autres sociétés');
                    $record->execute([$profile, $id, 0, $now['score'] ?? null, $reason, $overview['session_date']]);
                    $changes[] = "{$definition['label']} : - " . ($companies[$id]['symbol'] ?? "société $id");
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        return ['companies' => count($companies), 'changes' => $changes];
    }

    /** Chiffres bruts de chaque société classée. @return array<int, array> company_id => chiffres */
    private function figures(array $overview): array {
        $analytics = new MarketAnalytics($this->crud);
        $official = $analytics->officialValuation();
        $positions = $analytics->valuationPositions($official);
        $stability = $analytics->stabilityScores();
        $liquidity = $analytics->liquidity();
        $today = date('Y-m-d');
        $dividends = $analytics->dividends(((int) date('Y') - InvestorProfileRules::DIVIDEND_YEARS - 1) . '-01-01', $today);
        $technical = array_column($this->crud->executeCustomQuery(
            'SELECT q.company_id, q.close_price, q.volume, q.variation_percent, ti.rsi_14, ti.macd_line, ti.macd_signal, ti.sma_10, ti.sma_20, ti.bb_upper, ti.bb_lower
             FROM stock_quotes q LEFT JOIN technical_indicators ti ON ti.company_id = q.company_id AND ti.trading_date = q.trading_date
             WHERE q.trading_date = ?',
            [$overview['session_date']]
        ) ?: [], null, 'company_id');

        $result = [];
        foreach ($overview['companies'] as $c) {
            $id = $c['company_id'];
            $f = $c['fundamentals'];
            $t = $technical[$id];
            $signal = CompositeScoreCalculator::buildSignal($t, $c['liquidity']);
            $record = InvestorProfileRules::dividendRecord($dividends[$id] ?? [], $today);
            $result[$id] = [
                'symbol' => $c['symbol'], 'name' => $c['name'], 'sector' => $c['sector'], 'close_price' => $c['close_price'],
                'score' => $c['score'], 'liquidity' => $c['liquidity'],
                'fundamentals' => $f['score'], 'roe' => $f['roe'], 'income_growth' => $f['income_growth'], 'revenue_growth' => $f['revenue_growth'],
                'debt' => $f['debt'], 'per' => $f['per'], 'dividend_yield' => $f['dividend_yield'], 'period_end' => $f['period_end'],
                'payout' => InvestorProfileRules::payout($f['dividend_yield'], $f['per']),
                'paid_years' => $record['paid_years'], 'dividend_hold' => $record['hold'],
                'stability' => $stability[$id] ?? null,
                'median_turnover' => $liquidity[$id]['median_turnover'] ?? null,
                'price' => self::priceScore(
                    $positions[$id]['per']['percentile'] ?? null, $official[$id]['yield'] ?? null, $positions[$id]['yield']['percentile'] ?? null,
                    CompositeScoreCalculator::sectorValuationSubScore($official[$id] ?? null)
                ),
                'signal' => $signal['score'], 'signal_label' => $signal['label'],
                'rsi' => $t['rsi_14'] !== null ? round((float) $t['rsi_14'], 1) : null,
                'at_limit' => $t['volume'] > 0 && abs((float) $t['variation_percent']) >= BacktestEngine::LIMIT_PERCENT,
            ];
        }
        return $result;
    }

    /** Profils, sociétés notées pour chacun, et dernières entrées et sorties. */
    public function overview(): array {
        if ($this->isStale()) {
            $this->recompute();
        }
        $rows = $this->crud->executeCustomQuery(
            'SELECT profile, company_id, score, profile_rank, selected, excluded_reason, details, session_date, UNIX_TIMESTAMP(computed_at) AS computed_at
             FROM investor_profile_rankings ORDER BY profile_rank IS NULL, profile_rank'
        ) ?: [];
        $overview = (new SectorLeaderService($this->crud))->overview();
        $figures = $overview['session_date'] === null ? [] : $this->figures($overview);

        $byProfile = [];
        foreach ($rows as $r) {
            $id = (int) $r['company_id'];
            if (!isset($figures[$id])) {
                continue;
            }
            $details = json_decode($r['details'], true);
            $byProfile[$r['profile']][] = [
                'company_id' => $id, 'score' => $r['score'] === null ? null : (float) $r['score'],
                'rank' => $r['profile_rank'] === null ? null : (int) $r['profile_rank'], 'selected' => (int) $r['selected'] === 1,
                'excluded_reason' => $r['excluded_reason'], 'parts' => (object) $details['parts'],
                'strengths' => $details['strengths'], 'warnings' => $details['warnings'],
            ];
        }
        $profiles = [];
        foreach (InvestorProfileRules::profiles() as $key => $definition) {
            $profiles[] = ['key' => $key] + $definition + ['companies' => $byProfile[$key] ?? []];
        }

        $companies = [];
        foreach ($figures as $id => $f) {
            $companies[] = ['company_id' => $id] + $f;
        }
        $changes = $this->crud->executeCustomQuery(
            'SELECT h.id, h.profile, c.symbol, h.entered, h.score, h.reason, UNIX_TIMESTAMP(h.changed_at) AS changed_at
             FROM investor_profile_changes h JOIN companies c ON c.id = h.company_id ORDER BY h.id DESC LIMIT 60'
        ) ?: [];
        return [
            'session_date' => $rows[0]['session_date'] ?? null,
            'computed_at' => isset($rows[0]) ? (int) $rows[0]['computed_at'] : null,
            'part_labels' => InvestorProfileRules::PARTS,
            'limits' => ['picks' => InvestorProfileRules::PICKS, 'per_sector' => InvestorProfileRules::MAX_PER_SECTOR, 'min_score' => InvestorProfileRules::MIN_SCORE],
            'profiles' => $profiles,
            'companies' => $companies,
            'changes' => array_map(function ($h) {
                return [
                    'id' => (int) $h['id'], 'profile' => $h['profile'], 'symbol' => $h['symbol'], 'entered' => (int) $h['entered'] === 1,
                    'score' => $h['score'] === null ? null : (float) $h['score'], 'reason' => $h['reason'], 'changed_at' => (int) $h['changed_at'],
                ];
            }, $changes),
        ];
    }
}
