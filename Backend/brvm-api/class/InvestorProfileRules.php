<?php
require_once __DIR__ . '/SectorLeaderService.php';
require_once __DIR__ . '/MarketAnalytics.php';

/**
 * Règles des profils d'investisseur : ce que chacun recherche, ce qu'il
 * refuse, et comment les sociétés sont notées et retenues. Aucune lecture de
 * base ici : tout est testé dans tests/run.php.
 *
 * Chaque critère est ramené de 0 à 100 (100 = le plus favorable), puis pondéré.
 * Un refus l'emporte toujours sur la note : une société bien notée mais
 * impossible à revendre n'a pas sa place dans un profil « Trading ».
 *
 * Compatible PHP 7.4.
 */
class InvestorProfileRules {
    /** Nombre de sociétés proposées par profil, et maximum dans un même secteur. */
    const PICKS = 5;
    const MAX_PER_SECTOR = 2;
    /** En dessous, une société acceptable n'est pas assez bonne pour être proposée. */
    const MIN_SCORE = 50;
    /** Avance donnée aux sociétés déjà proposées : sans elle, deux notes voisines échangeraient leur place toutes les 10 minutes. */
    const INCUMBENT_BONUS = 3;
    /** Part minimale de la note qui doit être calculable. */
    const MIN_COVERAGE = 70;
    /** Années regardées pour la régularité du dividende (les bulletins enregistrés commencent en 2024). */
    const DIVIDEND_YEARS = 3;

    const PARTS = [
        'yield' => 'Rendement du dividende',
        'dividend_hold' => 'Dividende maintenu',
        'stability' => 'Cours stable',
        'movement' => 'Amplitude du cours',
        'fundamentals' => 'Fondamentaux',
        'income_growth' => 'Hausse du bénéfice',
        'revenue_growth' => 'Hausse du chiffre d’affaires',
        'roe' => 'Rentabilité (ROE)',
        'market' => 'Note de Bourse',
        'price' => 'Prix attractif',
        'turnover' => 'Échanges quotidiens',
        'signal' => 'Signal technique',
        'debt' => 'Dette faible',
    ];

    public static function profiles(): array {
        return [
            'rente' => [
                'label' => 'Rente', 'goal' => 'Toucher un dividende régulier, année après année.', 'horizon' => '5 ans et plus', 'risk' => 'Faible à modéré',
                'weights' => ['dividend_hold' => 30, 'yield' => 25, 'stability' => 25, 'fundamentals' => 20],
                'rules' => ['Un dividende versé chacune des 3 dernières années', 'Un dividende couvert par le bénéfice', 'Pas de titre illiquide'],
            ],
            'rendement' => [
                'label' => 'Rendement', 'goal' => 'Obtenir le dividende le plus élevé pour le prix payé, en acceptant qu’il varie.', 'horizon' => '1 à 3 ans', 'risk' => 'Modéré',
                'weights' => ['yield' => 60, 'fundamentals' => 20, 'dividend_hold' => 10, 'turnover' => 10],
                'rules' => ['Un rendement au moins égal à la médiane de la cote', 'Pas de dividende exceptionnel (plus de 20 %)', 'Un dividende qui ne dépasse pas le bénéfice', 'Pas de titre illiquide'],
            ],
            'croissance' => [
                'label' => 'Croissance', 'goal' => 'Miser sur des entreprises dont l’activité et les bénéfices augmentent.', 'horizon' => '3 à 5 ans', 'risk' => 'Modéré à élevé',
                'weights' => ['income_growth' => 30, 'revenue_growth' => 25, 'roe' => 25, 'market' => 20],
                'rules' => ['Bénéfice et chiffre d’affaires en hausse sur un an', 'Des comptes annuels récents', 'Pas de titre illiquide'],
            ],
            'valeur' => [
                'label' => 'Bonnes affaires', 'goal' => 'Acheter une entreprise saine quand son prix est bas face à son passé et à son secteur.', 'horizon' => '2 à 5 ans', 'risk' => 'Modéré',
                'weights' => ['price' => 60, 'fundamentals' => 40],
                'rules' => ['Une note fondamentale d’au moins 40, pour éviter les titres bon marché parce que l’entreprise va mal', 'Pas de titre illiquide'],
            ],
            'trading' => [
                'label' => 'Trading', 'goal' => 'Profiter des mouvements du cours sur quelques jours ou semaines.', 'horizon' => 'Quelques jours à quelques semaines', 'risk' => 'Élevé',
                'weights' => ['turnover' => 35, 'market' => 25, 'movement' => 20, 'signal' => 20],
                'rules' => ['Une liquidité moyenne ou élevée', 'Pas de signal de vente', 'Un cours qui n’est pas bloqué à sa limite de ±7,5 %'],
            ],
            'prudent' => [
                'label' => 'Prudent', 'goal' => 'Préserver son capital avec des titres calmes, solides et faciles à revendre.', 'horizon' => '3 ans et plus', 'risk' => 'Faible',
                'weights' => ['stability' => 40, 'fundamentals' => 30, 'turnover' => 20, 'debt' => 10],
                'rules' => ['Une liquidité moyenne ou élevée', 'Un cours plus calme que la moitié de la cote', 'Des comptes récents et bénéficiaires'],
            ],
        ];
    }

    /**
     * Années où un dividende a été versé parmi les dernières, et niveau du
     * dernier face à la moyenne des précédents.
     * @param array<int, array{date: string, amount: float}> $dividends du plus ancien au plus récent
     * @return array{paid_years: int, hold: ?float} hold : 100 = maintenu ou augmenté
     */
    public static function dividendRecord(array $dividends, string $today): array {
        $byYear = [];
        foreach ($dividends as $d) {
            $year = (int) substr($d['date'], 0, 4);
            $byYear[$year] = ($byYear[$year] ?? 0) + $d['amount'];
        }
        // La saison des dividendes va de mai à octobre : avant, une année sans versement ne prouve rien.
        $last = (int) substr($today, 0, 4);
        if (!isset($byYear[$last]) && (int) substr($today, 5, 2) < 11) {
            $last--;
        }
        $kept = [];
        for ($year = $last - self::DIVIDEND_YEARS + 1; $year <= $last; $year++) {
            if (isset($byYear[$year])) {
                $kept[] = $byYear[$year];
            }
        }
        $latest = array_pop($kept);
        $average = $kept ? array_sum($kept) / count($kept) : null;
        return [
            'paid_years' => ($latest === null ? 0 : 1) + count($kept),
            'hold' => $average > 0 ? round(min(1, $latest / $average) * 100, 1) : null,
        ];
    }

    /** Part du bénéfice versée en dividendes, en %, d'après le rendement net et le PER du bulletin. */
    public static function payout(?float $yield, ?float $per): ?float {
        return $yield > 0 && $per > 0 ? round($yield * $per, 0) : null;
    }

    /** Critères de chaque société ramenés de 0 à 100. @param array<int, array> $companies company_id => chiffres bruts */
    public static function parts(array $companies): array {
        $percentiles = function (string $key, int $sign = 1) use ($companies) {
            return SectorLeaderService::percentiles(array_map(function ($c) use ($key, $sign) { return $c[$key] === null ? null : $c[$key] * $sign; }, $companies));
        };
        $ranked = [
            'yield' => $percentiles('dividend_yield'), 'income_growth' => $percentiles('income_growth'), 'revenue_growth' => $percentiles('revenue_growth'),
            'roe' => $percentiles('roe'), 'turnover' => $percentiles('median_turnover'), 'debt' => $percentiles('debt', -1),
        ];
        $parts = [];
        foreach ($companies as $id => $c) {
            $parts[$id] = array_map(function ($values) use ($id) { return $values[$id]; }, $ranked) + [
                'dividend_hold' => $c['dividend_hold'], 'stability' => $c['stability'], 'movement' => $c['stability'] === null ? null : 100 - $c['stability'],
                'fundamentals' => $c['fundamentals'], 'market' => $c['score'], 'price' => $c['price'],
                'signal' => $c['signal'] === null ? null : ($c['signal'] + 2) * 25,
            ];
        }
        return $parts;
    }

    /** Pourquoi ce profil refuse la société ; null si elle est acceptable. */
    public static function exclusion(string $profile, array $c, ?float $medianYield): ?string {
        $illiquid = $c['liquidity'] === null || $c['liquidity'] === 'Illiquide';
        $hardToSell = $illiquid || $c['liquidity'] === 'Faible';
        $loss = $c['roe'] !== null && $c['roe'] < 0;
        switch ($profile) {
            case 'rente':
                if ($c['paid_years'] < self::DIVIDEND_YEARS) return "dividende versé {$c['paid_years']} année" . ($c['paid_years'] > 1 ? 's' : '') . ' sur ' . self::DIVIDEND_YEARS;
                if ($c['dividend_yield'] === null) return 'rendement inconnu ou exceptionnel';
                if ($loss || $c['per'] === null) return 'pas de bénéfice connu pour payer le dividende';
                if ($c['payout'] > 100) return 'verse plus que son bénéfice';
                return $illiquid ? 'trop peu échangée' : null;
            case 'rendement':
                if ($c['dividend_yield'] === null) return 'pas de rendement connu, ou dividende exceptionnel';
                if ($medianYield !== null && $c['dividend_yield'] < $medianYield) return 'rendement sous la médiane de la cote (' . self::fr($medianYield) . ' %)';
                if ($c['payout'] > 100) return 'verse plus que son bénéfice';
                return $illiquid ? 'trop peu échangée' : null;
            case 'croissance':
                if ($c['fundamentals'] === null) return 'pas de comptes annuels récents analysés';
                if ($c['income_growth'] === null) return 'évolution du bénéfice non mesurable';
                if ($c['income_growth'] <= 0) return 'bénéfice en baisse (' . self::fr($c['income_growth']) . ' %)';
                if ($c['revenue_growth'] === null) return 'évolution du chiffre d’affaires non mesurable';
                if ($c['revenue_growth'] <= 0) return 'chiffre d’affaires en baisse (' . self::fr($c['revenue_growth']) . ' %)';
                return $illiquid ? 'trop peu échangée' : null;
            case 'valeur':
                if ($c['price'] === null) return 'prix non comparable (perte, ou historique trop court)';
                if ($c['fundamentals'] === null) return 'pas de comptes annuels récents analysés';
                if ($c['fundamentals'] < 40) return 'fondamentaux trop faibles (' . self::fr($c['fundamentals'], 0) . ' / 100)';
                return $illiquid ? 'trop peu échangée' : null;
            case 'trading':
                if ($hardToSell) return 'pas assez d’échanges pour entrer et sortir vite';
                if ($c['at_limit']) return 'cours bloqué à sa limite de ±7,5 %';
                return $c['signal'] !== null && $c['signal'] <= -1 ? 'signal de vente' : null;
            case 'prudent':
                if ($hardToSell) return 'pas assez d’échanges pour revendre facilement';
                if ($c['fundamentals'] === null) return 'pas de comptes annuels récents analysés';
                if ($loss) return 'entreprise en perte';
                return $c['stability'] === null || $c['stability'] < 50 ? 'cours trop agité' : null;
        }
        throw new InvalidArgumentException("Profil inconnu : $profile");
    }

    /** @param array<string, ?float> $parts */
    public static function score(array $weights, array $parts): ?float {
        $sum = 0;
        $covered = 0;
        foreach ($weights as $key => $weight) {
            if (($parts[$key] ?? null) !== null) {
                $sum += $parts[$key] * $weight;
                $covered += $weight;
            }
        }
        return $covered >= self::MIN_COVERAGE ? round($sum / $covered, 1) : null;
    }

    /**
     * Note, rang et proposition de chaque société pour un profil.
     * @param array<int, array> $companies chiffres bruts
     * @param int[] $incumbents sociétés déjà proposées
     * @return array<int, array{score: ?float, rank: ?int, selected: bool, excluded_reason: ?string}>
     */
    public static function rank(string $profile, array $companies, array $parts, array $incumbents = []): array {
        $weights = self::profiles()[$profile]['weights'];
        $medianYield = MarketAnalytics::median(array_values(array_filter(array_column($companies, 'dividend_yield'), function ($y) { return $y !== null; })));
        $result = [];
        foreach ($companies as $id => $c) {
            $reason = self::exclusion($profile, $c, $medianYield);
            $score = $reason === null ? self::score($weights, $parts[$id]) : null;
            if ($reason === null && $score === null) {
                $reason = 'trop de données manquantes';
            }
            $result[$id] = ['score' => $score, 'rank' => null, 'selected' => false, 'excluded_reason' => $reason];
        }
        $eligible = array_keys(array_filter($result, function ($r) { return $r['score'] !== null; }));
        usort($eligible, function ($a, $b) use ($result) { return [$result[$b]['score'], $a] <=> [$result[$a]['score'], $b]; });
        foreach ($eligible as $i => $id) {
            $result[$id]['rank'] = $i + 1;
        }

        $weighted = [];
        foreach ($eligible as $id) {
            $weighted[$id] = $result[$id]['score'] + (in_array($id, $incumbents, true) ? self::INCUMBENT_BONUS : 0);
        }
        arsort($weighted);
        $sectors = [];
        $picked = 0;
        foreach (array_keys($weighted) as $id) {
            $sector = $companies[$id]['sector'] ?? '';
            if ($picked === self::PICKS || $result[$id]['score'] < self::MIN_SCORE || ($sectors[$sector] ?? 0) >= self::MAX_PER_SECTOR) {
                continue;
            }
            $sectors[$sector] = ($sectors[$sector] ?? 0) + 1;
            $result[$id]['selected'] = true;
            $picked++;
        }
        return $result;
    }

    /** Critères du profil où la société brille, du plus important au moins important. */
    public static function strengths(string $profile, array $parts): array {
        $weights = self::profiles()[$profile]['weights'];
        arsort($weights);
        $good = array_filter(array_keys($weights), function ($key) use ($parts) { return ($parts[$key] ?? null) !== null && $parts[$key] >= 70; });
        return array_values($good);
    }

    /** Ce qui doit alerter avant d'acheter, quel que soit le rang. */
    public static function warnings(string $profile, array $c): array {
        $w = [];
        if ($c['liquidity'] === 'Faible') $w[] = 'peu échangée : revente plus lente';
        if ($c['at_limit']) $w[] = 'cours à sa limite de ±7,5 % à la dernière séance';
        if ($c['rsi'] !== null && $c['rsi'] > 70) $w[] = 'a déjà beaucoup monté (RSI ' . self::fr($c['rsi'], 0) . ')';
        if ($profile !== 'trading' && $c['signal'] !== null && $c['signal'] <= -1) $w[] = 'signal technique de vente : il vaut peut-être mieux attendre';
        if (in_array($profile, ['rente', 'rendement'], true) && $c['dividend_hold'] !== null && $c['dividend_hold'] < 80) $w[] = 'dernier dividende inférieur à la moyenne des précédents';
        if ($profile === 'rendement' && $c['paid_years'] < self::DIVIDEND_YEARS) $w[] = "dividende versé {$c['paid_years']} année" . ($c['paid_years'] > 1 ? 's' : '') . ' sur ' . self::DIVIDEND_YEARS;
        if ($c['fundamentals'] === null) $w[] = 'comptes récents non analysés';
        elseif ($profile !== 'valeur' && $c['fundamentals'] < 40) $w[] = 'fondamentaux faibles';
        if ($c['income_growth'] !== null && $c['income_growth'] > 100) $w[] = 'bénéfice en très forte hausse : peut venir d’un gain exceptionnel';
        return $w;
    }

    private static function fr(float $value, int $decimals = 1): string {
        return str_replace('.', ',', (string) round($value, $decimals));
    }
}
