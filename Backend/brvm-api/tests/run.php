<?php
/** Tests des calculs, sans base de données ni réseau : php tests/run.php */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
foreach (['BulletinQuotesParser', 'StockSplitService', 'ReturnsCalculator', 'MarketAnalytics', 'BacktestEngine', 'PortfolioPerformance', 'CompositeScoreCalculator', 'TechnicalIndicatorsCalculator', 'DataReliabilityRules', 'MarketFactorAnalytics', 'MarketFactorsScraper', 'MarketNewsScraper', 'CompanyTagRules', 'AiClientInterface', 'ReportFieldBackfillService'] as $class) {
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


echo $failures ? "$failures échec(s) sur $count\n" : "$count tests réussis\n";
exit($failures ? 1 : 0);
