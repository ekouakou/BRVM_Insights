<?php
/**
 * Saisonnalité des cours (class/PriceSeasonality.php) pour toute la cote ou
 * une société, à partir de class/PriceHistory.php. Lecture seule.
 *
 * Le « marché » est la moyenne des variations mensuelles de toutes les
 * sociétés : il a la même profondeur d'historique qu'elles, contrairement aux
 * indices, enregistrés seulement depuis 2025. Chaque test est fait deux fois :
 * sur les variations de la société, puis sur leur écart au marché. Le second
 * dit si la saison est propre à la société ou seulement celle de toute la cote.
 *
 * Compatible PHP 7.4.
 */
require_once __DIR__ . '/PriceHistory.php';
require_once __DIR__ . '/PriceSeasonality.php';

class PriceSeasonalityService {
    /** Sociétés exigées pour calculer la moyenne du marché d'un mois. */
    const MIN_MARKET_COMPANIES = 10;

    private $pdo;

    public function __construct($crud) {
        $this->pdo = $crud->getPdo();
    }

    private function companies(?int $companyId): array {
        $where = $companyId ? ' AND c.id = ' . (int) $companyId : '';
        return $this->pdo->query("SELECT c.id AS company_id, c.symbol, c.name, s.name AS sector_name FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id WHERE c.active = 1$where ORDER BY c.symbol")->fetchAll(PDO::FETCH_ASSOC);
    }

    /** @return array<int, int[]> company_id => mois (1 à 12) où un dividende a été payé */
    private function dividendMonths(?int $companyId): array {
        $where = $companyId ? ' WHERE company_id = ' . (int) $companyId : '';
        $months = [];
        foreach ($this->pdo->query("SELECT company_id, payment_date FROM company_dividends$where") as $row) {
            $months[(int) $row['company_id']][(int) substr($row['payment_date'], 5, 2)] = true;
        }
        return array_map(function ($set) {
            $list = array_keys($set);
            sort($list);
            return $list;
        }, $months);
    }

    private static function summary(array $company, ?array $serie, array $dividendMonths, bool $full, array $market, array $target): array {
        $row = [
            'company_id' => (int) $company['company_id'],
            'symbol' => $company['symbol'],
            'name' => $company['name'],
            'sector_name' => $company['sector_name'],
            'history_start' => $serie ? $serie['dates'][0] : null,
            'years_covered' => 0,
            'months' => [],
            'strong' => [],
            'weak' => [],
            'profile' => null,
            'window_test' => null,
            'dividend_months' => $dividendMonths,
            'test' => null,
            'test_excess' => null,
            'advice' => null,
            'window_test_excess' => null,
            'missing' => null,
        ];
        if (!$serie) {
            $row['missing'] = 'Aucun cours enregistré';
            return $row;
        }
        $returns = PriceSeasonality::monthlyReturns(PriceSeasonality::monthEnds($serie['dates'], $serie['closes']));
        $months = PriceSeasonality::months($returns);
        $extremes = PriceSeasonality::yearExtremes($serie['dates'], $serie['closes']);
        $row['years_covered'] = count(array_unique(array_map(function ($m) {
            return substr($m, 0, 4);
        }, array_keys($returns))));
        $row['months'] = array_values($months);
        foreach ($months as $m => $month) {
            if ($month['label'] === 'fort') {
                $row['strong'][] = $m;
            } elseif ($month['label'] === 'faible') {
                $row['weak'][] = $m;
            }
        }
        $row['profile'] = PriceSeasonality::profile($months);
        $row['window_test'] = PriceSeasonality::windowTest($returns);
        $month = $months[$target['month']];
        $row['advice'] = $target + [
            'action' => $row['years_covered'] >= PriceSeasonality::MIN_YEARS ? PriceSeasonality::advice($month['label']) : 'attendre',
            'label' => $month['label'],
            'up' => $month['up'],
            'years' => $month['years'],
            'median' => $month['median'],
        ];
        $excess = [];
        foreach ($returns as $month => $value) {
            if (isset($market[$month])) {
                $excess[$month] = $value - $market[$month];
            }
        }
        $row['test_excess'] = PriceSeasonality::test($excess);
        $row['window_test_excess'] = PriceSeasonality::windowTest($excess);
        $row['test'] = PriceSeasonality::test($returns);
        if (count($months) === 0 || $row['years_covered'] < PriceSeasonality::MIN_YEARS) {
            $row['missing'] = 'Moins de ' . PriceSeasonality::MIN_YEARS . ' années de cours : pas de saison à lire';
        }
        if ($full) {
            $row['returns'] = array_map(function ($v) {
                return round($v, 2);
            }, $returns);
            $row['extremes'] = array_values($extremes);
        }
        return $row;
    }

    /** Moyenne des variations de toutes les sociétés, mois par mois, puis sa saison. */
    private static function market(array $allReturns): array {
        $byMonth = [];
        foreach ($allReturns as $returns) {
            foreach ($returns as $month => $value) {
                $byMonth[$month][] = $value;
            }
        }
        $market = [];
        foreach ($byMonth as $month => $values) {
            if (count($values) >= self::MIN_MARKET_COMPANIES) {
                $market[$month] = array_sum($values) / count($values);
            }
        }
        ksort($market);
        return [
            'returns' => array_map(function ($v) {
                return round($v, 2);
            }, $market),
            'months' => array_values(PriceSeasonality::months($market)),
            'profile' => PriceSeasonality::profile(PriceSeasonality::months($market)),
        ];
    }

    /** Somme des tests de toutes les sociétés : la saison s'est-elle répétée ? */
    private static function pooledTest(array $rows, string $suffix): array {
        $total = ['fort' => ['tests' => 0, 'up' => 0], 'faible' => ['tests' => 0, 'down' => 0], 'all' => ['tests' => 0, 'up' => 0], 'window' => ['years' => 0, 'repeated' => 0, 'difference' => null]];
        $weighted = 0.0;
        foreach ($rows as $row) {
            foreach ($row['test' . $suffix] ?? [] as $kind => $counts) {
                foreach ($counts as $key => $value) {
                    $total[$kind][$key] += $value;
                }
            }
            $window = $row['window_test' . $suffix] ?? null;
            if ($window && $window['years'] > 0) {
                $total['window']['years'] += $window['years'];
                $total['window']['repeated'] += $window['repeated'];
                $weighted += $window['difference'] * $window['years'];
            }
        }
        if ($total['window']['years'] > 0) {
            $total['window']['difference'] = round($weighted / $total['window']['years'], 2);
        }
        return $total;
    }

    /**
     * Le conseil rejoué sur le passé, toutes sociétés ensemble : une seule société a trop peu d'années pour le juger.
     * @return array<string, array{tests:int,right:int,percent:?float,mean:?float}>
     */
    private static function pooledAdvice(array $allReturns): array {
        $total = [];
        foreach ($allReturns as $returns) {
            foreach (PriceSeasonality::adviceTest($returns) as $kind => $counts) {
                foreach ($counts as $key => $value) {
                    $total[$kind][$key] = ($total[$kind][$key] ?? 0) + $value;
                }
            }
        }
        $out = [];
        foreach ($total as $kind => $t) {
            $out[$kind] = [
                'tests' => $t['tests'],
                'right' => $t['right'],
                'percent' => $t['tests'] > 0 ? round($t['right'] / $t['tests'] * 100, 1) : null,
                'mean' => $t['tests'] > 0 ? round($t['sum'] / $t['tests'], 2) : null,
            ];
        }
        return $out;
    }

    /** Dernière séance connue, toutes sociétés confondues. */
    private static function lastDate(array $series): ?string {
        $last = null;
        foreach ($series as $serie) {
            $end = end($serie['dates']);
            $last = $last === null || $end > $last ? $end : $last;
        }
        return $last;
    }

    /** Variations mensuelles de toutes les sociétés, et le dernier cours connu. */
    private function allReturns(array $series): array {
        $all = [];
        foreach ($series as $id => $serie) {
            $all[$id] = PriceSeasonality::monthlyReturns(PriceSeasonality::monthEnds($serie['dates'], $serie['closes']));
        }
        return $all;
    }

    public function overview(): array {
        $series = (new PriceHistory($this->pdo))->series(null);
        $allReturns = $this->allReturns($series);
        $market = self::market($allReturns);
        $last = self::lastDate($series);
        $target = PriceSeasonality::targetMonth($last ?? date('Y-m-d'));
        $dividends = $this->dividendMonths(null);
        $rows = [];
        foreach ($this->companies(null) as $company) {
            $id = (int) $company['company_id'];
            $rows[] = self::summary($company, $series[$id] ?? null, $dividends[$id] ?? [], false, $market['returns'], $target);
        }
        return [
            'session_date' => $last,
            'rules' => self::rules(),
            'market' => $market,
            'target' => $target,
            'advice_test' => self::pooledAdvice($allReturns),
            'test' => self::pooledTest($rows, ''),
            'test_excess' => self::pooledTest($rows, '_excess'),
            'companies' => $rows,
        ];
    }

    /** Une société, avec le marché pour comparer et le conseil rejoué sur toute la cote : il faut tous les cours. */
    public function detail(int $companyId): array {
        $companies = $this->companies($companyId);
        if (!$companies) {
            throw new Exception('Société introuvable');
        }
        $series = (new PriceHistory($this->pdo))->series(null);
        $allReturns = $this->allReturns($series);
        $market = self::market($allReturns);
        $last = self::lastDate($series);
        $target = PriceSeasonality::targetMonth($last ?? date('Y-m-d'));
        return [
            'session_date' => $last,
            'rules' => self::rules(),
            'market' => $market,
            'target' => $target,
            'advice_test' => self::pooledAdvice($allReturns),
            'company' => self::summary($companies[0], $series[$companyId] ?? null, $this->dividendMonths($companyId)[$companyId] ?? [], true, $market['returns'], $target),
        ];
    }

    private static function rules(): array {
        return ['min_years' => PriceSeasonality::MIN_YEARS, 'agreement_percent' => round(PriceSeasonality::AGREEMENT * 100), 'min_months_in_year' => PriceSeasonality::MIN_MONTHS_IN_YEAR, 'min_years_in_profile' => PriceSeasonality::MIN_YEARS_IN_PROFILE];
    }
}
