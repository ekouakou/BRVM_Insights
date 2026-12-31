<?php
/** Tests des calculs, sans base de données ni réseau : php tests/run.php */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
foreach (['BulletinQuotesParser', 'StockSplitService', 'ReturnsCalculator', 'MarketAnalytics', 'BacktestEngine', 'PortfolioPerformance', 'CompositeScoreCalculator', 'TechnicalIndicatorsCalculator', 'DataReliabilityRules', 'MarketFactorAnalytics', 'MarketFactorsScraper', 'MarketNewsScraper', 'CompanyTagRules', 'AiClientInterface', 'ReportFieldBackfillService', 'DocumentHarvestService', 'SectorLeaderService', 'FundamentalRanking', 'SectorLeaderHistory', 'BulletinHistoryImporter', 'InvestorProfileService', 'PriceAlertService', 'PriceForecast', 'PriceSeasonality', 'ValuationModelService'] as $class) {
    require_once __DIR__ . "/../class/$class.php";
}

$failures = 0;
$count = 0;
function check(string $label, $expected, $actual): void {
    global $failures, $count;
    $count++;
    $ok = is_float($expected) && is_numeric($actual) ? abs($expected - $actual) < 0.01 : $expected === $actual;
    if (!$ok) {
        $failures++;
        echo "ÉCHEC $label : attendu " . json_encode($expected) . ', obtenu ' . json_encode($actual) . "\n";
    }
}

// --- Bulletin officiel -------------------------------------------------
$symbols = ['SNTS', 'SICC', 'BNBC', 'UNXC', 'BBGC', 'SMBC', 'ETIT', 'SEMC'];
$fr = BulletinQuotesParser::parse(file_get_contents(__DIR__ . '/fixtures/boc_fr.txt'), $symbols);
check('date du bulletin', '2026-11-27', $fr['date']);
check('tous les titres lus', 8, count($fr['quotes']));
check('SNTS clôture', 3575.0, $fr['quotes']['SNTS']['close']);
check('SNTS volume', 98876, $fr['quotes']['SNTS']['volume']);
check('SNTS PER', 8.64, $fr['quotes']['SNTS']['per']);
check('SNTS dividende', 174.0, $fr['quotes']['SNTS']['dividend_net']);
check('SNTS date dividende', '2026-05-26', $fr['quotes']['SNTS']['dividend_date']);
check('titre suspendu : volume nul', 0, $fr['quotes']['SICC']['volume']);
check('titre suspendu : signalé comme tel, pas les autres', [true, false], [$fr['quotes']['SICC']['suspended'], $fr['quotes']['SNTS']['suspended']]);
check('titre suspendu : cours de référence', 8400.0, $fr['quotes']['SICC']['close']);
check('PER collé au rendement', 488.23, $fr['quotes']['BNBC']['per']);
check('date collée au montant', '2026-09-18', $fr['quotes']['SMBC']['dividend_date']);
check('PER absent', null, $fr['quotes']['UNXC']['per']);
check('PER sans dividende', 13.97, $fr['quotes']['BBGC']['per']);
check('dividende « ,92 »', 0.92, $fr['quotes']['ETIT']['dividend_net']);
check('indice composite', 453.34, $fr['indices']['BRVM-COMPOSITE']['value']);
check('indice Total Return', 182.69, $fr['indices']['BRVM – COMPOSITE TOTAL RETURN']['value']);
$en = BulletinQuotesParser::parse(file_get_contents(__DIR__ . '/fixtures/boc_en.txt'), $symbols);
check('anglais : clôture', 24000.0, $en['quotes']['SNTS']['close']);
check('anglais : dividende', 1575.0, $en['quotes']['SNTS']['dividend_net']);
check('anglais : date', '2024-05-17', $en['quotes']['SNTS']['dividend_date']);
check('anglais : PER', 7.23, $en['quotes']['SNTS']['per']);

$glued = BulletinQuotesParser::parse("        SNTS    SONATEL SN                        25 500     25 500     25 500           0,00 %      42 331 1 079 380 050          25 500            6,25 %        1 575,00    17-mai-24         6,18 %      7,69", ['SNTS'])['quotes']['SNTS'];
check('volume collé à la valeur : volume', 42331, $glued['volume']);
check('volume collé à la valeur : valeur', 1079380050.0, $glued['turnover']);
check('volume collé à la valeur : référence', 25500.0, $glued['reference']);
check('volume collé à la valeur : PER', 7.69, $glued['per']);

// --- Divisions ----------------------------------------------------------
check('division par 10', 10.0, StockSplitService::detectRatio(43850, 4385));
check('regroupement', 0.1, StockSplitService::detectRatio(4385, 43850));
check('baisse normale', null, StockSplitService::detectRatio(1000, 930));
check('trou de cotation, pas une division', null, StockSplitService::detectRatio(1000, 700));

// --- Rendements ---------------------------------------------------------
$dates = ['2026-01-01', '2026-01-02', '2026-01-03'];
$total = ReturnsCalculator::totalReturnSeries($dates, [100.0, 95.0, 95.0], [['date' => '2025-12-01', 'amount' => 50.0], ['date' => '2026-01-02', 'amount' => 9.5]]);
check('dividende réinvesti', 104.5, $total[2]);
check('dividende antérieur ignoré', 100.0, $total[0]);
check('Sortino sur tous les jours', sqrt((0.01 ** 2 + 0.02 ** 2) / 4) * sqrt(252) * 100, ReturnsCalculator::downsideDeviationPercent([-0.01, -0.02, 0.01, 0.03]));

// --- RSI ----------------------------------------------------------------
$rsi = new ReflectionMethod('TechnicalIndicatorsCalculator', 'computeRSI');
$rsi->setAccessible(true);
$calculator = (new ReflectionClass('TechnicalIndicatorsCalculator'))->newInstanceWithoutConstructor();
check('RSI titre figé', 50.0, $rsi->invoke($calculator, array_fill(0, 20, 1495.0), 14));
check('RSI hausse continue', 100.0, $rsi->invoke($calculator, range(100, 120), 14));
// Série de référence de Wilder (New Concepts in Technical Trading Systems, 1978).
$wilder = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
$wilderRsi = TechnicalIndicatorsCalculator::rsiSeries($wilder, 14);
check('RSI Wilder, première valeur', 70.46, round($wilderRsi[14], 2));
check('RSI Wilder, valeur lissée', 66.25, round($wilderRsi[15], 2));
check('RSI Wilder, cinquième valeur lissée', 57.92, round($wilderRsi[19], 2));
check('RSI : titre figé après une baisse redevient neutre', 50.0, $rsi->invoke($calculator, array_merge(range(120, 100), array_fill(0, 14, 100.0)), 14));
check('moyenne de Wilder', 3.33, TechnicalIndicatorsCalculator::wilderAverage([1, 2, 3, 6], 3));
check('moyenne de Wilder : série trop courte', null, TechnicalIndicatorsCalculator::wilderAverage([1, 2], 3));

// --- Liquidité et score -------------------------------------------------
check('liquidité élevée', 'Élevée', MarketAnalytics::liquidityLabel(50000000, 0.0));
check('trop de jours sans échange', 'Illiquide', MarketAnalytics::liquidityLabel(50000000, 0.5));
check('valorisation à la médiane', 50.0, CompositeScoreCalculator::sectorValuationSubScore(['per' => 10.0, 'sector_per' => 10.0, 'yield' => null, 'sector_yield' => null]));
check('deux fois moins cher', 100.0, CompositeScoreCalculator::sectorValuationSubScore(['per' => 5.0, 'sector_per' => 10.0, 'yield' => null, 'sector_yield' => null]));

// --- Backtest -----------------------------------------------------------
function session(string $date, float $open, float $close, int $volume, ?string $signal = null, float $variation = 0.0): array {
    return ['date' => $date, 'open' => $open, 'close' => $close, 'volume' => $volume, 'variation' => $variation, 'signal' => $signal];
}
$options = ['capital' => 100000.0, 'fee_percent' => 0.0, 'participation_percent' => 100.0];
$run = BacktestEngine::simulate([
    session('2026-01-01', 90, 100, 100000, 'buy'),
    session('2026-01-02', 110, 120, 100000, 'sell'),
    session('2026-01-05', 121, 130, 100000),
], [], $options);
check('achat à l’ouverture du lendemain', 110.0, $run['trades'][0]['entry_price']);
check('vente à l’ouverture du lendemain', 121.0, $run['trades'][0]['exit_price']);
check('rendement', 10.0, $run['trades'][0]['return_percent']);
$run = BacktestEngine::simulate([
    session('2026-01-01', 100, 100, 1000, 'buy'), session('2026-01-02', 100, 100, 0), session('2026-01-05', 100, 100, 100000, 'sell'), session('2026-01-06', 100, 100, 100000),
], [], ['fee_percent' => 1.0] + $options);
check('pas d’échange : ordre reporté', '2026-01-05', $run['trades'][0]['entry_date']);
check('frais à l’achat et à la vente', -1.98, $run['trades'][0]['return_percent']);
$run = BacktestEngine::simulate([
    session('2026-01-01', 100, 100, 1000, 'buy'), session('2026-01-02', 107, 107, 5000, null, 7.0), session('2026-01-05', 110, 112, 100000),
], [], $options);
check('titre bloqué à la hausse : pas d’achat', '2026-01-05', $run['open_position']['entry_date']);
$run = BacktestEngine::simulate([
    session('2026-01-01', 100, 100, 1000, 'buy'), session('2026-01-02', 100, 100, 1000), session('2026-01-05', 200, 200, 100000),
], [], ['participation_percent' => 50.0] + $options);
check('ordre étalé selon le volume', 133.33, $run['open_position']['entry_price']);
$run = BacktestEngine::simulate([
    session('2026-01-01', 100, 100, 100000, 'buy'), session('2026-01-02', 100, 100, 100000), session('2026-01-05', 100, 100, 100000),
], [['date' => '2026-01-03', 'amount' => 5.0]], $options);
check('dividende encaissé', 5.0, $run['return_percent']);

// --- Portefeuille -------------------------------------------------------
$result = PortfolioPerformance::compute(
    [['company_id' => 1, 'symbol' => 'X', 'name' => 'X', 'quantity' => 10.0, 'price' => 100.0, 'date' => '2026-01-10', 'close' => 110.0]],
    [1 => [['date' => '2026-01-05', 'amount' => 50.0], ['date' => '2026-02-01', 'amount' => 5.0]]],
    [['date' => '2026-01-02', 'value' => 100.0], ['date' => '2026-03-01', 'value' => 120.0]],
    ['fee_percent' => 1.0, 'capital_gain_tax_percent' => 0.0]
);
check('investi avec frais', 1010.0, $result['totals']['invested']);
check('gain net : cours + dividende - frais', 129.0 - 0.0, $result['totals']['net_gain'] + 0.0);
check('seuil de rentabilité', 96.97, $result['positions'][0]['break_even_price']);
check('indice depuis l’achat', 20.0, $result['benchmark']['index_return_percent']);

// --- Fiabilité des données ---------------------------------------------
$R = 'DataReliabilityRules';
check('unité : millions', 1e6, $R::unitFactor(['revenue' => 79563, 'net_income' => 36520, 'total_equity' => 120570, 'total_assets' => 1126270], 469e9));
check('unité : milliers', 1e3, $R::unitFactor(['revenue' => 172182502, 'total_assets' => 202603319], 116e9));
check('unité : milliards', 1e9, $R::unitFactor(['revenue' => 1197.1, 'total_assets' => 2554.1], 3087e9));
check('unité : déjà en francs', 1.0, $R::unitFactor(['revenue' => 3793900000, 'net_income' => -221700000], 14.8e9, 3));
check('unité : sans capitalisation', null, $R::unitFactor(['revenue' => 1000], null));
check('unité annoncée', 1e6, $R::declaredUnit('ACTIF (en millions de FCFA)'));
check('retard : jeudi après mercredi', 1, $R::businessDaysAfter('2026-12-30', '2026-12-31'));
check('retard : week-end et férié non comptés', 1, $R::businessDaysAfter('2026-12-24', '2026-12-28', ['2026-12-25']));
check('retard : même jour', 0, $R::businessDaysAfter('2026-12-30', '2026-12-30'));
check('mois manquants', ['2023-08', '2023-10'], $R::missingMonths(['2023-07', '2023-09', '2023-11', '2023-07']));
check('poste en milliers parmi des francs', 1000.0, $R::lineUnitFactor(5200, [5.1e6, 4.9e6, 5.3e6]));
check('poste en francs parmi des milliers', 0.001, $R::lineUnitFactor(5.2e9, [5.1e6, 4.9e6]));
check('poste au même niveau', null, $R::lineUnitFactor(8e6, [5.1e6, 4.9e6]));
check('poste : une seule autre année', null, $R::lineUnitFactor(5200, [5.1e6]));
check('saut impossible le lendemain', true, $R::impossibleJump(24000, 2400, 1));
check('variation permise sur trois séances', false, $R::impossibleJump(1000, 1180, 3));
check('écart permis après deux mois', false, $R::impossibleJump(1000, 1800, 40));
check('unités contradictoires', null, $R::declaredUnit('en millions puis en milliers'));
$mixed = $R::rescale(['revenue' => 77672808, 'revenue_prior_year' => 69917211, 'total_assets' => 54277216, 'capex' => 1976220163, 'dividend_per_share' => 50], 1e3);
check('conversion', 77672808000.0, $mixed['revenue']);
check('montant déjà en francs laissé tel quel', false, isset($mixed['capex']));
check('dividende par action jamais converti', false, isset($mixed['dividend_per_share']));
check('marge en fraction', 10.009, $R::ratioMismatches(['revenue' => 13298, 'net_income' => 1331, 'net_margin_percent' => 0.1001])['net_margin_percent']['expected']);
check('marge exacte', [], $R::ratioMismatches(['revenue' => 13298, 'net_income' => 1331, 'net_margin_percent' => 10.0]));
check('ROE semestriel non jugé', [], $R::ratioMismatches(['net_income' => 10, 'total_equity' => 100, 'roe_percent' => 20], 6));
check('N-1 déduit de la croissance', 1000.0, $R::growthIssue(['revenue' => 1100, 'revenue_prior_year' => 0.1, 'revenue_growth_percent' => 10])['suggested']);
check('croissance fausse', 'growth', $R::growthIssue(['revenue' => 1100, 'revenue_prior_year' => 1000, 'revenue_growth_percent' => 0.1])['type']);
$digits = $R::digitsOf('Produit net bancaire 79 563 68 063 ; total 1.126.270');
check('montant retrouvé (millions)', true, $R::appearsIn(79563000000, $digits));
check('montant absent', false, $R::appearsIn(81234000000, $digits));
check('clôture précédente fausse', 11200.0, $R::quoteIssue(10360, 10360, -7.5, 11200)['previous_close']);
check('détachement de dividende, pas une erreur', null, $R::quoteIssue(8100, 7900, 2.53, 8400));
check('variation inexpliquée : rien de proposé', null, $R::quoteIssue(100, 100, 3, 100)['previous_close']);

// --- Facteurs de marché -------------------------------------------------
$monthly = MarketFactorAnalytics::monthlyAverages([['date' => '2026-01-05', 'value' => 10], ['date' => '2026-01-20', 'value' => 20], ['date' => '2026-02-03', 'value' => 30]]);
check('moyenne mensuelle', 15.0, $monthly['2026-01']);
check('mois précédent en janvier', '2025-12', MarketFactorAnalytics::addMonths('2026-01', -1));
check('mois suivant en décembre', '2027-01', MarketFactorAnalytics::addMonths('2026-12', 1));
check('variation sur 1 mois', 100.0, MarketFactorAnalytics::changePercent($monthly, 1));
check('variation : mois de référence absent', null, MarketFactorAnalytics::changePercent($monthly, 3));
check('conversion en FCFA', 6000.0, MarketFactorAnalytics::toXof(['2026-01' => 10.0, '2026-02' => 12.0], ['2026-01' => 600.0])['2026-01']);
check('conversion : mois sans taux écarté', 1, count(MarketFactorAnalytics::toXof(['2026-01' => 10.0, '2026-02' => 12.0], ['2026-01' => 600.0])));
check('pression : coût en hausse', 'defavorable', MarketFactorAnalytics::pressure(12.0, -1));
check('pression : prix de vente en hausse', 'favorable', MarketFactorAnalytics::pressure(12.0, 1));
check('pression : facteur stable', 'neutre', MarketFactorAnalytics::pressure(3.0, 1));
check('pression : sens incertain', 'a_surveiller', MarketFactorAnalytics::pressure(-9.0, 0));
$factorSeries = [];
$followerSeries = [];
$level = 100.0;
$followerLevel = 50.0;
$moves = [4, -3, 6, -5, 2, 7, -6, 3, -2, 5, -4, 6, -3, 2, 4, -5];
foreach ($moves as $i => $move) {
    $month = MarketFactorAnalytics::addMonths('2025-01', $i);
    $level *= 1 + $move / 100;
    $factorSeries[$month] = $level;
    // Le titre répète le mouvement du facteur un mois plus tard.
    $followerLevel *= 1 + ($i > 0 ? $moves[$i - 1] : 0) / 100;
    $followerSeries[$month] = $followerLevel;
}
$sensitivity = MarketFactorAnalytics::sensitivity($followerSeries, $factorSeries);
check('sensibilité : décalage retrouvé', 1, $sensitivity['best_lag']);
check('sensibilité : corrélation parfaite au bon décalage', 1.0, $sensitivity['lags'][1]['r']);
check('sensibilité : jugée significative', true, $sensitivity['lags'][1]['significant']);
check('corrélation : trop peu de mois', null, MarketFactorAnalytics::correlation(['2026-02' => 1.0, '2026-03' => 2.0], ['2026-02' => 1.0, '2026-03' => 2.0]));
$stats = MarketFactorAnalytics::seriesStats(['2026-01' => 100.0, '2026-02' => 120.0, '2026-03' => 90.0, '2026-04' => 108.0, '2026-05' => 99.0, '2026-06' => 110.0, '2026-07' => 105.0]);
check('stats : plus haut', '2026-02', $stats['max']['month']);
check('stats : plus bas', 90.0, $stats['min']['value']);
check('stats : variation sur la période', 5.0, $stats['change_percent']);
check('stats : place du dernier niveau', 50, $stats['percentile']);
check('stats : plus forte baisse', -25.0, $stats['max_drawdown']['percent']);
check('stats : sommet avant la baisse', '2026-02', $stats['max_drawdown']['peak_month']);
check('stats : meilleur mois', '2026-02', $stats['best_month']['month']);
check('stats : pire mois', -25.0, $stats['worst_month']['percent']);
check('stats : volatilité calculée', true, $stats['volatility_percent'] > 0);
check('stats : série trop courte', null, MarketFactorAnalytics::seriesStats(['2026-01' => 1.0, '2026-02' => 2.0]));
check('base 100', 150.0, MarketFactorAnalytics::rebase(['2026-01' => 40.0, '2026-02' => 60.0], '2026-01')['2026-02']);
check('base 100 : mois de base absent', 0, count(MarketFactorAnalytics::rebase(['2026-02' => 60.0], '2026-01')));
check('fenêtre : derniers mois', ['2026-02', '2026-03'], array_keys(MarketFactorAnalytics::window(['2026-03' => 3.0, '2026-01' => 1.0, '2026-02' => 2.0], 2)));

$ecb = MarketFactorsScraper::parseEcbRates('<Cube><Cube time="2026-12-24"><Cube currency="USD" rate="1.0695"/><Cube currency="JPY" rate="160.1"/></Cube><Cube time="2026-12-23"><Cube currency="JPY" rate="160"/></Cube></Cube>');
check('BCE : cours lu', 1.0695, $ecb['2026-12-24']);
check('BCE : jour sans dollar écarté', 1, count($ecb));
$bceao = MarketFactorsScraper::parseBceaoRates('<div>Taux d\'inflation : 0,0 % (2025) <a>Voir plus</a> Taux minimum de soumission&nbsp;: 3,00 %</div><p>Taux du guichet de prêt marginal: 5,00 % Effectifs depuis le 16 mars 2026</p>');
check('BCEAO : taux minimum', 3.0, $bceao['minimum']);
check('BCEAO : guichet marginal', 5.0, $bceao['marginal']);
check('BCEAO : date d\'effet', '2026-03-16', $bceao['effective_date']);
check('BCEAO : page sans taux', null, MarketFactorsScraper::parseBceaoRates('<p>Maintenance</p>'));
$pink = MarketFactorsScraper::parsePinkSheetXml(
    '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row>'
    . '<row r="5"><c r="B5" t="s"><v>1</v></c><c r="C5" t="s"><v>2</v></c><c r="D5" t="s"><v>3</v></c></row>'
    . '<row r="6"><c r="B6" t="s"><v>4</v></c></row>'
    . '<row r="7"><c r="A7" t="s"><v>5</v></c><c r="B7"><v>80.5</v></c><c r="C7"><v>2.1</v></c><c r="D7" t="s"><v>6</v></c></row></sheetData>',
    '<sst><si><t>World Bank Commodity Price Data</t></si><si><t>Crude oil, Brent</t></si><si><t>Rubber, TSR20 **</t></si><si><t>Rubber, RSS3</t></si><si><t>($/bbl)</t></si><si><t>2026M11</t></si><si><t>…</t></si></sst>',
    ['Crude oil, Brent', 'Rubber, TSR20', 'Cocoa']
);
check('Pink Sheet : prix lu', 80.5, $pink['Crude oil, Brent']['2026-11-01']);
check('Pink Sheet : intitulé avec astérisques', 2.1, $pink['Rubber, TSR20']['2026-11-01']);
check('Pink Sheet : colonne absente', 0, count($pink['Cocoa']));

$listed = ['SNTS', 'ECOC', 'ETIT', 'CIEC', 'SDSC', 'PRSC', 'ORAC', 'BOABF', 'BOAB', 'SIBC'];
check('actualité : nom d\'usage', ['SNTS'], MarketNewsScraper::matchCompanies('Sénégal : Sonatel réagit à la sanction', $listed));
check('actualité : deux sociétés', ['SDSC', 'PRSC'], MarketNewsScraper::matchCompanies('BRVM : AGL CI rebondit, Tractafric Motors sous pression', $listed));
check('actualité : filiale et non le groupe', ['ECOC'], MarketNewsScraper::matchCompanies('Ecobank Côte d’Ivoire relève son dividende', $listed));
check('actualité : pays distingués', ['BOABF'], MarketNewsScraper::matchCompanies('BOA Burkina publie ses comptes', $listed));
check('actualité : sigle en majuscules seulement', [], MarketNewsScraper::matchCompanies('Dupont & Cie cède sa filiale, la sib reste', $listed));
check('actualité : sigle reconnu', ['CIEC'], MarketNewsScraper::matchCompanies('La CIE annonce un dividende', $listed));
check('actualité : Orange hors Côte d\'Ivoire', [], MarketNewsScraper::matchCompanies('Orange Mali lance la 5G', $listed));
check('actualité : facteur reconnu', ['CACAO'], MarketNewsScraper::matchFactors('Côte d’Ivoire : la campagne cacaoyère démarre'));
check('actualité : deux facteurs', ['CAOUTCHOUC', 'HUILE_PALME'], MarketNewsScraper::matchFactors("Hévéa et huile de palme : les cours remontent"));
check('actualité : taux BCEAO, les deux taux', ['BCEAO_TAUX_MIN', 'BCEAO_TAUX_MARGINAL'], MarketNewsScraper::matchFactors('La BCEAO maintient son taux directeur'));
check('actualité : « or » conjonction ignoré', [], MarketNewsScraper::matchFactors('Or, la croissance ralentit au Togo'));
check('actualité : or métal', ['OR'], MarketNewsScraper::matchFactors("Mali : la production d'or recule"));
check('actualité : dollar', ['USD_XOF'], MarketNewsScraper::matchFactors('Le dollar au plus haut face à l’euro'));
check('Sika : suffixe Burkina', 'bf', MarketNewsScraper::sikaSuffix('BANK OF AFRICA BURKINA FASO'));
check('Sika : suffixe par défaut', 'ci', MarketNewsScraper::sikaSuffix("SOLIBRA COTE D'IVOIRE"));
check('Sika : Niger et non Nigeria', 'ci', MarketNewsScraper::sikaSuffix('BANQUE DU NIGERIA'));
$feed = MarketNewsScraper::parseSikaFeed('<ul><li class="news-item"><a class="news-thumb" href="/marches/a_1"></a><a class="news-title" href="/marches/a_1"> BRVM : l&#39;indice  recule </a><time class="news-date" datetime="2026-12-28T12:20:43">28/12/2026</time></li></ul>');
check('Sika : titre nettoyé', "BRVM : l'indice recule", $feed[0]['title']);
check('Sika : date', '2026-12-28 12:20:43', $feed[0]['published_at']);
$page = MarketNewsScraper::parseSikaCompanyPage('<span class="sp1"> 18/12/26 </span> <a class="lks" href="/marches/b_2">Sonatel en tête</a><br />');
check('Sika, page société : date', '2026-12-18 00:00:00', $page[0]['published_at']);
check('Sika, page société : lien', 'https://www.sikafinance.com/marches/b_2', $page[0]['url']);
$rss = MarketNewsScraper::parseRss('<?xml version="1.0"?><rss><channel><item><title>Sonatel sanctionnée</title><link>https://exemple.test/a</link><pubDate>Mon, 28 Dec 2026 07:34:39 +0000</pubDate></item></channel></rss>');
check('RSS : date en UTC', '2026-12-28 07:34:39', $rss[0]['published_at']);
check('RSS : flux illisible', 0, count(MarketNewsScraper::parseRss('<html>blocage</html>')));

// --- Texte des articles de presse ---
$long = str_repeat('Le chiffre d\'affaires progresse nettement sur la période. ', 5);
$sika = '<html><body><div class="menu_head"><p>Menu du site, à ne pas reprendre dans le texte de l\'article enregistré.</p></div>'
    . '<div class="share_art"><a>Partager</a></div><div class="inarticle txtbig"><article>'
    . '<p><img src="/a.png" alt="" /></p><p>Sonatel a publi&eacute; ses r&eacute;sultats. ' . $long . '</p>'
    . '<h2>Perspectives</h2><ul><li>Hausse du dividende</li><li>Facebook</li></ul>'
    . '<table><tr><th>Poste</th><th>2026</th></tr><tr><td>R&eacute;sultat net</td><td>413 588</td></tr></table>'
    . '<script>alert(1)</script></article></div><div class="footer"><p>Pied de page du site.</p></div></body></html>';
$text = MarketNewsScraper::extractArticle($sika, 'sika_finance');
check('article : accents et entités décodés', true, strpos($text, 'Sonatel a publié ses résultats.') === 0);
check('article : intertitre, liste et tableau repris', true, strpos($text, "\n\nPerspectives\n\n- Hausse du dividende\n\nPoste | 2026\n\nRésultat net | 413 588") !== false);
check('article : menu, pied de page, script et boutons de partage écartés', false, (bool) preg_match('/Menu du site|Pied de page|alert|Facebook|Partager/', $text));
$old = '<div class="inarticle"><article><div><img src="/a.png" /></div><div>Le marché a rebondi ce mardi. ' . $long . '</div><div>&nbsp;</div><div><div>Les actions Total CI ont reculé. ' . $long . '</div></div><p>Publié le 02/01/24</p></article></div>';
$text = MarketNewsScraper::extractArticle($old, 'sika_finance');
check('ancien article en <div> : paragraphes repris une seule fois', 1, substr_count($text, 'Le marché a rebondi ce mardi.'));
check('ancien article en <div> : second paragraphe', true, strpos($text, 'Les actions Total CI ont reculé.') !== false);
$wall = '<article><div class="entry-content fa-article__content"><p>Le marché secondaire des titres publics progresse. ' . $long . '</p><ul><li>Facebook</li><li>Linkedin</li></ul><p>Pour poursuivre la lecture de ce contenu, abonnez-vous dès maintenant.</p></div></article>';
$text = MarketNewsScraper::extractArticle($wall, 'financial_afrik');
check('article réservé aux abonnés : extrait repris', true, strpos($text, 'Le marché secondaire') === 0);
check('article réservé aux abonnés : signalé comme partiel', true, MarketNewsScraper::isPartial($text));
check('article complet : pas signalé comme partiel', false, MarketNewsScraper::isPartial('Sonatel publie ses résultats. Les abonnés mobiles progressent de 5 %.'));
check('page sans article : rien', '', MarketNewsScraper::extractArticle('<html><body><div class="inarticle"><article><p>Erreur 404</p></article></div></body></html>', 'sika_finance'));
check('page vide : rien', '', MarketNewsScraper::extractArticle('', 'sika_finance'));
$recap = 'Sonatel soutient les indices. Ecobank CI recule. Le titre ECOC perd 2 %. Palmarès : Sonatel en tête. La SAPH CI bondit, SAPH CI en tête, la SAPH CI signe un record.';
check('rattachement par le texte : trois citations au moins', ['SPHC'], MarketNewsScraper::companiesCitedIn($recap, ['SNTS', 'ECOC', 'SPHC', 'SGBC'], 3));
check('rattachement par le texte : seuil de deux', ['SNTS', 'ECOC', 'SPHC'], MarketNewsScraper::companiesCitedIn($recap, ['SNTS', 'ECOC', 'SPHC', 'SGBC'], 2));
check('adresse : entités décodées', 'https://exemple.test/noël_1', MarketNewsScraper::decodeUrl('https://exemple.test/no&#xEB;l_1'));
check('adresse : caractères spéciaux encodés pour le serveur', 'https://exemple.test/no%C3%ABl_1?a=1&b=2', MarketNewsScraper::fetchableUrl('https://exemple.test/no&#xEB;l_1?a=1&amp;b=2'));
$feed = MarketNewsScraper::parseSikaFeed('<ul><li class="news-item"><a class="news-title" href="/marches/no&#xEB;l_3">Séance de Noël</a></li></ul>');
check('Sika : adresse enregistrée en clair', 'https://www.sikafinance.com/marches/noël_3', $feed[0]['url']);
check('texte collé à la main : fins de ligne, espaces et lignes vides remis au propre', "Premier paragraphe.\nSuite.\n\nSecond.", MarketNewsScraper::normalizeText("  Premier \t paragraphe.  \r\nSuite.\r\n\r\n\r\n\r\n  Second.  \n\n"));
check('texte collé à la main : que des espaces = vide', '', MarketNewsScraper::normalizeText(" \r\n \t \n"));
$decisions = [['date' => '2025-06-16', 'value' => 3.25], ['date' => '2026-03-16', 'value' => 3.0]];
check('taux : inchangé depuis plus de trois mois', 0.0, MarketFactorAnalytics::rateChange($decisions, '2026-12-28'));
check('taux : baisse décidée dans les trois mois', -0.25, MarketFactorAnalytics::rateChange($decisions, '2026-04-10'));
check('taux : une seule décision, récente = niveau antérieur inconnu', null, MarketFactorAnalytics::rateChange([['date' => '2026-03-16', 'value' => 3.0]], '2026-04-10'));
check('taux : aucune décision', null, MarketFactorAnalytics::rateChange([], '2026-04-10'));
check('taux : baisse favorable quand la hausse est défavorable', 'favorable', MarketFactorAnalytics::ratePressure(-0.25, -1));
check('taux : mouvement de sens incertain = à surveiller', 'a_surveiller', MarketFactorAnalytics::ratePressure(0.25, 0));
check('taux : inchangé = stable', 'neutre', MarketFactorAnalytics::ratePressure(0.0, -1));
check('taux : inconnu', 'inconnu', MarketFactorAnalytics::ratePressure(null, 1));
$list = MarketNewsScraper::parseSikaNewsList('<span class="sp1">18/12/26 16:04</span> <a href="/marches/sonatel-en-t&#xEA;te_66454">Sonatel en t&#234;te</a><br /> <span class="sp1">30/10/26 08:35</span> <a href="/premium/resultat-net_65361">Hausse du r&eacute;sultat net</a><br />');
check('Sika, actus d\'une valeur : deux articles', 2, count($list));
check('Sika, actus d\'une valeur : date et heure', '2026-12-18 16:04:00', $list[0]['published_at']);
check('Sika, actus d\'une valeur : titre et adresse en clair', ['Sonatel en tête', 'https://www.sikafinance.com/marches/sonatel-en-tête_66454'], [$list[0]['title'], $list[0]['url']]);
check('Sika, actus d\'une valeur : article réservé aux abonnés gardé', 'https://www.sikafinance.com/premium/resultat-net_65361', $list[1]['url']);
$cotation = '<span class="sp1"> 18/12/26 </span> <a class="lks" href="/marches/b_2">Sonatel en tête</a><br /><div class="head_pkb cp">COMMUNIQUES</div> <span class="sp1"> 08/12/2026 </span> <a class="lks" href="/docs/sonatel-communique-de-presse.pdf">SONATEL : Communique de Presse</a><br />';
$releases = MarketNewsScraper::parseSikaReleases($cotation);
check('Sika, communiqués : un seul, les articles ne sont pas pris', [['title' => 'SONATEL : Communique de Presse', 'url' => 'https://www.sikafinance.com/docs/sonatel-communique-de-presse.pdf', 'published_at' => '2026-12-08 00:00:00']], $releases);
check('Sika, page de cotation : les communiqués ne sont pas pris pour des articles', 1, count(MarketNewsScraper::parseSikaCompanyPage($cotation)));
check('communiqué : adresse de PDF reconnue', [true, true, false], [MarketNewsScraper::isPdfUrl('https://x.test/docs/a.pdf'), MarketNewsScraper::isPdfUrl('https://x.test/a.PDF?v=2'), MarketNewsScraper::isPdfUrl('https://x.test/marches/pdf-du-jour_12')]);

// --- Étiquettes d'entreprise automatiques ---------------------------------
$liq = function (float $median, int $zero, int $sessions = 30) { return ['median_turnover' => $median, 'zero_volume_days' => $zero, 'sessions' => $sessions, 'label' => MarketAnalytics::liquidityLabel($median, $zero / $sessions)]; };
$illiquid = CompanyTagRules::illiquid([1 => $liq(250000000.0, 0), 2 => $liq(1200000.0, 2), 3 => $liq(40000000.0, 12), 4 => $liq(100000.0, 3, 5)]);
check('peu liquide : faible valeur échangée ou séances vides', [2, 3], array_keys($illiquid));
check('peu liquide : raison lisible', '1,20 M FCFA échangés par séance (médiane), 2 séances sans échange sur 30', $illiquid[2]);
check('peu liquide : sans cotations, la règle ne décide pas', null, CompanyTagRules::illiquid([]));

$yields = [1 => 9.0, 2 => 7.0, 3 => 6.0, 4 => 4.0, 5 => 3.0, 6 => null, 7 => 8.0];
$paid = [1 => [2024, 2025, 2026], 2 => [2025, 2026], 3 => [2023, 2024, 2026], 7 => [2019, 2020, 2026]];
$income = CompanyTagRules::incomeStocks($yields, $paid, 2026);
check('rendement : au-dessus de la médiane ET dividende régulier (3 : sous la médiane ; 2 et 7 : pas assez d\'années)', [1], array_keys($income));
check('rendement : raison lisible', 'Rendement net 9,0 % (médiane du marché 6,5 %), dividende versé 3 années sur les 4 dernières', $income[1]);
check('rendement : le plancher de 5 % prime sur une médiane basse', [1], array_keys(CompanyTagRules::incomeStocks([1 => 5.5, 2 => 4.0, 3 => 3.0, 4 => 2.0, 5 => 1.0], [1 => [2024, 2025, 2026], 2 => [2024, 2025, 2026]], 2026)));
check('rendement : trop peu de rendements publiés, la règle ne décide pas', null, CompanyTagRules::incomeStocks([1 => 9.0, 2 => 7.0], $paid, 2026));

$report = function (string $end, $rev, $revPrev, $net, $netPrev) { return ['period_end_date' => $end, 'revenue' => $rev, 'revenue_prior_year' => $revPrev, 'net_income' => $net, 'net_income_prior_year' => $netPrev]; };
$reports = [
    1 => [$report('2026-06-30', 60, 50, -5, 4), $report('2025-12-31', 120, 100, 12, 10), $report('2025-12-31', 999, 100, 1, 10), $report('2024-12-31', 100000, 85000, 10000, 8000)],
    2 => [$report('2025-12-31', 92, 85.6, -0.7, 21)],
    3 => [$report('2025-12-31', 120, 100, 12, 10), $report('2023-12-31', 80, 60, 8, 6)],
    4 => [$report('2025-12-31', 120, 100, 9, 10), $report('2024-12-31', 100, 85, 10, 8)],
    5 => [$report('2025-12-31', 120000, 100, 12, 10), $report('2024-12-31', 100, 85, 10, 8)],
];
check('exercices annuels : un par année, la première analyse gagne, semestres écartés', [2025, 2024], array_column(CompanyTagRules::annualExercises($reports[1]), 'year'));
check('redressement : perte sur le dernier exercice annuel, pas sur un semestre', [2], array_keys(CompanyTagRules::turnarounds($reports)));
check('redressement : raison', "Résultat net négatif sur l'exercice 2025", CompanyTagRules::turnarounds($reports)[2]);
$growers = CompanyTagRules::growers($reports);
check('croissance : deux exercices de suite, unités différentes acceptées', [1], array_keys($growers));
check('croissance : raison', "Chiffre d'affaires +17,6 % en 2024, +20,0 % en 2025, bénéfice en hausse les deux années", $growers[1]);
check('croissance : sans rapport, la règle ne décide pas', null, CompanyTagRules::growers([]));

$profiles = CompanyTagRules::fromProfiles([
    1 => ['sector' => 'Agriculture', 'is_seasonal' => 'oui', 'parent_group_name' => 'SIFCA', 'is_trading_company' => 0, 'cyclicality_level' => 'fort', 'commodity_reference' => 'SICOM Singapour'],
    2 => ['sector' => 'Banques', 'is_seasonal' => 'non', 'parent_group_name' => '', 'is_trading_company' => '1', 'cyclicality_level' => 'modere', 'commodity_reference' => null],
    3 => ['sector' => 'Télécommunications', 'listing_status' => 'suspendue', 'is_seasonal' => 'partiellement', 'parent_group_name' => null, 'is_trading_company' => 0, 'cyclicality_level' => 'non_cyclique', 'commodity_reference' => ''],
]);
check('fiche : cyclique, défensive, banque', [[1], [3], [2]], [array_keys($profiles['cyclique']), array_keys($profiles['defensive']), array_keys($profiles['banque'])]);
check('fiche : cotation suspendue', [3 => 'Cotation suspendue par la BRVM'], $profiles['suspendue']);
check('fiche : matière, saison, groupe, trading', [[1 => 'Matière de référence : SICOM Singapour'], [1], [1 => 'Groupe : SIFCA'], [2]], [$profiles['matieres_premieres'], array_keys($profiles['saisonniere']), $profiles['filiale_groupe'], array_keys($profiles['trading'])]);

$plan = CompanyTagRules::plan(
    [1 => 'nouvelle raison', 2 => 'raison', 3 => 'raison', 5 => 'raison', 6 => 'raison'],
    [1 => ['source' => 'auto', 'note' => 'ancienne raison'], 2 => ['source' => 'auto', 'note' => 'raison'], 4 => ['source' => 'auto', 'note' => 'x'], 5 => ['source' => 'manuel', 'note' => 'mon avis'], 6 => ['source' => 'manuel', 'note' => null], 7 => ['source' => 'manuel', 'note' => 'gardée']]
);
check('recalcul : pose ce qui manque', [3 => 'raison'], $plan['add']);
check('recalcul : rafraîchit la raison des étiquettes automatiques seulement', [1 => 'nouvelle raison'], $plan['update']);
check('recalcul : retire les automatiques devenues fausses, jamais les manuelles', [4], $plan['remove']);
check('chaque règle est décrite', true, count(CompanyTagRules::DESCRIPTIONS) === 12 && !in_array('', CompanyTagRules::DESCRIPTIONS, true));

// --- Complément des analyses de rapports (trésorerie passive, capacité d'autofinancement) ---
$stored = ['key_financials' => ['revenue' => 92004268000, 'cash_position' => 76781848000, 'total_assets' => 259448239000]];
$fresh = ['revenue' => 92004268, 'cash_position' => 76781848, 'total_assets' => 259448239, 'bank_overdrafts' => 2000000, 'cash_flow_before_working_capital' => 7502862];
check('complément : unité retrouvée (réponse en milliers, analyse en francs)', 1000.0, ReportFieldBackfillService::unitFactor($stored['key_financials'], $fresh));
list($merged, $status) = ReportFieldBackfillService::merge($stored, $fresh);
check('complément : champs ramenés à l\'unité de l\'analyse', ['done', 2000000000.0, 7502862000.0], [$status, $merged['key_financials']['bank_overdrafts'], $merged['key_financials']['cash_flow_before_working_capital']]);
check('complément : le reste de l\'analyse est intact', 92004268000, $merged['key_financials']['revenue']);
check('complément : une analyse complétée n\'est pas redemandée', [true, false], [ReportFieldBackfillService::needsBackfill($stored), ReportFieldBackfillService::needsBackfill($merged)]);
list($unknown, $status) = ReportFieldBackfillService::merge($stored, ['revenue' => 5, 'bank_overdrafts' => 12]);
check('complément : unité introuvable, rien n\'est écrit mais le rapport est marqué', ['unknown_unit', false, false], [$status, array_key_exists('bank_overdrafts', $unknown['key_financials']), ReportFieldBackfillService::needsBackfill($unknown)]);
list($empty, $status) = ReportFieldBackfillService::merge($stored, ['bank_overdrafts' => null, 'cash_flow_before_working_capital' => null]);
check('complément : montants absents du rapport, notés comme tels', ['done', null], [$status, $empty['key_financials']['bank_overdrafts']]);
list($manual, ) = ReportFieldBackfillService::merge(['key_financials' => ['revenue' => 100, 'bank_overdrafts' => 7]], ['revenue' => 100, 'bank_overdrafts' => 9, 'cash_flow_before_working_capital' => 3]);
check('complément : une valeur saisie à la main n\'est pas écrasée', [7, 3.0], [$manual['key_financials']['bank_overdrafts'], $manual['key_financials']['cash_flow_before_working_capital']]);
check('complément : unités contradictoires, pas de décision', null, ReportFieldBackfillService::unitFactor(['revenue' => 1000, 'total_assets' => 5], ['revenue' => 1, 'total_assets' => 5]));
check('complément : analyse sans chiffres, rien à faire', false, ReportFieldBackfillService::needsBackfill(['key_financials' => null]));


// --- Lecture des tableaux « N / N-1 » des rapports -------------------------
require_once __DIR__ . '/../class/AccountTableExtractor.php';
check('période : mois et année', '2026-09-30', AccountTableExtractor::parsePeriod('Sep 2026'));
check('période : mois abrégé et année sur deux chiffres', '2025-12-31', AccountTableExtractor::parsePeriod('déc-25'));
check('période : date complète', '2026-06-30', AccountTableExtractor::parsePeriod('30 Juin 2026'));
check('période : jj/mm/aaaa', '2024-12-31', AccountTableExtractor::parsePeriod('31/12/2024'));
check('période : semestre', '2026-06-30', AccountTableExtractor::parsePeriod('1er semestre 2026 (1)'));
check('période : trimestre', '2025-09-30', AccountTableExtractor::parsePeriod('T3 2025'));
check('période : année seule, selon le rapport', '2025-06-30', AccountTableExtractor::parsePeriod('2025', '06-30'));
check('période : « Exercice » vaut toujours le 31/12', '2025-12-31', AccountTableExtractor::parsePeriod('Exercice 2025', '06-30'));
check('période : année coupée par la mise en page', '2025-12-31', AccountTableExtractor::parsePeriod('Déc 202 5'));
check('période : colonne des variations écartée', null, AccountTableExtractor::parsePeriod('Sep 2026 / Sep 2025'));
check('période : un libellé n\'en est pas une', null, AccountTableExtractor::parsePeriod('Produit Net Bancaire'));
check('nombre : milliers séparés par des espaces', [2026276.0, false], AccountTableExtractor::parseNumber('2 026 276'));
check('nombre : négatif entre parenthèses', [-4366.0, false], AccountTableExtractor::parseNumber('(4 366 )'));
check('nombre : pourcentage à virgule', [-16.3, true], AccountTableExtractor::parseNumber('-16,3%'));
check('nombre : points des milliers', [1234567.0, false], AccountTableExtractor::parseNumber('1.234.567'));
check('nombre : tiret seul = pas de valeur', null, AccountTableExtractor::parseNumber('-'));
check('nombre : colonnes collées refusées', null, AccountTableExtractor::parseNumber('6 803 323 412 271 126'));
check('fin de période par défaut', ['09-30', '06-30', '03-31', '12-31'], [
    AccountTableExtractor::defaultMonthDay("Rapport d'activités - 3e trimestre 2026", 'trimestriel'),
    AccountTableExtractor::defaultMonthDay("Rapport d'activités - 1er semestre 2026", 'semestriel'),
    AccountTableExtractor::defaultMonthDay("Rapport d'activités - 1er trimestre 2026", 'trimestriel'),
    AccountTableExtractor::defaultMonthDay('Etats financiers - Exercice 2025', 'etats_financiers'),
]);
check('clé de ligne : accents, casse et ponctuation ignorés', 'cout du risque', AccountTableExtractor::key('Coût  du Risque :'));
$accountText = implode("\n", [
    '                                                                        Variation',
    '                                                                   Sep 2026 / Sep 2025',
    '(en millions de FCFA)                   Sep 2025       Sep 2026             (%)     Valeur        déc-25',
    'COMPTE DE RESULTAT',
    'Produit Net Bancaire                       96 447        98 229            1,8%      1 782',
    "Charges d'exploitation                    -43 110     -    46 083           6,9%     -2 973",
    'BILAN',
    'Total Bilan                             2 026 276     2 094 557         3,4%        68 281     2 054 491',
    'Prêt et avances nets à',
    '                                          938 199       924 487        -1,5%       -13 712     1 050 803',
    'la clientèle',
    'RATIOS',
    "Coefficient d'exploitation                44,70%          46,9%",
    '',
    ' Avertissement : Les chiffres du présent communiqué ne sont pas audités.',
    "\f",
    '                                        Sep 2025       Sep 2026',
    'Produit Net Bancaire                       96 447        99 000',
    'Résultat Net                               44 437        38 954',
]);
$accounts = AccountTableExtractor::extract($accountText, '09-30');
$byLabel = [];
foreach ($accounts['rows'] as $row) { $byLabel[$row['label']] = $row; }
check('tableau : périodes et unité', [['2025-09-30', '2025-12-31', '2026-09-30'], 1000000], [$accounts['periods'], $accounts['unit_multiplier']]);
check('tableau : les colonnes « % » et « Valeur » ne sont pas prises pour des périodes', ['2025-09-30' => 96447.0, '2026-09-30' => 98229.0], $byLabel['Produit Net Bancaire']['values']);
check('tableau : signe détaché du nombre', -46083.0, $byLabel["Charges d'exploitation"]['values']['2026-09-30']);
check('tableau : libellé sur deux lignes, troisième période', ['bilan', 1050803.0], [$byLabel['Prêt et avances nets à la clientèle']['section'], $byLabel['Prêt et avances nets à la clientèle']['values']['2025-12-31']]);
check('tableau : ratio en pourcentage', ['ratios', 'pourcentage', 44.7], [$byLabel["Coefficient d'exploitation"]['section'], $byLabel["Coefficient d'exploitation"]['value_kind'], $byLabel["Coefficient d'exploitation"]['values']['2025-09-30']]);
check('tableau : même ligne redonnée avec une autre valeur = conflit signalé, première valeur gardée', [1, 6], [$accounts['conflicts'], count($accounts['rows'])]);
check('texte sans tableau : rien', [], AccountTableExtractor::extract("Le résultat net 2026 progresse par rapport à 2025.\nIl atteint 38 954 millions.")['rows']);

// --- Récupération automatique des bulletins et rapports -------------------
check('tour de rôle : première tranche', [['A', 'B'], 2], DocumentHarvestService::nextBatch(['A', 'B', 'C', 'D', 'E'], 0, 2));
check('tour de rôle : dernière tranche incomplète, retour au début', [['E'], 0], DocumentHarvestService::nextBatch(['A', 'B', 'C', 'D', 'E'], 4, 2));
check('tour de rôle : curseur périmé (liste raccourcie)', [['A', 'B'], 2], DocumentHarvestService::nextBatch(['A', 'B', 'C'], 7, 2));
check('tour de rôle : aucune société', [[], 0], DocumentHarvestService::nextBatch([], 3, 2));
check('type de rapport : annuel', 'annuel', DocumentHarvestService::inferReportType('Rapport annuel 2025 - SONATEL'));
check('type de rapport : états financiers accentués', 'etats_financiers', DocumentHarvestService::inferReportType('États financiers 2025'));
check('type de rapport : trimestriel', 'trimestriel', DocumentHarvestService::inferReportType("Rapport d'activité du 3ème trimestre 2026"));
check('type de rapport : inconnu', 'autre', DocumentHarvestService::inferReportType('Communiqué'));
check('date du rapport lue dans le nom du fichier', '2026-10-29', DocumentHarvestService::inferReportDate('https://www.brvm.org/sites/default/files/20261029_-_rapport_t3.pdf'));
check('date du rapport illisible ou impossible', [null, null], [DocumentHarvestService::inferReportDate('https://www.brvm.org/sites/default/files/rapport.pdf'), DocumentHarvestService::inferReportDate('https://x/20261345_r.pdf')]);
check('seuil des documents récents', '2026-11-30', DocumentHarvestService::recentCutoff('2026-12-30'));

// --- Leaders par secteur ---------------------------------------------------
$dates = ['2026-12-21', '2026-12-22', '2026-12-23'];
check('performance depuis une séance donnée', 10.0, SectorLeaderService::performanceSince($dates, [100.0, 200.0, 220.0], [], '2026-12-22'));
check('performance : dividende inclus', 15.0, SectorLeaderService::performanceSince($dates, [100.0, 100.0, 100.0], [['date' => '2026-12-22', 'amount' => 15.0]], '2026-12-21'));
check('performance : dividende antérieur au départ ignoré', 0.0, SectorLeaderService::performanceSince($dates, [100.0, 100.0, 100.0], [['date' => '2026-12-22', 'amount' => 15.0]], '2026-12-22'));
check('performance : départ un jour sans cours = cours précédent', 120.0, SectorLeaderService::performanceSince($dates, [100.0, 200.0, 220.0], [], '2026-12-21'));
check('performance : société pas encore cotée au départ', null, SectorLeaderService::performanceSince($dates, [100.0, 200.0, 220.0], [], '2026-12-01'));
check('part de la cote battue, ex æquo et valeur absente', ['a' => 100.0, 'b' => 25.0, 'c' => 25.0, 'd' => null], array_map(function ($v) { return $v === null ? null : (float) $v; }, SectorLeaderService::percentiles(['a' => 5, 'b' => 1, 'c' => 1, 'd' => null])));
// Historique des leaders par secteur
$sessions = [];
for ($i = 0; $i < 30; $i++) {
    $sessions[] = date('Y-m-d', strtotime("2026-01-01 +$i days"));
}
$steady = function ($rate) use ($sessions) { return array_map(function ($i) use ($rate) { return 100.0 + $rate * $i; }, array_keys($sessions)); };
$rising = $steady(1.0);
$jump = $steady(0.0);
$jump[29] = 1000.0;
$book = [
    1 => ['sector_id' => 1, 'dates' => $sessions, 'closes' => $rising],
    2 => ['sector_id' => 1, 'dates' => $sessions, 'closes' => $jump],
    3 => ['sector_id' => 2, 'dates' => array_slice($sessions, 28), 'closes' => [50.0, 51.0]],
];
$history = SectorLeaderHistory::rankSessions($sessions, 20, $book, []);
check('historique : une ligne par séance demandée', [$sessions[20], $sessions[29], 10], [array_keys($history)[0], array_keys($history)[9], count($history)]);
check('historique : pas de note avant 21 séances de recul', [null, 1], [$history[$sessions[20]][1]['score'], $history[$sessions[21]][1]['sector_rank']]);
check('historique : le leader change le jour du bond, pas avant', [1, 2], [$history[$sessions[28]][1]['sector_rank'], $history[$sessions[29]][1]['sector_rank']]);
check('historique : société tout juste cotée, sans note', [false, null], [isset($history[$sessions[27]][3]), $history[$sessions[29]][3]['score']]);

// Note fondamentale (Leaders par secteur)
$accounts = ['period_end_date' => '2025-12-31', 'net_income' => '120', 'net_income_prior_year' => 100, 'revenue' => 1000, 'revenue_prior_year' => 800, 'total_equity' => 600, 'total_debt' => 300];
check('fondamentaux : éléments tirés des comptes', ['roe' => 20.0, 'income_growth' => 20.0, 'loss' => false, 'after_loss' => null, 'revenue_growth' => 25.0, 'net_margin' => 12.0, 'debt' => 0.5, 'net_debt' => null, 'autonomy' => null, 'liquidity' => null], FundamentalRanking::fromAccounts($accounts, false));
check('fondamentaux : pas de ratio de dette pour une banque', null, FundamentalRanking::fromAccounts($accounts, true)['debt']);
check('fondamentaux : pas de ROE si capitaux propres négatifs', null, FundamentalRanking::fromAccounts(['total_equity' => -5] + $accounts, false)['roe']);
check('fondamentaux : pas de croissance après une perte', null, FundamentalRanking::growth(50.0, -10.0));
check('fondamentaux : retour au bénéfice, nouvelle perte, première perte, année inconnue', ['profit', 'loss', null, null], [
    FundamentalRanking::afterLoss(50.0, -10.0), FundamentalRanking::afterLoss(-5.0, -10.0), FundamentalRanking::afterLoss(-5.0, 10.0), FundamentalRanking::afterLoss(5.0, null),
]);
$afterLoss = function (?string $state) {
    $same = ['roe' => 20, 'per' => 8, 'dividend_yield' => 5];
    return FundamentalRanking::scores([1 => ['roe' => 30, 'income_growth' => null, 'after_loss' => $state] + $same, 2 => $same + ['income_growth' => 40], 3 => $same + ['income_growth' => -40]])[1];
};
check('fondamentaux : après une perte, la note baisse au lieu d\'ignorer l\'évolution du bénéfice', [true, true], [$afterLoss('profit') < $afterLoss(null), $afterLoss('loss') < $afterLoss('profit')]);
$noPer = function (?bool $loss) {
    $same = ['roe' => 20, 'income_growth' => 5, 'dividend_yield' => 5];
    return FundamentalRanking::scores([1 => ['per' => null, 'loss' => $loss] + $same, 2 => $same + ['per' => 8], 3 => $same + ['per' => 12]])[1];
};
check('fondamentaux : sans PER, une société en perte est au plus bas, une société bénéficiaire n\'est pas pénalisée', [true, true], [$noPer(true) < $noPer(false), $noPer(false) === $noPer(null)]);
check('fondamentaux : montants dans deux unités différentes', null, FundamentalRanking::growth(1103999.0, 1.0));
check('fondamentaux : une perte après un bénéfice compte', -300.0, FundamentalRanking::growth(-20.0, 10.0));
$kept = function (string $label, array $values, string $source = 'rapport') {
    $cells = [];
    foreach ($values as $end => $value) { $cells[] = ['period_end_date' => $end, 'value' => (float) $value, 'source' => $source, 'source_report_id' => 1]; }
    return ['id' => 1, 'label' => $label, 'section' => 'resultat', 'value_kind' => 'montant', 'sort_order' => 1, 'values' => $cells];
};
$read = FundamentalRanking::accounts([
    $kept('Résultat net', ['2024-12-31' => 100, '2025-12-31' => 120, '2025-09-30' => 80, '2026-09-30' => 95], 'manuel'), $kept('CA', ['2024-12-31' => 800, '2025-12-31' => 1000]),
    $kept('Total capitaux propres', ['2025-12-31' => 600]), $kept('Dette totale', ['2025-12-31' => 300]), $kept('Résultat net (SYSCOHADA)', ['2025-12-31' => 7]),
]);
check('fondamentaux : dernier exercice, dernière période publiée depuis, comptes principaux d\'abord', ['', '2025-12-31', '2026-09-30'], [$read['norm'], $read['annual'], $read['interim']]);
check('fondamentaux : la valeur des Fondamentaux et son année précédente, sous leurs autres noms', ['roe' => 20.0, 'income_growth' => 20.0, 'loss' => false, 'after_loss' => null, 'revenue_growth' => 25.0, 'net_margin' => 12.0, 'debt' => 0.5, 'net_debt' => null, 'autonomy' => null, 'liquidity' => null], FundamentalRanking::fromAccounts($read['figures'], false));
check('fondamentaux : la norme dont l\'exercice est le plus récent, sans mélange', ['SYSCOHADA', 7.0, null], (function ($r) { return [$r['norm'], $r['figures']['net_income'], $r['figures']['revenue']]; })(FundamentalRanking::accounts([$kept('Résultat net', ['2024-12-31' => 5]), $kept("Chiffre d'affaires", ['2025-12-31' => 9]), $kept('Résultat net (SYSCOHADA)', ['2025-12-31' => 7])])));
check('fondamentaux : une banque est lue sur son produit net bancaire', 40.0, FundamentalRanking::accounts([$kept('Produit net bancaire', ['2025-12-31' => 40]), $kept('Résultat net', ['2025-12-31' => 9])])['figures']['revenue']);
check('fondamentaux : aucun compte annuel', null, FundamentalRanking::accounts([$kept('Résultat net', ['2026-09-30' => 9])]));
check('fondamentaux : comptes de 2024 trop anciens fin 2026', [true, false], [FundamentalRanking::isOutdated('2024-12-31', '2026-12-30'), FundamentalRanking::isOutdated('2025-12-31', '2026-12-30')]);
$balance = ['total_equity' => 200, 'total_assets' => 1000, 'cash_position' => 50, 'loans' => 80, 'leases' => 10, 'overdrafts' => 60, 'total_debt' => 999, 'circulating' => 400, 'circulating_liabilities' => 240];
check('fondamentaux : dette nette avec loyers et découverts, autonomie, liquidité', ['net_debt' => 50.0, 'autonomy' => 20.0, 'liquidity' => 1.5], FundamentalRanking::solidity($balance, false));
check('fondamentaux : sans détail des emprunts, la dette totale sert ; un ratio saisi l\'emporte', ['net_debt' => 25.0, 'autonomy' => 33.0, 'liquidity' => null], FundamentalRanking::solidity(['total_debt' => 100, 'cash_position' => 50, 'total_equity' => 200, 'total_assets' => 1000, 'published_autonomy' => 33], false));
check('fondamentaux : la solidité d\'une banque n\'est pas notée', ['net_debt' => null, 'autonomy' => null, 'liquidity' => null], FundamentalRanking::solidity($balance, true));
check('fondamentaux : une banque sans évolution connue reste notée', true, FundamentalRanking::scores([1 => ['roe' => 20, 'per' => 8, 'dividend_yield' => 5], 2 => ['roe' => 10, 'per' => 9, 'dividend_yield' => 4]])[1] !== null);
check('fondamentaux : poids = 100', 100, array_sum(FundamentalRanking::WEIGHTS));
check('fondamentaux : PER bas et dette basse préférés, couverture minimale', [1 => 100.0, 2 => 0.0, 3 => null], FundamentalRanking::scores([
    1 => ['roe' => 20, 'income_growth' => 5, 'per' => 8, 'net_debt' => -20, 'autonomy' => 60],
    2 => ['roe' => 10, 'income_growth' => 1, 'per' => 15, 'net_debt' => 200, 'autonomy' => 10],
    3 => ['per' => 12, 'dividend_yield' => 5],
]));

$perf = function ($s, $w, $m, $q) { return ['session' => $s, 'week' => $w, 'month' => $m, 'quarter' => $q]; };
$ranking = SectorLeaderService::rank([
    1 => ['sector_id' => 1, 'perf' => $perf(7.0, 1.0, 1.0, 1.0)],
    2 => ['sector_id' => 1, 'perf' => $perf(0.0, 5.0, 9.0, 20.0)],
    3 => ['sector_id' => 2, 'perf' => $perf(-1.0, -1.0, -1.0, -1.0)],
    4 => ['sector_id' => 2, 'perf' => $perf(9.0, 9.0, null, null)],
    5 => ['sector_id' => 2, 'perf' => $perf(1.0, 2.0, 2.0, null)],
]);
check('leader du secteur : la régularité bat le coup d\'éclat du jour', [1, 2], [$ranking[2]['sector_rank'], $ranking[1]['sector_rank']]);
check('leader de la cote', 1, $ranking[2]['market_rank']);
check('société trop récente : ni note ni rang', [null, null, null], [$ranking[4]['score'], $ranking[4]['sector_rank'], $ranking[4]['market_rank']]);
check('trois mois manquants : notée sur le reste', [true, 1], [$ranking[5]['score'] !== null, $ranking[5]['sector_rank']]);

// --- Profils d'investisseur ---------------------------------------------
foreach (InvestorProfileRules::profiles() as $key => $definition) {
    check("profil $key : poids = 100, critères connus", [100, []], [array_sum($definition['weights']), array_diff(array_keys($definition['weights']), array_keys(InvestorProfileRules::PARTS))]);
}
$paid = function (array $years) { $d = []; foreach ($years as $y => $a) { $d[] = ['date' => "$y-07-01", 'amount' => (float) $a]; } return $d; };
check('dividende versé trois ans et en hausse', ['paid_years' => 3, 'hold' => 100.0], array_map(function ($v) { return is_float($v) ? (float) $v : $v; }, InvestorProfileRules::dividendRecord($paid([2024 => 90, 2025 => 100, 2026 => 110]), '2026-12-30')));
check('dividende divisé par deux', 50.0, InvestorProfileRules::dividendRecord($paid([2024 => 100, 2025 => 100, 2026 => 50]), '2026-12-30')['hold']);
check('dividende de l’année pas encore dû en mars, manquant en décembre', [3, 2], [InvestorProfileRules::dividendRecord($paid([2023 => 1, 2024 => 1, 2025 => 1]), '2026-03-01')['paid_years'], InvestorProfileRules::dividendRecord($paid([2023 => 1, 2024 => 1, 2025 => 1]), '2026-12-30')['paid_years']]);
check('jamais de dividende', ['paid_years' => 0, 'hold' => null], InvestorProfileRules::dividendRecord([], '2026-12-30'));
check('part du bénéfice versée', [80.0, null], [(float) InvestorProfileRules::payout(8.0, 10.0), InvestorProfileRules::payout(8.0, null)]);
check('prix attractif : deux éléments au moins, rendement exceptionnel ignoré', [80.0, null, 45.0], [InvestorProfileService::priceScore(10, 6.0, 80, 70.0), InvestorProfileService::priceScore(null, 6.0, 80, 70.0), InvestorProfileService::priceScore(80, 40.0, 100, 70.0)]);
$sound = [
    'symbol' => 'AAA', 'sector' => 'A', 'score' => 60.0, 'liquidity' => 'Moyenne', 'fundamentals' => 60.0, 'roe' => 15.0, 'income_growth' => 5.0, 'revenue_growth' => 5.0, 'debt' => null, 'per' => 10.0,
    'dividend_yield' => 6.0, 'payout' => 60.0, 'paid_years' => 3, 'dividend_hold' => 100.0, 'stability' => 80.0, 'median_turnover' => 1e7, 'price' => 60.0, 'signal' => 0, 'rsi' => 50.0, 'at_limit' => false,
];
$refused = function (string $profile, array $change) use ($sound) { return InvestorProfileRules::exclusion($profile, $change + $sound, 5.0) !== null; };
foreach (array_keys(InvestorProfileRules::profiles()) as $key) {
    check("profil $key : accepte une société saine, refuse un titre illiquide", [false, true], [$refused($key, []), $refused($key, ['liquidity' => 'Illiquide'])]);
}
check('refus propres à chaque profil', array_fill(0, 9, true), [
    $refused('rendement', ['payout' => 130.0]), $refused('rente', ['paid_years' => 2]), $refused('rente', ['payout' => 130.0]), $refused('rendement', ['dividend_yield' => 4.0]), $refused('croissance', ['income_growth' => -3.0]),
    $refused('valeur', ['fundamentals' => 30.0]), $refused('trading', ['at_limit' => true]), $refused('trading', ['signal' => -1]), $refused('prudent', ['stability' => 30.0]),
]);
check('trop de données manquantes : pas de note', [null, 60.0], [InvestorProfileRules::score(['price' => 60, 'fundamentals' => 40], ['price' => 90.0, 'fundamentals' => null]), InvestorProfileRules::score(['price' => 70, 'debt' => 30], ['price' => 60.0, 'debt' => null])]);
$crowd = [];
$crowdParts = [];
foreach ([90, 85, 80, 75, 70, 69, 40] as $i => $value) {
    $crowd[$i + 1] = ['sector' => $i < 3 ? 'Banques' : "S$i"] + $sound;
    $crowdParts[$i + 1] = ['price' => (float) $value, 'fundamentals' => (float) $value];
}
$picks = function (array $incumbents = []) use ($crowd, $crowdParts) { return array_keys(array_filter(InvestorProfileRules::rank('valeur', $crowd, $crowdParts, $incumbents), function ($r) { return $r['selected']; })); };
check('proposition : deux par secteur au plus, note minimale', [1, 2, 4, 5, 6], $picks());
$crowd[8] = ['sector' => 'S8'] + $sound;
$crowdParts[8] = ['price' => 70.5, 'fundamentals' => 70.5];
$picks = function (array $incumbents = []) use ($crowd, $crowdParts) { return array_keys(array_filter(InvestorProfileRules::rank('valeur', $crowd, $crowdParts, $incumbents), function ($r) { return $r['selected']; })); };
check('une société déjà proposée ne sort pas pour un écart minime', [[1, 2, 4, 5, 8], [1, 2, 4, 6, 8]], [$picks(), $picks([6])]);

// --- Alertes de prix ----------------------------------------------------
$priceSeries = function (array $closes, array $volumes = []) {
    $dates = $variations = [];
    foreach (array_values($closes) as $i => $close) {
        $dates[] = date('Y-m-d', strtotime("2025-01-01 +$i days"));
        $variations[] = $i ? round(($close / $closes[$i - 1] - 1) * 100, 2) : null;
    }
    return ['dates' => $dates, 'closes' => array_map('floatval', $closes), 'volumes' => $volumes ?: array_fill(0, count($closes), 100), 'variations' => $variations];
};
$firesOn = function (string $rule, array $series) {
    $threshold = PriceAlertRules::RULES[$rule]['threshold'];
    return array_values(array_filter(array_keys($series['closes']), function ($i) use ($rule, $threshold, $series) {
        return PriceAlertRules::evaluate($series, [$rule => $threshold], $i) !== [];
    }));
};
check('alertes : baisses successives dès la 3e, puis à chaque séance', [3, 4], $firesOn('decline_streak', $priceSeries([1000, 990, 980, 970, 960, 965])));
check('alertes : un cours stable avec échanges interrompt la série', [], $firesOn('decline_streak', $priceSeries([1000, 990, 980, 980, 970])));
check('alertes : une séance sans échange n\'interrompt pas la série, et n\'alerte pas', [4], $firesOn('decline_streak', $priceSeries([1000, 990, 980, 980, 970, 970], [9, 9, 9, 0, 9, 0])));
check('alertes : message des baisses successives', ['decline_streak' => '3 séances de baisse d’affilée : −10,00 % depuis le 01/01 (1 000 → 900 FCFA)'], PriceAlertRules::evaluate($priceSeries([1000, 990, 950, 900]), ['decline_streak' => 3.0], 3));
check('alertes : dividende signalé dans la baisse', true, strpos(PriceAlertRules::evaluate(['dividends' => [['date' => '2025-01-02', 'amount' => 50.0]]] + $priceSeries([1000, 940]), ['session_drop' => 5.0], 1)['session_drop'], 'dividende de 50 FCFA') !== false);
check('alertes : hausses successives', [3], $firesOn('rise_streak', $priceSeries([1000, 1010, 1020, 1030])));
check('alertes : baisse du jour au seuil exact, pas en dessous', [[1], []], [$firesOn('session_drop', $priceSeries([1000, 950])), $firesOn('session_drop', $priceSeries([1000, 951]))]);
check('alertes : baisse sur 5 séances signalée une fois, pas chaque jour', [5], $firesOn('week_drop', $priceSeries([1000, 1000, 1000, 1000, 1000, 890, 889, 888])));
$flat = array_fill(0, 130, 1000);
check('alertes : plus bas sur un an une fois, avec assez de recul', [[130], []], [$firesOn('year_low', $priceSeries(array_merge($flat, [990, 980]))), $firesOn('year_low', $priceSeries([1000, 990, 980]))]);
check('alertes : 20 % sous le plus haut, au franchissement seulement', [131], $firesOn('drawdown', $priceSeries(array_merge($flat, [850, 800, 790]))));
check('alertes : moyenne 50 séances franchie', [[130], []], [$firesOn('average_break_down', $priceSeries(array_merge($flat, [900, 899]))), $firesOn('average_break_up', $priceSeries($flat))]);
check('alertes : survendu après une chute, suracheté après une envolée', [true, true], [$firesOn('oversold', $priceSeries(array_merge(array_slice($flat, 0, 20), [900]))) !== [], $firesOn('overbought', $priceSeries(array_merge(array_slice($flat, 0, 20), [1100]))) !== []]);
check('alertes : volume anormal, mais pas sur des montants dérisoires', [[20], []], [$firesOn('volume_spike', $priceSeries(array_fill(0, 21, 5000), array_merge(array_fill(0, 20, 100), [500]))), $firesOn('volume_spike', $priceSeries(array_fill(0, 21, 5000), array_merge(array_fill(0, 20, 10), [100])))]);
check('alertes : seuils saisis à la main', [true, false, true, false], [
    PriceAlertService::targetReached(['alert_type' => 'above', 'current_price' => 100, 'target_price' => 100]),
    PriceAlertService::targetReached(['alert_type' => 'below', 'current_price' => 101, 'target_price' => 100]),
    PriceAlertService::targetReached(['alert_type' => 'change_percent', 'current_price' => 1, 'current_variation' => -4, 'target_percent' => 3]),
    PriceAlertService::targetReached(['alert_type' => 'change_percent', 'current_price' => 1, 'current_variation' => null, 'target_percent' => 3]),
]);
$text = explode("\n", PriceAlertService::notificationText(
    [['symbol' => 'SNTS', 'alert_type' => 'below', 'target_price' => 25000]],
    array_merge([['symbol' => 'AAA', 'rule_key' => 'volume_spike', 'message' => 'v']], array_fill(0, 20, ['symbol' => 'ZZZ', 'rule_key' => 'decline_streak', 'message' => 'b']))
));
check('alertes : notification triée et bornée', ['SNTS : cours en dessous de 25 000 FCFA', 'ZZZ : b', '… et 7 de plus dans l’écran Alertes de prix', 16], [$text[0], $text[1], $text[15], count($text)]);

// --- Import automatique du bulletin -------------------------------------
$expected = function ($now) { return BulletinHistoryImporter::expectedDate(new DateTime($now, new DateTimeZone('Africa/Abidjan'))); };
check('bulletin attendu : la veille avant 19 h, le jour même ensuite', ['2026-12-29', '2026-12-30'], [$expected('2026-12-30 18:59'), $expected('2026-12-30 19:00')]);
check('bulletin attendu : le vendredi pendant le week-end et le lundi matin', ['2026-12-18', '2026-12-18', '2026-12-18'], [$expected('2026-12-19 20:00'), $expected('2026-12-20 20:00'), $expected('2026-12-21 10:00')]);
check('jours de semaine', ['2026-12-18', '2026-12-21'], BulletinHistoryImporter::weekdays('2026-12-18', '2026-12-21'));

$pdf = function (string $content, string $trailer = ''): string {
    $stream = gzcompress($content);
    return "%PDF-1.4\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n"
        . "3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>\nendobj\n"
        . "4 0 obj\n<</Type/Font/Subtype/Type1/BaseFont/Courier/Encoding/WinAnsiEncoding/FirstChar 32/LastChar 126/Widths[" . implode(' ', array_fill(0, 95, 600)) . "]>>\nendobj\n"
        . "5 0 obj\n<</Filter/FlateDecode/Length " . strlen($stream) . ">>\nstream\n$stream\nendstream\nendobj\ntrailer\n<</Root 1 0 R$trailer>>\n%%EOF";
};
$lines = array_values(array_filter(array_map('trim', explode("\n", str_replace("\f", '', PdfLayoutText::fromString($pdf('BT /F1 10 Tf 50 700 Td (SNTS) Tj 150 0 Td (28 500) Tj 0 -20 Td (8,64) Tj ET')))))));
check('lecture PDF : colonnes écartées, nombre gardé entier, lignes séparées', [1, '8,64'], [preg_match('/^SNTS {2,}28 500$/', $lines[0]), $lines[1] ?? null]);
$refused = function (string $data): bool { try { PdfLayoutText::fromString($data); return false; } catch (RuntimeException $e) { return true; } };
check('lecture PDF : page web, PDF protégé et page sans texte refusés', [true, true, true], [$refused('<html>404</html>'), $refused($pdf('BT ET', '/Encrypt 9 0 R')), $refused($pdf('0 0 10 10 re f'))]);

// --- Comparaison N / N-1 alimentée par les Fondamentaux ------------------
require_once __DIR__ . '/../class/FundamentalAccountLines.php';
$accountReport = function (int $id, string $period, array $figures, string $type = 'etats_financiers') {
    return ['report_id' => $id, 'report_type' => $type, 'figures' => $figures + ['currency' => 'FCFA', 'period_end_date' => $period]];
};
$seriesOf = function (array $lines, string $label): ?array {
    foreach ($lines as $line) {
        if ($line['label'] === $label) {
            return array_column($line['values'], 'value', 'period_end_date');
        }
    }
    return null;
};
$accountLines = FundamentalAccountLines::lines([
    $accountReport(1, '2024-12-31', ['revenue' => 90e9, 'net_income' => 9e9]),
    $accountReport(2, '2025-12-31', ['revenue' => 100000, 'revenue_prior_year' => 91000, 'net_income' => 12000, 'net_income_prior_year' => 9000, 'total_equity' => 60000, 'roe_percent' => 0.2]),
], 200e9);
check('comparaison : montants en millions ramenés en francs, année publiée préférée au N-1', ['2024-12-31' => 90e9, '2025-12-31' => 100e9], $seriesOf($accountLines, "Chiffre d'affaires"));
check('comparaison : ratio recalculé, pas la fraction enregistrée', ['2025-12-31' => 20.0], $seriesOf($accountLines, 'ROE (%)'));
$accountLines = FundamentalAccountLines::lines([$accountReport(3, '2025-06-30', ['revenue' => 50e9, 'revenue_prior_year' => 40e9, 'capex' => -2e9], 'semestriel')], 200e9, true);
check('comparaison : N-1 repris du rapport N, produit net bancaire pour une banque', ['2024-06-30' => 40e9, '2025-06-30' => 50e9], $seriesOf($accountLines, 'Produit net bancaire'));
check('comparaison : investissements sans signe', ['2025-06-30' => 2e9], $seriesOf($accountLines, 'Investissements'));
check('comparaison : sans date de clôture ou hors FCFA, rapport écarté', [], FundamentalAccountLines::lines([
    $accountReport(4, '', ['revenue' => 50e9]), $accountReport(5, '2025-12-31', ['revenue' => 50e9, 'currency' => 'USD']),
], 200e9));
$accountLines = FundamentalAccountLines::lines([
    $accountReport(6, '2025-12-31', ['revenue' => 130e9]), $accountReport(7, '2025-12-31', ['revenue' => 90e9, 'net_income' => 1e9]), $accountReport(8, '2025-12-31', ['revenue' => 300e9], 'semestriel'),
], 200e9);
check('comparaison : comptes consolidés de l’année retenus', ['2025-12-31' => 130e9], $seriesOf($accountLines, "Chiffre d'affaires"));
$savedLine = ['id' => 7, 'label' => 'Produit Net Bancaire', 'section' => 'resultat', 'value_kind' => 'montant', 'sort_order' => 1,
    'values' => [['period_end_date' => '2025-06-30', 'value' => 51e9, 'source' => 'manuel', 'source_report_id' => null]]];
$merged = FundamentalAccountLines::merge([$savedLine], FundamentalAccountLines::lines([
    $accountReport(9, '2025-06-30', ['revenue' => 50e9, 'revenue_prior_year' => 40e9, 'net_income' => 5e9], 'semestriel'),
], 200e9, true));
check('comparaison : la valeur saisie est gardée, seule la case vide est remplie', ['2024-06-30' => 40e9, '2025-06-30' => 51e9], $seriesOf($merged, 'Produit Net Bancaire'));
check('comparaison : lignes ajoutées avec un id négatif, sans doublon', [7, -1, -2], array_column($merged, 'id'));
check('comparaison : la valeur remplacée reste connue', 50e9, $merged[0]['values'][1]['replaces'] ?? null);
check('comparaison : rapport de la valeur remplacée conservé', 9, $merged[0]['values'][1]['reference_report_id'] ?? null);
check('comparaison : le ratio suit le montant modifié', ['2025-06-30' => 9.8], $seriesOf($merged, 'Marge nette (%)'));
$ifrs = FundamentalAccountLines::lines([$accountReport(10, '2023-12-31', ['revenue' => 77e9, 'net_income' => 2e9])], 40e9);
$syscohada = FundamentalAccountLines::lines([$accountReport(11, '2025-12-31', ['revenue' => 81e9, 'cash_position' => 2e9])], 40e9, false, 'SYSCOHADA');
$merged = FundamentalAccountLines::merge([['id' => 8, 'label' => 'Total trésorerie-actif (SYSCOHADA)', 'section' => 'bilan', 'value_kind' => 'montant', 'sort_order' => 1,
    'values' => [['period_end_date' => '2024-12-31', 'value' => 3e9, 'source' => 'rapport', 'source_report_id' => 11]]]], array_merge($ifrs, $syscohada));
check('comparaison : deux normes, deux lignes', [['2023-12-31' => 77e9], ['2025-12-31' => 81e9]], [$seriesOf($merged, "Chiffre d'affaires"), $seriesOf($merged, "Chiffre d'affaires (SYSCOHADA)")]);
check('comparaison : autre nom de la même ligne reconnu dans sa norme', ['2024-12-31' => 3e9, '2025-12-31' => 2e9], $seriesOf($merged, 'Total trésorerie-actif (SYSCOHADA)'));

// --- Prévisions de cours -------------------------------------------------
$days = [];
$rising = [];
for ($i = 0; $i < 400; $i++) {
    $days[] = date('Y-m-d', strtotime('2025-01-01') + $i * 86400);
    // Hausse régulière avec un léger va-et-vient : jamais deux variations égales.
    $rising[] = 1000 * pow(1.003, $i) * (1 + 0.004 * (($i % 3) - 1));
}
$weekly = PriceForecast::outcomes($days, $rising, 7);
check('prévision : échéance à 7 jours', 7, $weekly[0]['end']);
check('prévision : variation jusqu\'à l\'échéance', $rising[7] / $rising[0] - 1, $weekly[0]['ret']);
check('prévision : pas de résultat tant que l\'échéance n\'est pas passée', false, isset($weekly[395]));
// Historique à trous (bulletins anciens) : la dernière séance avant l'échéance sert, si elle n'en est pas trop loin.
$gapped = PriceForecast::outcomes(['2024-01-01', '2024-01-05', '2024-01-12', '2024-02-20'], [100, 110, 120, 130], 7);
check('prévision : séance la plus proche avant l\'échéance', 1, $gapped[0]['end']);
check('prévision : rien si la séance suivante est trop loin', false, isset($gapped[2]));
check('prévision : centile interpolé', 2.5, PriceForecast::quantile([1.0, 2.0, 3.0, 4.0], 0.5));
$call = PriceForecast::direction([30, 20, 5], [100, 50, 40]);
check('prévision : hausse annoncée à partir de 55 % des cas', ['hausse', 0.625, true], [$call['direction'], $call['up'], $call['similar']]);
$rare = PriceForecast::direction([5, 5, 0], [100, 50, 40]);
check('prévision : trop peu de cas semblables, tout le passé sert', [false, 100, 'neutre'], [$rare['similar'], $rare['cases'], $rare['direction']]);
check('prévision : pas de repères sans 50 séances', null, PriceForecast::features($rising, 30));
check('prévision : repères d\'une hausse', 'dessus|monte|', substr(PriceForecast::features($rising, 100)['key'], 0, 13));
$played = PriceForecast::evaluate($days, $rising, 7);
check('prévision : hausse régulière annoncée', 'hausse', $played['current']['direction']);
check('prévision : rejouée sur le passé, toujours juste', 100.0, $played['backtest']['hit_rate']);
// Deviner aussi bien que « toujours le sens habituel » n'est pas un mérite : jamais « utile ».
check('prévision : pas mieux que le repère, donc pas « utile »', 'moyenne', $played['backtest']['verdict']);
check('prévision : fourchette ordonnée', true, $played['current']['low'] < $played['current']['mid'] && $played['current']['mid'] < $played['current']['high']);
check('prévision : chaque prévision passée porte son résultat', true, count($played['past']) === $played['backtest']['evaluations'] && $played['past'][0]['date'] < $played['past'][1]['date']);
check('prévision : trop court, rien', null, PriceForecast::evaluate(array_slice($days, 0, 60), array_slice($rising, 0, 60), 7)['current']);

// --- Saisonnalité des cours ------------------------------------------------
check('saison : fin de mois connue seulement près de la fin', ['2024-01' => 110.0], PriceSeasonality::monthEnds(['2024-01-10', '2024-01-29', '2024-02-12'], [100, 110, 120]));
$monthly = PriceSeasonality::monthlyReturns(['2024-01' => 100.0, '2024-02' => 110.0, '2024-04' => 90.0]);
check('saison : variation d\'un mois face au précédent, rien sans le mois d\'avant', [['2024-02'], 10.0], [array_keys($monthly), round($monthly['2024-02'], 6)]);
check('saison : décembre suivi de janvier', ['2025-01' => -50.0], PriceSeasonality::monthlyReturns(['2024-12' => 100.0, '2025-01' => 50.0]));
check('saison : médiane paire', 2.5, PriceSeasonality::median([4, 1, 2, 3]));
check('saison : mois fort, faible, mixte, trop court', ['fort', 'faible', 'mixte', 'insuffisant'], [PriceSeasonality::label([2, 3, -1]), PriceSeasonality::label([-2, -3, 1]), PriceSeasonality::label([2, -3, 1, -1]), PriceSeasonality::label([5, 6])]);
// Trois années : février monte toujours, septembre baisse toujours, le reste à plat.
$seasonReturns = [];
foreach ([2023, 2024, 2025] as $y) {
    for ($m = 1; $m <= 12; $m++) {
        $seasonReturns[sprintf('%04d-%02d', $y, $m)] = $m === 2 ? 5.0 : ($m === 9 ? -4.0 : 0.5);
    }
}
$seasonMonths = PriceSeasonality::months($seasonReturns);
check('saison : février fort, septembre faible', ['fort', 'faible', 'fort'], [$seasonMonths[2]['label'], $seasonMonths[9]['label'], $seasonMonths[5]['label']]);
check('saison : années comptées avant l\'année testée', 2, PriceSeasonality::months($seasonReturns, 2025)[2]['years']);
$seasonProfile = PriceSeasonality::profile($seasonMonths);
// Tendance de fond retirée : creux fin janvier, juste avant la hausse de février ; sommet atteint dès fin février
// (de mars à août le cours suit sa tendance, sans plus), et rendu en septembre.
check('saison : année type, creux et sommet', [1, 2, 4.5], [$seasonProfile['buy'], $seasonProfile['sell'], $seasonProfile['gain']]);
check('saison : année type, le chemin revient à zéro', 0.0, $seasonProfile['path'][12]);
check('saison : mois tenus, même année', [2, 3, 4, 5, 6, 7, 8], PriceSeasonality::heldMonths(1, 8));
check('saison : mois tenus, à cheval sur deux années', [11, 12, 1, 2], PriceSeasonality::heldMonths(10, 2));
check('saison : trop peu de mois, pas d\'année type', null, PriceSeasonality::profile(PriceSeasonality::months(['2024-02' => 1.0, '2025-02' => 2.0])));
// La même saison en 2026 : elle s'est répétée.
$repeated = $seasonReturns;
for ($m = 1; $m <= 12; $m++) {
    $repeated[sprintf('2026-%02d', $m)] = $m === 2 ? 4.0 : ($m === 9 ? -3.0 : 0.2);
}
$seasonTest = PriceSeasonality::test($repeated);
check('saison : mois forts testés sur l\'année suivante', ['tests' => 11, 'up' => 11], $seasonTest['fort']);
check('saison : mois faibles testés sur l\'année suivante', ['tests' => 1, 'down' => 1], $seasonTest['faible']);
// 2025 (jugée sur 2023 et 2024) et 2026 (sur 2023 à 2025).
check('saison : fenêtre répétée', ['years' => 2, 'repeated' => 2], array_slice(PriceSeasonality::windowTest($repeated), 0, 2));
$extremes = PriceSeasonality::yearExtremes(
    array_map(function ($m) {
        return sprintf('2025-%02d-15', $m);
    }, range(1, 12)),
    [100, 90, 95, 120, 130, 125, 110, 105, 100, 98, 97, 99]
);
check('saison : plus bas et plus haut d\'une année', ['2025-02-15', '2025-05-15', true], [$extremes[2025]['low_date'], $extremes[2025]['high_date'], $extremes[2025]['low_first']]);
check('saison : année trop peu couverte ignorée', [], PriceSeasonality::yearExtremes(['2025-01-15', '2025-02-15'], [1, 2]));
check('conseil : mois fort, acheter ; faible, vendre ; sinon attendre', ['acheter', 'vendre', 'attendre', 'attendre'], array_map(['PriceSeasonality', 'advice'], ['fort', 'faible', 'mixte', 'insuffisant']));
check('conseil : fin de mois connue, le mois suivant', ['year' => 2027, 'month' => 1], PriceSeasonality::targetMonth('2026-12-30'));
check('conseil : milieu de mois, le mois en cours', ['year' => 2026, 'month' => 12], PriceSeasonality::targetMonth('2026-12-15'));
$adviceTest = PriceSeasonality::adviceTest(['2022-01' => 5, '2023-01' => 3, '2024-01' => 2, '2025-01' => -1, '2022-02' => -2, '2023-02' => -1, '2024-02' => -3, '2025-02' => -4]);
check('conseil rejoué : seules les années d\'avant comptent', [['tests' => 1, 'right' => 0], ['tests' => 1, 'right' => 1], ['tests' => 8, 'right' => 3]], [array_slice($adviceTest['acheter'], 0, 2), array_slice($adviceTest['vendre'], 0, 2), array_slice($adviceTest['tous'], 0, 2)]);

// --- Valeur théorique ----------------------------------------------------
$millions = ValuationModelService::normalizeUnits(['source_report_id' => 5, 'revenue' => 98980.0, 'free_cash_flow' => 16030.0, 'total_equity' => 6.8e10, 'revenue_history' => [['report_id' => 4, 'value' => 9e10], ['report_id' => 5, 'value' => 9.898e10]]]);
check('valeur : rapport en millions ramené en FCFA', [9.898e10, 1.603e10], [$millions['revenue'], $millions['free_cash_flow']]);
check('valeur : une seule méthode, confiance limitée', 'limitée', ValuationModelService::summarize(['net_income' => 1e9, 'shares_outstanding' => 1e6, 'dividend_per_share' => 600.0], 1.0, ['applicable' => false], ['applicable' => true, 'value_per_share' => 900.0, 'upside_percent' => -10.0], '2026-12-31')['confidence']);
check('valeur : très petite société jamais multipliée par mille', 5.5e8, ValuationModelService::normalizeUnits(['source_report_id' => 5, 'revenue' => 5.5e8, 'market_cap' => 5e9, 'revenue_history' => [['report_id' => 5, 'value' => 5.5e11]]])['revenue']);
check('valeur : montant déjà en FCFA laissé tel quel', 6.8e10, $millions['total_equity']);
check('valeur : semestre reconnu à son titre', [true, false, true], [ValuationModelService::coversPartOfYear('etats_financiers', 'BIIC BN : Etats financiers IFRS - 1er semestre 2026'), ValuationModelService::coversPartOfYear('etats_financiers', 'Etats financiers - Exercice 2025'), ValuationModelService::coversPartOfYear('trimestriel', null)]);
check('valeur : dividende trop ancien ignoré', null, ValuationModelService::annualDividend([['date' => '2025-06-03', 'amount' => 209.3]], '2026-12-31'));
check('valeur : un dividende par an', ['amount' => 174.0, 'date' => '2026-05-26', 'previous' => 165.5], ValuationModelService::annualDividend([['date' => '2025-05-22', 'amount' => 165.5], ['date' => '2026-05-26', 'amount' => 174.0]], '2026-12-31'));
check('valeur : acompte et solde additionnés', 150.0, ValuationModelService::annualDividend([['date' => '2026-03-01', 'amount' => 50.0], ['date' => '2026-07-01', 'amount' => 100.0]], '2026-12-31')['amount']);
$method = function (?float $upside) { return ['applicable' => $upside !== null, 'value_per_share' => $upside === null ? null : 1000 * (1 + $upside / 100), 'upside_percent' => $upside]; };
$facts = ['net_income' => 1e9, 'free_cash_flow' => 9e8, 'net_debt' => 0.0, 'shares_outstanding' => 1e6, 'dividend_per_share' => 600.0, 'dividend_previous' => 550.0, 'source_report_type' => 'annuel', 'source_publish_date' => '2026-05-01'];
$view = ValuationModelService::summarize($facts, 1.0, $method(20.0), $method(30.0), '2026-12-31');
check('valeur : deux méthodes d\'accord', ['sous-coté', 'correcte'], [$view['verdict'], $view['confidence']]);
check('valeur : fourchette', [1200.0, 1300.0], [$view['value_low'], $view['value_high']]);
$view = ValuationModelService::summarize($facts, 1.0, $method(60.0), $method(-40.0), '2026-12-31');
check('valeur : contradiction signalée', ['contradictoire', 'faible', 1], [$view['verdict'], $view['confidence'], count($view['warnings'])]);
$view = ValuationModelService::summarize(['free_cash_flow' => 5e10] + $facts, 0.1, $method(500.0), $method(null), '2028-12-31');
check('valeur : écart énorme, trésorerie exceptionnelle, risque mal mesuré, vieux comptes', 4, count($view['warnings']));
check('valeur : aucun calcul possible', [null, null], array_values(array_intersect_key(ValuationModelService::summarize($facts, 1.0, $method(null), $method(null), '2026-12-31'), ['verdict' => 1, 'confidence' => 1])));
check('valeur : dividende supérieur au bénéfice', 1, count(ValuationModelService::summarize(['dividend_per_share' => 1500.0, 'dividend_previous' => 1400.0] + $facts, 1.0, $method(null), $method(10.0), '2026-12-31')['warnings']));

echo $failures ? "$failures échec(s) sur $count\n" : "$count tests réussis\n";
exit($failures ? 1 : 0);
