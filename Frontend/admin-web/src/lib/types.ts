/** Dernières dates de bourse connues, marché entier (api_quotes.php, action recent_trading_dates). */
export interface RecentTradingDates {
  dates: string[]
  start_date: string | null
  end_date: string | null
}

export interface IntradayPoint {
  quote_datetime: string
  price: string | number
  volume: string | number
  variation_percent: string | number | null
}

/** Un indice de marché BRVM (api_market.php, action 'list' — market_indices). */
export interface MarketIndex {
  id: number
  code: string
  name: string
  active?: number
}

/** Un point d'historique d'un indice (api_market.php, action 'history' — index_values). */
export interface IndexHistoryPoint {
  date: string
  open: string | number | null
  close: string | number | null
  high: string | number | null
  low: string | number | null
  variation_percent: string | number | null
}

export interface CompanyQuoteRow {
  symbol: string
  name: string
  close_price: string | number
  variation_percent: string | number
  volume: string | number
  turnover: string | number
}

/** Classement par volume total sur une période (api_quotes.php, action volume_ranking). */
export interface VolumeRankingRow {
  company_id: number
  symbol: string
  name: string
  sector: string | null
  /** Actions en circulation (émises) — PAS un stock "à vendre", aucun carnet d'ordres public à la BRVM. Null si non renseigné. */
  shares_outstanding: number | null
  /** "Vendu" — volume total échangé sur la période. */
  total_volume: number
  total_turnover: number
  trading_days: number
  /** total_volume / shares_outstanding × 100. Null si shares_outstanding inconnu. */
  turnover_percent: number | null
  /** "Restant" — estimation basse (shares_outstanding - total_volume, plafonnée à 0). Null si shares_outstanding inconnu. */
  shares_remaining_estimate: number | null
  /** true si le volume échangé dépasse les actions en circulation (capital retradé au moins 1x en moyenne sur la période). */
  fully_rotated: boolean
}

/** Classement par performance de cours sur une période (api_quotes.php, action performance_ranking). */
export interface PerformanceRankingRow {
  company_id: number
  symbol: string
  name: string
  sector: string | null
  first_close_price: number | null
  last_close_price: number | null
  /** (last_close_price - first_close_price) / first_close_price × 100. Null si aucune cotation sur la période. */
  variation_percent: number | null
  /** Même période, dividendes nets réinvestis compris. */
  total_return_percent: number | null
  trading_days: number
}

export interface MarketOverview {
  date: string
  statistics: {
    total_companies: number
    total_volume: string | number
    total_turnover: string | number
    avg_variation: string | number
    gainers_count: number
    losers_count: number
    unchanged_count: number
    max_gain: string | number
    max_loss: string | number
  }
  top_gainers: CompanyQuoteRow[]
  top_losers: CompanyQuoteRow[]
  volume_leaders: CompanyQuoteRow[]
}

export interface Company {
  company_id: number
  symbol: string
  name: string
  sector_id?: number | null
  sector_name?: string | null
  active?: number
  description?: string | null
  products_services?: string | null
  is_seasonal?: 'non' | 'partiellement' | 'oui' | null
  seasonal_detail?: string | null
  is_trading_company?: number | null
  trading_classification_note?: string | null
}

export interface OhlcPoint {
  date: string
  open: string | number
  high: string | number
  low: string | number
  close: string | number
  volume: string | number
  /** Champs stock_quotes ajoutés pour le graphe en chandeliers (DailyQuotesChart). */
  previous_close?: string | number | null
  turnover?: string | number | null
  variation_percent?: string | number | null
}

/** Taux de rotation du flottant sur une période (api_quotes.php, action share_turnover). */
export interface ShareTurnover {
  company_id: number
  symbol: string
  name: string
  shares_outstanding: number | null
  total_volume_traded: number
  turnover_percent: number | null
  /** actions en circulation − volume échangé, plafonné à 0 — estimation basse, voir fully_rotated */
  shares_untouched_estimate: number | null
  /** true si le volume échangé dépasse les actions en circulation (capital retradé au moins 1x en moyenne) */
  fully_rotated: boolean
  floating_market_cap: number | null
  market_cap: number | null
  /** floating_market_cap / market_cap — part réellement disponible au marché (hors participations stratégiques) */
  floating_percent: number | null
}

export interface CompanyPriceSeries {
  company_id: number
  symbol: string
  name: string
  data: { date: string; price: string | number; volume: string | number; variation: string | number | null }[]
}

/** Une ligne de `technical_indicators` (api_technical_indicators.php, action get_indicators) — un jour donné. */
export interface TechnicalIndicatorPoint {
  company_id: number
  trading_date: string
  sma_10: string | number | null
  sma_20: string | number | null
  sma_50: string | number | null
  sma_200: string | number | null
  ema_10: string | number | null
  ema_20: string | number | null
  rsi_14: string | number | null
  macd_line: string | number | null
  macd_signal: string | number | null
  macd_histogram: string | number | null
  bb_upper: string | number | null
  bb_middle: string | number | null
  bb_lower: string | number | null
  atr_14: string | number | null
  /** Average Directional Index 14j (0-100) — force de la tendance, ne dit pas dans quel sens. Null tant que l'historique est trop court (besoin d'~29 jours). */
  adx_14: string | number | null
  /** Oscillateur stochastique %K (14j) — momentum, 0-100. Null tant que l'historique est trop court (besoin de 14 jours). */
  stoch_k: string | number | null
  /** Oscillateur stochastique %D (moyenne mobile 3j de %K). */
  stoch_d: string | number | null
  /** Rate of Change 12j (%) — momentum simple. Null tant que l'historique est trop court (besoin de 13 jours). */
  roc_12: string | number | null
  /** On-Balance Volume cumulatif — valeur absolue arbitraire (dépend du point de départ), seule la tendance de la courbe a un sens. */
  obv: string | number | null
  /** Volume Weighted Average Price du jour (intraday_quotes, se réinitialise chaque jour). Null si aucun relevé intrajournalier pour ce jour. */
  vwap: string | number | null
}

/** Variation totale (churn intrajournalier) par entreprise (api_quotes.php, action total_variation). */
export interface TotalVariationSeries {
  company_id: number
  symbol: string
  name: string
  data: {
    date: string
    total_gain_percent: string | number
    total_loss_percent: string | number
    total_variation_percent: string | number
  }[]
}

/** Largeur de marché par jour (api_quotes.php, action market_breadth). */
export interface MarketBreadthPoint {
  date: string
  gainers: number
  losers: number
  unchanged: number
  total: number
  breadth_percent: number | null
}

/** Matrice de corrélation entre entreprises (api_quotes.php, action correlation). */
export interface CorrelationResult {
  symbols: string[]
  matrix: Record<string, Record<string, number | null>>
  common_days: number
}

/** Performance ajustée au risque par entreprise (api_quotes.php, action risk_adjusted). */
export interface RiskAdjustedResult {
  company_id: number
  symbol: string
  name: string
  net_return_percent: number | null
  total_volatility_percent: number | null
  risk_adjusted_ratio: number | null
}

/**
 * Métriques de risque/performance avancées (api_risk_metrics.php, action
 * 'compute') — Sharpe/Sortino réels, Maximum Drawdown, Calmar, VaR/CVaR
 * historique, skewness/kurtosis, bêta vs indice. À distinguer de
 * `RiskAdjustedResult` (ratio simplifié existant, volatilité = churn
 * intrajournalier plutôt qu'un écart-type de rendements).
 */
export interface RiskMetricsRow {
  company_id: number
  symbol: string
  name: string
  trading_days: number
  daily_returns_count: number
  /** true si moins de 20 rendements quotidiens disponibles — toutes les métriques sauf net_return_percent sont alors null plutôt que calculées sur un échantillon trop court. */
  insufficient_history: boolean
  net_return_percent: number | null
  cagr_percent: number | null
  annualized_volatility_percent: number | null
  sharpe_ratio: number | null
  sortino_ratio: number | null
  max_drawdown_percent: number | null
  max_drawdown_peak_date: string | null
  max_drawdown_trough_date: string | null
  calmar_ratio: number | null
  var_percent: number | null
  cvar_percent: number | null
  skewness: number | null
  excess_kurtosis: number | null
  beta: number | null
  beta_common_days: number
  /** Rendement net de l'indice BRVM-COMPOSITE sur la même période (identique pour toutes les entreprises de la sélection) — la valeur concrète face à laquelle le bêta se lit. */
  benchmark_return_percent: number | null
  /** Dividendes nets réinvestis compris ; net_return_percent ne regarde que le cours. */
  total_return_percent: number | null
  dividends_percent: number | null
  benchmark_total_return_percent: number | null
}

/** Force relative vs indice BRVM-COMPOSITE (api_quotes.php, action relative_strength). */
export interface RelativeStrengthSeries {
  company_id: number
  symbol: string
  name: string
  data: {
    date: string
    company_variation_percent: number | null
    index_variation_percent: number | null
    relative_strength: number | null
  }[]
}

/**
 * Historique du score de liquidité (api_quotes.php, action
 * 'liquidity_history') — même calcul que le badge "Liquidité" (fenêtre
 * glissante de `liquidity_window_days` jours calendaires, volume moyen +
 * part de jours sans transaction), mais un point par jour de bourse au lieu
 * d'un seul badge pour toute la période.
 */
export interface LiquidityHistorySeries {
  company_id: number
  symbol: string
  name: string
  data: {
    date: string
    avg_volume: number
    zero_volume_ratio: number
    window_trading_days: number
    liquidity: 'Illiquide' | 'Faible' | 'Moyenne' | 'Élevée'
  }[]
}

/**
 * Statistiques agrégées des analyses IA déjà réalisées pour les rapports
 * d'une entreprise (api_report_analysis.php, action 'stats') — recalculées
 * à chaque appel à partir de company_report_analyses, donc reflètent
 * automatiquement tout nouveau rapport analysé (pas un instantané figé).
 * Une seule analyse (la plus récente réussie) est comptée par rapport.
 */
export interface ReportAnalysisStats {
  company_id: number
  /** true si les documents complémentaires ont été inclus dans cet appel (paramètre include_documents). */
  documents_included: boolean
  total_reports: number
  analyzed_reports: number
  pending_reports: number
  /** Toujours à 0 quand documents_included=false (non calculé côté backend dans ce cas). */
  total_documents: number
  analyzed_documents: number
  pending_documents: number
  verdict_distribution: { verdict: string; count: number }[]
  risk_category_distribution: { category: string; count: number }[]
  financial_trend: {
    source_type: 'report' | 'document'
    source_id: number
    source_title: string
    /** Date de publication pour un rapport officiel, date d'ajout (uploaded_at) pour un document complémentaire. */
    publish_date: string | null
    revenue: number | null
    net_income: number | null
    net_margin_percent: number | null
    roe_percent: number | null
    pe_ratio: number | null
    verdict: string | null
  }[]
}

/** Alerte de prix (api_price_alerts.php). */
export interface PriceAlert {
  id: number
  company_id: number
  symbol: string
  name: string
  alert_type: 'above' | 'below' | 'change_percent'
  target_price: string | number | null
  target_percent: string | number | null
  notification_email: string | null
  notification_webhook: string | null
  triggered: number
  triggered_at: string | null
  active: number
  created_at: string
}

/** Résultat de api_price_alerts.php, action check. */
export interface PriceAlertCheckResult {
  new_events: number
  triggered: {
    id: number
    symbol: string
    name: string
    alert_type: 'above' | 'below' | 'change_percent'
    current_price: number
    current_variation: number | null
  }[]
  checked_count: number
  triggered_count: number
}

/** Résultat d'analyse IA d'un graphe/tableau (api_chart_analysis.php). */
export interface ChartAnalysisResult {
  id: number
  chart_type: string
  parameters: Record<string, unknown>
  provider: string
  model: string
  status: 'success' | 'failed'
  error_message: string | null
  rating: number | null
  notes: string | null
  /** Période couverte par la sélection, calculée côté backend à partir de `parameters` (pas par l'IA) — null si aucun indice de période (dates/days) n'est présent dans la sélection. */
  period: string | null
  summary: string | null
  methodology_explained: string | null
  key_observations: string[]
  notable_points: string[]
  suggested_charts: SuggestedChart[]
  suggested_table: SuggestedTable | null
  disclaimer: string
  cached: boolean
  created_at: string | null
}

/**
 * Graphe complémentaire proposé par l'IA à partir des données déjà
 * envoyées (voir ChartAnalysisService::buildPrompt()) — pas de garantie
 * que x_field/series existent réellement dans les données : à valider
 * avant rendu (voir components/SuggestedChartRenderer.tsx). `label`/
 * `x_label` sont les libellés humains fournis par l'IA — `field`/`x_field`
 * ne doivent jamais être affichés tels quels (ce sont des noms de clé
 * JSON bruts, ex: "net_return_percent").
 */
export interface SuggestedChart {
  title: string
  description: string
  chart_type: 'line' | 'bar'
  x_field: string
  x_label: string
  series: { field: string; label: string }[]
}

/**
 * Tableau de synthèse proposé par l'IA (voir ChartAnalysisService::buildPrompt())
 * — contrairement à `SuggestedChart` (qui ne fait que retracer des champs
 * déjà présents dans les données), les colonnes ici peuvent être
 * synthétisées par l'IA elle-même (ex: une colonne "raison" justifiant une
 * sélection/un classement). `null` si l'IA n'a rien jugé utile d'ajouter.
 * `label` de chaque colonne = libellé humain fourni par l'IA ; `key` = clé
 * technique à utiliser pour lire chaque ligne de `rows`, jamais à afficher
 * telle quelle.
 */
export interface SuggestedTable {
  title: string
  description: string
  columns: { key: string; label: string }[]
  rows: Record<string, string | number | null>[]
}

/** Indice base 100 par secteur (api_quotes.php, action sector_performance). */
export interface SectorPerformanceSeries {
  sector_id: number
  sector_name: string
  data: { date: string; index_value: number; companies_count: number }[]
}

/** api_data_quality.php, action reconciliation. */
export interface ReconciliationIssue {
  symbol: string
  name: string
  trading_date: string
  close_price: string | number
  previous_close: string | number
  stored_variation: string | number
  computed_variation: string | number
}

/** api_data_quality.php, action price_jumps. */
export interface PriceJumpIssue {
  symbol: string
  name: string
  previous_datetime: string
  previous_price: string | number
  quote_datetime: string
  price: string | number
  jump_percent: string | number
}

/** api_data_quality.php, action missing_days. */
export interface MissingDaysIssue {
  company_id: number
  symbol: string
  name: string
  expected_days: number
  actual_days: number
  missing_days: number
}

/** Score de liquidité par entreprise (api_quotes.php, action liquidity). */
export interface CompanyLiquidity {
  company_id: number
  symbol: string
  name: string
  avg_volume: number
  /** FCFA échangés lors d'une séance ordinaire (médiane) : base du classement de liquidité. */
  median_turnover: number
  zero_volume_days: number
  total_days: number
  zero_volume_ratio: number
  liquidity: 'Illiquide' | 'Faible' | 'Moyenne' | 'Élevée'
}

/** Score composite achat/vente (api_signals.php) — synthèse mécanique, pas un conseil financier. */
export interface CompanySignal {
  company_id: number
  symbol: string
  name: string
  sector: string | null
  close_price: string | number | null
  variation_percent: string | number | null
  score: number | null
  label: string
  indicators_used: number
  details: Record<string, { value?: number; signal: number; reason: string }>
  /** Score à la date de début choisie (api_signals.php, action 'list' avec start_date) — null si aucune date de début fournie ou pas de donnée à cette date. */
  score_start?: number | null
  label_start?: string | null
  /** score - score_start. Null si l'un des deux est indisponible. */
  score_change?: number | null
  /** Séances réellement retenues : la dernière à chaque date demandée ou avant. */
  signal_date?: string
  signal_date_start?: string | null
  /** Classement de liquidité déjà croisé côté backend (voir api_signals.php::getLiquidityByCompany()). */
  liquidity?: 'Illiquide' | 'Faible' | 'Moyenne' | 'Élevée' | null
  /** true si le score a été plafonné de ±2 à ±1 car le titre est illiquide (voir buildSignal()). */
  confidence_penalized_by_liquidity?: boolean
  atr_14?: number | null
  /** atr_14 / close_price × 100 — agitation récente du titre en % de son cours, contexte pour nuancer le signal. */
  atr_relative_percent?: number | null
}

/** Croisement de moyennes mobiles détecté (api_signals.php, action 'crossovers'). */
export interface MaCrossoverEvent {
  date: string
  pair: '10/20' | '20/50'
  /** golden = SMA rapide passe au-dessus de la lente (signal haussier classique), death = l'inverse */
  type: 'golden' | 'death'
  fast_value: number
  slow_value: number
}

/** Divergence cours/RSI détectée (api_signals.php, action 'divergence'). */
export interface RsiDivergenceEvent {
  date: string
  /** bearish = sommet de prix plus haut mais RSI plus bas (essoufflement haussier), bullish = l'inverse */
  type: 'bearish' | 'bullish'
  previous_date: string
  price: number
  previous_price: number
  rsi: number
  previous_rsi: number
}

/** Ligne du screener multi-critères (api_screener.php, action 'screen'). */
export interface ScreenerRow {
  company_id: number
  symbol: string
  name: string
  sector_id: number | null
  sector: string | null
  trading_date: string
  close_price: string | number | null
  variation_percent: string | number | null
  volume: string | number | null
  rsi_14: string | number | null
  score: number | null
  label: string
  liquidity: 'Illiquide' | 'Faible' | 'Moyenne' | 'Élevée' | null
  /** Performance sur la période, dividendes nets compris. */
  period_performance_percent: number | null
  /** Rang de l'entreprise au sein de son secteur par period_performance_percent (1 = meilleure performance). Null si pas de cotation sur la période. */
  sector_rank: number | null
  sector_size: number | null
}

/**
 * Score composite 0-100 (api_composite_score.php, action 'compute') —
 * synthèse pondérée de 6 dimensions (Fondamental 30%, Technique 25%,
 * Momentum 15%, Liquidité 10%, Secteur 10%, Marché 10%), PAS un signal
 * d'achat/vente. `coverage_percent` = somme des poids réellement
 * calculables (une entreprise sans fondamentaux disponibles a un score
 * renormalisé sur les 70% restants, jamais pénalisée par un 0 silencieux)
 * — toujours afficher ce chiffre à côté du score, une couverture faible
 * rend la comparaison entre deux entreprises moins fiable.
 */
export interface CompositeScoreRow {
  company_id: number
  symbol: string
  name: string
  sector_id: number | null
  sector: string | null
  composite_score: number | null
  coverage_percent: number
  sub_scores: {
    fundamental: number | null
    technical: number | null
    momentum: number | null
    liquidity: number | null
    sector: number | null
    market: number | null
  }
  weights: { fundamental: number; technical: number; momentum: number; liquidity: number; sector: number; market: number }
  close_price: string | number | null
  variation_percent: string | number | null
  /** Performance sur la période, dividendes nets compris. */
  period_performance_percent: number | null
  price_performance_percent: number | null
  benchmark_code: string | null
  benchmark_return_percent: number | null
  per: number | null
  sector_median_per: number | null
  liquidity: 'Illiquide' | 'Faible' | 'Moyenne' | 'Élevée' | null
  signal_score: number | null
  signal_label: string
  fundamentals_available: boolean
}

/** Un type d'annonce du registre (api_issuer_announcements.php, action 'types'). */
export interface IssuerAnnouncementType {
  key: string
  label: string
  url: string
  has_company_column: boolean
}

/** Une annonce émetteur/publication BRVM (api_issuer_announcements.php, action 'list'). */
export interface IssuerAnnouncementRow {
  id: number
  announcement_type: string
  publish_date: string | null
  company_name_raw: string | null
  company_id: number | null
  company_symbol: string | null
  company_name: string | null
  match_confidence: 'exact' | 'fuzzy' | null
  title: string
  file_url: string
  text_extracted: number
  extraction_error: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  char_count: number | null
  analyses_count: number
}

/** Détail d'une annonce, texte et markdown inclus (action 'get'). */
export interface IssuerAnnouncementDetail {
  id: number
  announcement_type: string
  type_label: string
  publish_date: string | null
  company_name_raw: string | null
  company: { id: number; symbol: string; name: string } | null
  title: string
  file_url: string
  file_size: number | null
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  extracted_text: string | null
  char_count: number | null
  formatted_markdown: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  markdown_error: string | null
}

/** Analyse IA structurée d'une annonce (actions 'analyze'/'get_analysis'). */
export interface IssuerAnnouncementAnalysis {
  announcement: { id: number; title: string; announcement_type: string; publish_date: string | null }
  provider: string
  model: string
  status: 'success' | 'failed'
  error_message: string | null
  analysis: {
    summary: string
    key_points: string[]
    important_dates: { date: string; event: string }[]
    amounts: { label: string; value: string }[]
    potential_market_relevance: string | null
    glossary: { term: string; explanation: string }[]
  } | null
  disclaimer: string
  cached: boolean
  created_at: string | null
  updated_at: string | null
}

/**
 * Un événement du journal d'informations d'une entreprise
 * (api_company_market_events.php) — saisi manuellement ou trouvé par la
 * recherche IA puis confirmé par l'utilisateur. `impact_assessment` est le
 * jugement de l'utilisateur, jamais rempli par l'IA.
 */
export interface CompanyMarketEvent {
  id: number
  company_id: number
  title: string
  description: string
  event_date: string | null
  source_type: 'utilisateur' | 'ia_recherche'
  source_url: string | null
  impact_assessment: 'positif' | 'negatif' | 'neutre' | 'indetermine' | null
  created_by_admin_user_id: number | null
  created_by_username: string | null
  created_at: string
  updated_at: string
}

/** company_cyclicality_profile (migration 029) — une ligne par entreprise. */
export interface CompanyCyclicalityProfile {
  company_id: number
  cyclicality_level: 'non_cyclique' | 'modere' | 'fort'
  cycle_driver: string | null
  commodity_reference: string | null
  notes: string | null
  updated_at: string
}

/** company_international_pricing_history (migration 032) — historisé. */
export interface CompanyInternationalPricingEntry {
  id: number
  company_id: number
  pricing_level: 'non' | 'partiellement' | 'oui'
  explanation: string | null
  valid_from: string | null
  valid_to: string | null
  source_note: string | null
  created_by_admin_user_id: number | null
  created_by_username: string | null
  created_at: string
  updated_at: string
}

/** company_seasonality_calendar (migration 029) — un mois absent = "normale". */
export interface CompanySeasonalityMonth {
  month: number
  activity_level: 'haute' | 'normale' | 'basse'
  note: string | null
}

/** company_local_price_history (migration 033) — série de relevés de prix local. */
export interface CompanyLocalPriceEntry {
  id: number
  company_id: number
  price_date: string
  price_value: string | number
  unit: string
  product_label: string | null
  source_note: string | null
  source_url: string | null
  created_by_admin_user_id: number | null
  created_by_username: string | null
  created_at: string
  updated_at: string
}

/** company_world_price_history (migration 035) — pendant mondial de CompanyLocalPriceEntry. */
export interface CompanyWorldPriceEntry {
  id: number
  company_id: number
  price_date: string
  price_value: string | number
  unit: string
  commodity_label: string | null
  source_note: string | null
  source_url: string | null
  created_by_admin_user_id: number | null
  created_by_username: string | null
  created_at: string
  updated_at: string
}

/** company_dividend_yield_history (migration 037) — historique chiffré de la politique de rémunération. */
export interface CompanyDividendYieldEntry {
  id: number
  company_id: number
  record_date: string
  metric_type: 'taux_distribution' | 'rendement_dividende'
  percent_value: string | number
  fiscal_year: number | null
  note: string | null
  source_note: string | null
  source_url: string | null
  created_by_admin_user_id: number | null
  created_by_username: string | null
  created_at: string
  updated_at: string
}

/** company_subsidiaries (migration 034) — filiales détenues par une société cotée. */
export interface CompanySubsidiary {
  id: number
  company_id: number
  subsidiary_name: string
  country: string | null
  ownership_percent: string | number | null
  linked_company_id: number | null
  linked_company_symbol: string | null
  linked_company_name: string | null
  description: string | null
  source_note: string | null
  source_url: string | null
  created_at: string
  updated_at: string
}

/** company_market_position (migration 034) — positionnement/classement face à la concurrence. */
export interface CompanyMarketPositionEntry {
  id: number
  company_id: number
  scope: 'local' | 'national' | 'regional' | 'mondial'
  category: string
  rank_value: number | null
  rank_label: string
  market_share_percent: string | number | null
  source_note: string | null
  source_url: string | null
  created_at: string
  updated_at: string
}

/** company_analysis_notes (migration 029) — perspective, facteurs, leviers de rémunération. */
export interface CompanyAnalysisNote {
  id: number
  company_id: number
  note_type: 'perspective_generale' | 'facteur_hausse' | 'facteur_baisse' | 'signal_achat' | 'signal_vente' | 'levier_remuneration' | 'perspective_remuneration'
  content: string
  display_order: number
  is_active: number
  created_by_admin_user_id: number | null
  created_by_username: string | null
  created_at: string
  updated_at: string
}

/** company_shareholders (migration 029) — actionnariat historisé. */
export interface CompanyShareholder {
  id: number
  company_id: number
  shareholder_name: string
  shareholder_type: 'etat' | 'groupe_industriel' | 'banque_institution_financiere' | 'fonds_investissement' | 'flottant_public' | 'salaries' | 'autre'
  ownership_percent: string | number | null
  is_reference_shareholder: number
  valid_from: string | null
  valid_to: string | null
  source_note: string | null
  source_url: string | null
  created_at: string
  updated_at: string
}

/** company_business_relationships (migration 029) — partenaires ET clients. */
export interface CompanyBusinessRelationship {
  id: number
  company_id: number
  relationship_type: 'actionnaire_technique' | 'licence_marque' | 'fournisseur_cle' | 'equipementier' | 'distributeur' | 'client_principal' | 'client_categorie' | 'autre'
  counterparty_name: string
  is_named: number
  rank_importance: number | null
  description: string | null
  since_date: string | null
  until_date: string | null
  source_note: string | null
  source_url: string | null
  created_at: string
  updated_at: string
}

/** Un candidat d'événement proposé par la recherche IA — RIEN n'est stocké sans confirmation humaine. */
export interface MarketEventCandidate {
  title: string
  description: string
  event_date: string | null
  source_url: string | null
}

/** api_company_market_events.php, action 'search'. */
export interface MarketEventSearchResult {
  company_id: number
  provider: string
  model: string
  candidates: MarketEventCandidate[]
  sources: { title: string | null; url: string }[]
  /** Texte brut de la veille — contient l'avertissement explicite si la recherche web était indisponible (quota/dépréciation fournisseur). */
  raw_text: string
  disclaimer: string
}

/** Sous-scores 0-100 (ou null si donnée indisponible) — voir class/CompositeScoreCalculator.php. */
export interface PortfolioSubScores {
  fundamental: number | null
  technical: number | null
  momentum: number | null
  liquidity: number | null
  sector: number | null
  market: number | null
}

/**
 * Une position de "Mon Équipe BRVM" (api_portfolio.php, action 'team') —
 * simulée (target_amount_fcfa, aucun achat réel) ou réelle (quantity/
 * average_purchase_price renseignés). `role` est calculé automatiquement
 * depuis les sous-scores sauf si `role_override` est posé ; `role_partial`
 * signale une classification faite sans fondamentaux disponibles.
 */
export interface PortfolioHolding {
  id: number
  company_id: number
  symbol: string
  name: string
  sector: string | null
  status: 'simule' | 'achete'
  target_amount_fcfa: number | null
  quantity: number | null
  average_purchase_price: number | null
  purchase_date: string | null
  role_override: 'gardien' | 'defense' | 'milieu' | 'attaque' | null
  role: 'gardien' | 'defense' | 'milieu' | 'attaque'
  role_partial: boolean
  composite_score: number | null
  coverage_percent: number
  sub_scores: PortfolioSubScores
  close_price: number | null
  position_value_fcfa: number
  thesis: { buy_reason: string | null; exit_criteria: string | null } | null
}

export interface PortfolioLine {
  score: number | null
  value_fcfa: number
  count: number
}

/** api_portfolio.php, action 'team'. */
export interface PortfolioTeamResult {
  cash_reserve: { amount: number; currency: string }
  holdings: PortfolioHolding[]
  lines: { defense: PortfolioLine; milieu: PortfolioLine; attaque: PortfolioLine }
  total_portfolio_value_fcfa: number
  total_value_with_cash_fcfa: number
  balance_score: number
  alerts: { type: string; severity: 'info' | 'warning'; message: string }[]
}

export interface PortfolioSuggestionCandidate {
  company_id: number
  symbol: string
  name: string
  sector: string | null
  composite_score: number | null
  coverage_percent: number
  sub_scores: PortfolioSubScores
  suggested_amount_fcfa: number | null
}

/** Un joueur de la proposition d'équipe automatique (api_portfolio.php, action 'propose_team'). */
export interface PortfolioProposedPlayer extends PortfolioSuggestionCandidate {
  /** Justification déterministe construite depuis les sous-scores — jamais générée par IA. */
  reason: string
  /** Règle de classement réellement déclenchée, avec les vrais chiffres du titre (vérifiable contre les sous-scores). */
  role_rule: string
}

/**
 * api_portfolio.php, action 'propose_team' — XI complet en 4-3-3 proposé
 * par l'analyse (max 2 titres par secteur sur toute l'équipe), avec réserve
 * gardien conseillée à 10% du budget. `notes` signale honnêtement une ligne
 * incomplète plutôt que de forcer un titre inadapté.
 */
export interface PortfolioTeamProposal {
  /** Id de la proposition historisée (portfolio_team_proposals) — notation par étoiles et suppression possibles. */
  id: number
  /** 'algorithme' = sélection déterministe ; 'ia' = équipe composée par l'IA (garde-fous serveur appliqués). */
  origin: 'algorithme' | 'ia'
  provider: string | null
  model: string | null
  /** Raisonnement global de l'IA (origin='ia' uniquement). */
  commentary: string | null
  rating?: number | null
  created_at?: string
  profile: 'prudent' | 'equilibre' | 'dynamique'
  target_weights: { defense: number; milieu: number; attaque: number }
  budget_fcfa: number | null
  reserve_fcfa: number | null
  invest_fcfa: number | null
  formation: { defense: number; milieu: number; attaque: number }
  team: {
    defense: PortfolioProposedPlayer[]
    milieu: PortfolioProposedPlayer[]
    attaque: PortfolioProposedPlayer[]
  }
  /** Remplaçants par rôle (meilleurs candidats non retenus dans le XI) — un remplaçant hérite du montant du joueur qu'il remplace. */
  bench: {
    defense: PortfolioProposedPlayer[]
    milieu: PortfolioProposedPlayer[]
    attaque: PortfolioProposedPlayer[]
  }
  notes: string[]
}

/**
 * Une proposition actionnable du coach IA (api_portfolio.php, action
 * 'ai_review') — déjà validée côté serveur (un ajout référence forcément
 * un titre du menu fourni à l'IA, un retrait/ajustement une position
 * réellement détenue). Reste TOUJOURS à valider par l'utilisateur avant
 * application.
 */
export interface PortfolioAiProposal {
  action: 'ajouter' | 'retirer' | 'ajuster_montant' | 'ajuster_reserve'
  company_id: number | null
  holding_id: number | null
  symbol: string | null
  amount_fcfa: number | null
  rationale: string
}

/** api_portfolio.php, action 'ai_review' — avis du coach IA sur l'équipe (historisé automatiquement). */
export interface PortfolioAiReview {
  id: number
  created_at: string
  provider: string
  model: string
  overall_opinion: string
  strengths: string[]
  weaknesses: string[]
  proposals: PortfolioAiProposal[]
  /** Propositions IA écartées par le garde-fou serveur (titre hors menu, position inexistante...). */
  dropped_proposals_count: number
  disclaimer: string
}

/** Résumé d'un avis historisé (api_portfolio.php, action 'list_reviews'). */
export interface PortfolioAiReviewSummary {
  id: number
  provider: string
  model: string
  created_at: string
  proposals_count: number
  balance_score_at_review: number | null
  holdings_count_at_review: number | null
  opinion_excerpt: string
}

/**
 * Avis historisé complet (api_portfolio.php, action 'get_review') — avec
 * le snapshot de l'équipe AU MOMENT de l'avis (indispensable pour
 * l'interpréter : l'équipe a pu changer depuis). Lecture seule : les
 * propositions d'un avis passé ne sont jamais ré-applicables.
 */
export interface PortfolioAiReviewDetail extends PortfolioAiReview {
  team_snapshot: PortfolioTeamResult | null
}

/** Résumé d'une proposition d'équipe historisée (api_portfolio.php, action 'list_team_proposals'). */
export interface PortfolioTeamProposalSummary {
  id: number
  origin: 'algorithme' | 'ia'
  provider: string | null
  model: string | null
  profile: string
  budget_fcfa: number | null
  rating: number | null
  players_count: number
  commentary_excerpt: string
  created_at: string
}

/** api_portfolio.php, action 'suggestions'. */
export interface PortfolioSuggestionsResult {
  profile: 'prudent' | 'equilibre' | 'dynamique'
  target_weights: { defense: number; milieu: number; attaque: number }
  budget_fcfa: number | null
  candidates: {
    defense: PortfolioSuggestionCandidate[]
    milieu: PortfolioSuggestionCandidate[]
    attaque: PortfolioSuggestionCandidate[]
  }
}

/**
 * Ratios fondamentaux extraits par IA du dernier rapport financier traité
 * avec succès (api_fundamentals.php, action 'list') — pas un calcul
 * déterministe : dépend de ce que le rapport source a divulgué. Chaque
 * champ peut être null si le rapport source ne le mentionnait pas.
 * `source_publish_date` doit toujours être affiché à côté des chiffres
 * (fiabilité liée à la fraîcheur du rapport, pas garantie "temps réel").
 */
/**
 * CAGR calculé entre le premier et le dernier point disponible d'une série
 * (voir FundamentalsAPI::cagrDetails() côté backend) — cagr_percent peut
 * être null même quand start_date/end_date/years sont renseignés (période
 * trop courte, ou valeur de départ négative/nulle) : toujours afficher
 * start_date/end_date/years pour expliquer un CAGR manquant plutôt que
 * de laisser un simple tiret sans justification.
 */
export interface FundamentalsCagr {
  cagr_percent: number | null
  start_date: string | null
  end_date: string | null
  years: number | null
}

/** Un point d'une série historique (CA/résultat net/dividende) — un rapport analysé = un point, voir FundamentalsRow.revenue_history et consorts. */
export interface FundamentalsHistoryPoint {
  date: string
  report_id: number
  report_title: string
  report_type: string
  value: number
}

/** Point de FundamentalsRow.combined_dividend_history — comme FundamentalsHistoryPoint, plus la provenance (rapport financier ou bulletin BRVM). */
export interface CombinedDividendPoint extends FundamentalsHistoryPoint {
  source: 'rapport' | 'bulletin'
}

/**
 * Ratios fondamentaux d'une entreprise (api_fundamentals.php, action
 * 'list') — construits à partir du dernier rapport analysé par IA avec
 * succès (key_financials/valuation_assessment), sans nouvel appel IA :
 * certains champs sont l'extraction telle quelle, d'autres sont calculés
 * ici (voir FundamentalsAPI::buildRatios() côté backend pour le détail des
 * formules). 'market_price'/'market_cap'/'enterprise_value' et tous les
 * multiples associés (price_to_*, ev_to_*) utilisent le cours à
 * market_context_date (celui utilisé par l'IA pour pe_ratio/price_to_book/
 * ev_to_ebitda), jamais le cours du jour de consultation, pour rester
 * mutuellement cohérents entre eux.
 */
export interface FundamentalsRow {
  company_id: number
  symbol: string
  name: string
  sector_id: number | null
  sector: string | null
  source_report_id: number
  /** id de la ligne company_report_analyses (pas du rapport) — cible une suppression précise (api_report_analysis.php, action 'delete'). */
  source_analysis_id: number | null
  source_report_type: string
  source_report_title: string
  source_publish_date: string | null
  /** Fournisseur/modèle IA ayant produit CETTE analyse — un même rapport peut être analysé par plusieurs IA, voir le filtre "IA" du Tableau de bord entreprise. */
  source_provider: string | null
  source_model: string | null
  market_context_date: string | null
  market_price: number | null
  currency: string | null

  // Compte de résultat
  revenue: number | null
  revenue_prior_year: number | null
  revenue_growth_percent: number | null
  gross_profit: number | null
  gross_margin_percent: number | null
  operating_income: number | null
  operating_margin_percent: number | null
  ebitda: number | null
  ebitda_margin_percent: number | null
  net_income: number | null
  net_income_prior_year: number | null
  net_income_growth_percent: number | null
  net_margin_percent: number | null

  // Rentabilité
  roe_percent: number | null
  roa_percent: number | null

  // Rotation / efficacité — asset_turnover dérivé de l'identité de DuPont (ROA ÷ marge nette), les *_turnover dérivés par inversion des délais déjà extraits (365 / délai) : peuvent diverger si la marge nette est proche de 0.
  asset_turnover: number | null
  receivable_turnover: number | null
  payable_turnover: number | null
  inventory_turnover: number | null

  // Croissance historique — calculée sur tout l'historique d'analyses réussies de cette entreprise (voir FundamentalsAPI::computeGrowthMetrics() côté backend)
  historical_reports_count: number
  revenue_cagr: FundamentalsCagr
  net_income_cagr: FundamentalsCagr
  dividend_cagr: FundamentalsCagr
  /** Séries complètes derrière les CAGR ci-dessus (pas seulement le premier/dernier point) — un point par rapport analysé où la métrique était disponible, pour tracer un graphe. */
  revenue_history: FundamentalsHistoryPoint[]
  net_income_history: FundamentalsHistoryPoint[]
  /** Dividende PAR ACTION (FCFA/action) — distinct de total_dividend_history (montant total versé, même échelle que CA/résultat net). */
  dividend_history: FundamentalsHistoryPoint[]
  total_dividend_history: FundamentalsHistoryPoint[]
  /** Dividende par action déclaré dans les BULLETINS BRVM (BulletinCorporateActionsService) — source indépendante de dividend_history ci-dessus, sourcée des rapports financiers. */
  bulletin_dividend_history: FundamentalsHistoryPoint[]
  /** Fusion de dividend_history et bulletin_dividend_history, triée par date, chaque point marqué par sa provenance. */
  combined_dividend_history: CombinedDividendPoint[]

  // Structure financière / solvabilité
  total_debt: number | null
  total_equity: number | null
  cash_position: number | null
  net_debt: number | null
  debt_to_equity: number | null
  net_debt_to_equity: number | null
  debt_to_ebitda: number | null
  net_debt_to_ebitda: number | null
  interest_expense: number | null
  interest_coverage_ratio: number | null
  /** Résultat d'exploitation / charge d'intérêts, recalculé par l'API. */
  interest_coverage_ebit?: number | null
  /** Trésorerie passive (découverts, concours bancaires) ; absente des analyses anciennes. */
  bank_overdrafts?: number | null
  net_debt_with_overdrafts?: number | null
  /** Capacité d'autofinancement : flux d'exploitation avant variation du BFR. */
  cash_flow_before_working_capital?: number | null
  /** Flux d'exploitation moins capacité d'autofinancement : ce que la variation du BFR a apporté (+) ou coûté (−). */
  working_capital_cash_effect?: number | null
  free_cash_flow_before_working_capital?: number | null
  /** EBITDA / charge d'intérêts, recalculé par l'API. */
  interest_coverage_ebitda?: number | null

  // Liquidité / BFR
  current_assets: number | null
  current_liabilities: number | null
  current_ratio: number | null
  quick_ratio: number | null
  working_capital: number | null
  receivable_days: number | null
  payable_days: number | null
  inventory_days: number | null

  // Cash-flow
  operating_cash_flow: number | null
  capex: number | null
  free_cash_flow: number | null
  fcf_yield_percent: number | null

  // Par action
  /** Nombre de titres de la fiche société : repli quand le rapport ne le donne pas. */
  company_shares_outstanding?: number | null
  shares_outstanding: number | null
  eps: number | null
  book_value_per_share: number | null
  dividend_per_share: number | null

  // Valorisation
  market_cap: number | null
  enterprise_value: number | null
  pe_ratio: number | null
  /** PER ÷ croissance du CA (%). */
  peg_ratio: number | null
  /** PER ÷ croissance du résultat net (%) — variante plus conventionnelle du PEG. */
  peg_earnings_ratio: number | null
  price_to_book: number | null
  /** PER × PBR ("critère de Graham") — repère traditionnel : au-delà de 22,5, l'action est jugée chère sur ces deux mesures combinées. */
  per_pbr_product: number | null
  price_to_sales: number | null
  price_to_cash_flow: number | null
  ev_to_ebitda: number | null
  ev_to_ebit: number | null
  ev_to_sales: number | null
  ev_to_fcf: number | null

  // Flottant — extrait par IA uniquement si l'actionnariat est chiffré dans le rapport (voir ReportAnalysisService::buildPrompt()) ; nombre d'actions/capitalisation flottante calculés à partir de ce pourcentage.
  free_float_percent: number | null
  free_float_shares: number | null
  free_float_market_cap: number | null

  // Dividende
  dividend_yield_percent: number | null
  payout_ratio_percent: number | null
  retention_ratio_percent: number | null
  dividend_coverage: number | null

  valuation_verdict: string | null
  valuation_rationale: string | null

  // Comparables sectoriels — médiane calculée sur les autres entreprises du même secteur (voir FundamentalsAPI::applySectorComparables() côté backend), null si moins de 2 pairs disponibles pour ce multiple.
  sector_peer_count: number
  sector_median_pe_ratio: number | null
  pe_ratio_vs_sector_percent: number | null
  sector_median_price_to_book: number | null
  price_to_book_vs_sector_percent: number | null
  sector_median_ev_to_ebitda: number | null
  ev_to_ebitda_vs_sector_percent: number | null
  sector_median_dividend_yield_percent: number | null
  dividend_yield_percent_vs_sector_percent: number | null
}

interface DcfProjectedFlow {
  year: number
  fcf: number
  present_value: number
}

/**
 * DCF (flux actualisés) — 'applicable' est false quand une condition
 * bloquante rend le modèle inapplicable (FCF négatif, WACC indisponible,
 * WACC <= croissance terminale...), avec la raison exacte dans 'reason'
 * plutôt qu'un simple null sans explication.
 */
export interface DcfResult {
  applicable: boolean
  reason: string | null
  growth_rate_percent: number | null
  growth_rate_source: 'revenue_cagr' | 'net_income_cagr' | 'none_assumed_zero' | null
  projected_free_cash_flows: DcfProjectedFlow[]
  terminal_value: number | null
  present_value_terminal_value: number | null
  enterprise_value: number | null
  net_debt_deducted: number | null
  equity_value: number | null
  value_per_share: number | null
  market_price: number | null
  upside_percent: number | null
}

/** DDM (Gordon Growth Model) — même logique de 'applicable'/'reason' que DcfResult. */
export interface DdmResult {
  applicable: boolean
  reason: string | null
  growth_rate_percent: number | null
  growth_rate_source: 'dividend_cagr' | 'assumed_terminal_growth' | null
  projected_dividend_per_share: number | null
  /** Hausse annuelle du dividende qui, dans la même formule, redonne le cours. */
  implied_growth_percent: number | null
  value_per_share: number | null
  market_price: number | null
  upside_percent: number | null
}

/** Conclusion tirée des deux méthodes ; tout est null quand aucune ne s'applique. */
export interface ValuationSummary {
  verdict: 'sous-coté' | 'surcoté' | 'proche du cours' | 'contradictoire' | null
  /** 'faible' dès qu'une réserve existe, 'limitée' avec une seule méthode ou deux résultats éloignés. */
  confidence: 'correcte' | 'limitée' | 'faible' | null
  value_low: number | null
  value_high: number | null
  upside_low: number | null
  upside_high: number | null
  warnings: string[]
}

/**
 * Modèle de valorisation intrinsèque complet d'une entreprise
 * (api_valuation.php, action 'compute') — voir
 * class/ValuationModelService.php côté backend pour la méthodologie et les
 * hypothèses de marché ('assumptions', un package par défaut validé avec
 * l'utilisateur, jamais une donnée mesurée).
 */
export interface ValuationModel {
  company_id: number
  assumptions: {
    risk_free_rate_percent: number
    market_risk_premium_percent: number
    corporate_tax_rate_percent: number
    terminal_growth_rate_percent: number
    dcf_explicit_years: number
  }
  beta: number
  /** 'computed' = régression sur l'historique de cours réel ; 'assumed_market_neutral' = repli (bêta=1) faute d'assez de jours de bourse. */
  beta_source: 'computed' | 'assumed_market_neutral'
  beta_sample_days: number
  cost_of_equity_percent: number
  wacc: {
    wacc_percent: number | null
    cost_of_debt_pre_tax_percent: number
    cost_of_debt_after_tax_percent: number
    cost_of_debt_source: 'extracted' | 'assumed_risk_free_plus_spread'
    equity_weight_percent: number | null
    debt_weight_percent: number | null
    reason: string | null
  }
  roic_eva: {
    nopat: number | null
    invested_capital: number | null
    roic_percent: number | null
    eva: number | null
    eva_spread_percent: number | null
  }
  dcf: DcfResult
  ddm: DdmResult
  /** Données du calcul : cours et actions de la base, dividende du bulletin officiel (à défaut, du rapport). */
  inputs: {
    market_price: number | null
    price_date: string | null
    shares_outstanding: number | null
    dividend_per_share: number | null
    dividend_date: string | null
    dividend_source: 'bulletin' | 'rapport' | null
    /** Dividendes nets versés, du plus ancien au plus récent, ajustés des divisions d'actions. */
    dividends: { date: string; amount: number }[]
    /** Montants du rapport, en FCFA. */
    revenue: number | null
    net_income: number | null
    operating_income: number | null
    ebitda: number | null
    total_debt: number | null
    total_equity: number | null
    cash_position: number | null
    net_debt: number | null
    free_cash_flow: number | null
    interest_expense: number | null
    report_title: string | null
    report_date: string | null
  }
  summary: ValuationSummary
  disclaimer: string
}

/** Une position ouverte/fermée simulée par le backtest. */
export interface BacktestTrade {
  entry_date: string
  entry_price: number
  exit_date: string
  exit_price: number
  return_percent: number
}

/** Un point de la courbe d'équity, base 100 au premier jour simulé. */
export interface BacktestEquityPoint {
  date: string
  strategy_equity_base100: number
  buy_hold_equity_base100: number
}

/**
 * Résultat d'une simulation de backtest (api_backtest.php, action 'run')
 * — synthèse mécanique d'une règle simple sur l'historique déjà persisté,
 * jamais un conseil en investissement. `insufficient_history` doit
 * toujours conditionner l'affichage d'un avertissement : sous 60 jours de
 * bourse simulés, le résultat n'a quasiment aucune valeur statistique.
 */
export interface BacktestResult {
  company_id: number
  symbol: string
  name: string
  rule: 'signal_score' | 'golden_cross'
  rule_params: Record<string, string | number>
  start_date: string
  end_date: string
  trading_days: number
  insufficient_history: boolean
  min_trading_days_for_reliability: number
  equity_curve: BacktestEquityPoint[]
  trades: BacktestTrade[]
  total_trades: number
  winning_trades: number
  win_rate_percent: number | null
  avg_trade_return_percent: number | null
  strategy_return_percent: number | null
  buy_hold_return_percent: number | null
  execution: BacktestExecution
  /** Frais payés et dividendes nets reçus par la stratégie, en % du capital de départ. */
  fees_percent: number
  dividends_percent: number
  /** Séances où un ordre a attendu, faute d'échanges ou de contrepartie. */
  delayed_sessions: number
  open_position: { entry_date: string; entry_price: number } | null
}

/** Conditions d'exécution communes à la stratégie et à « acheter et garder ». */
export interface BacktestExecution {
  capital: number
  fee_percent: number
  participation_percent: number
}

/** La même règle rejouée sur toute la cote (api_backtest.php, action 'market'). */
export interface BacktestMarketResult {
  rows: {
    company_id: number
    symbol: string
    name: string
    trades: number
    strategy_return_percent: number
    buy_hold_return_percent: number
    excess_percent: number
    fees_percent: number
  }[]
  companies: number
  beats_buy_hold: number
  median_strategy_percent: number | null
  median_buy_hold_percent: number | null
  start_date: string
  end_date: string
  execution: BacktestExecution
}

/** Situation d'une valeur dans son propre historique ; percentile = part des séances où elle était plus basse. */
export interface HistoryPosition {
  percentile: number
  median: number
  min: number
  max: number
  sessions: number
}

/** Valorisation officielle (BOC) face au passé et au secteur (api_market_insights.php). */
/** Chiffres clés affichés sur les cartes d'entreprise (carrousels). */
export interface CompanyKeyFigures {
  company_id: number
  close_price: number | null
  variation_percent: number | null
  quote_date: string | null
  /** Heure du dernier relevé de ce cours (AAAA-MM-JJ HH:MM:SS). */
  quote_updated_at: string | null
  /** Calculée au dernier cours, en FCFA. */
  market_cap: number | null
  /** PER et rendement net officiels du dernier bulletin BRVM ; PER absent si la société est en perte. */
  per: number | null
  sector_per: number | null
  yield_percent: number | null
  valuation_date: string | null
}

export interface ValuationOverview {
  rows: {
    company_id: number
    symbol: string
    name: string
    sector: string | null
    per: number | null
    per_history: HistoryPosition | null
    per_vs_sector_percent: number | null
    sector_per: number | null
    yield_percent: number | null
    yield_history: HistoryPosition | null
    sector_yield: number | null
  }[]
  first_date: string | null
  last_date: string | null
}

export interface ValuationHistory {
  symbol: string
  sector: string | null
  series: {
    date: string
    per: number | null
    yield_percent: number | null
    sector_per: number | null
    sector_yield_percent: number | null
  }[]
}

/** Suite de séances à la limite de cotation (±7,5 %). */
export interface LimitStreak {
  company_id: number
  symbol: string
  name: string
  direction: 'up' | 'down'
  sessions: number
  start_date: string
  end_date: string
  active: boolean
  cumulative_percent: number
  average_volume: number
  volume_ratio: number | null
  next_session_percent: number | null
}

export interface LimitStreaks {
  streaks: LimitStreak[]
  summary: Record<'up' | 'down', { count: number; average_next_percent: number | null; positive_next_percent: number | null }>
  last_session: string | null
  sessions: number
}

export interface LiquidityExit {
  rows: {
    company_id: number
    symbol: string
    name: string
    median_turnover: number
    avg_turnover: number
    zero_volume_days: number
    sessions: number
    liquidity: 'Illiquide' | 'Faible' | 'Moyenne' | 'Élevée'
    days_to_exit: number | null
  }[]
  amount: number
  participation_percent: number
}

export interface SyncLog {
  id: number
  sync_type: string
  sync_status: string
  records_processed: number
  records_inserted: number
  records_updated: number
  records_failed: number
  started_at: string
  completed_at: string
}

export interface BackfillCompanyProgress {
  company_id: number
  symbol: string
  name: string
  total: number
  downloaded: number
  extracted: number
  errors: number
  pending: number
}

export interface CompanyDocumentSummary {
  id: number
  company_id: number
  title: string
  original_filename: string
  file_size: number | null
  uploaded_at: string
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  analyses_count: number
  analyzed_models: string[]
}

export interface CompanyDocumentDetail {
  id: number
  company: { id: number | null; symbol: string | null; name: string | null }
  title: string
  original_filename: string
  file_size: number | null
  uploaded_at: string
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  extracted_text: string | null
  char_count: number | null
  formatted_markdown: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  markdown_error: string | null
}

export interface ReportSummary {
  id: number
  report_type: string
  title: string
  publish_date: string | null
  file_url: string
  file_size: number | null
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  analyses_count: number
  analyzed_models: string[]
}

export type PublicationPeriodKey = 'T1' | 'S1' | 'T3' | 'ANNUEL'
export type PublicationStatus = 'publie' | 'attendu_bientot' | 'a_venir' | 'en_retard'

export interface PublicationCalendarItem {
  period_key: PublicationPeriodKey
  fiscal_year: number
  label: string
  publication_label: string
  period_start: string
  period_end: string
  estimated_date: string
  window_start: string
  window_end: string
  median_delay_days: number
  sample_count: number
  source: 'historique' | 'historique_partiel' | 'reglementaire'
  status: PublicationStatus
  matched_report: {
    id: number
    title: string
    publish_date: string
    report_type: string
  } | null
}

export interface PublicationCalendar {
  company_id: number
  symbol: string
  as_of: string
  history_reports_count: number
  items: PublicationCalendarItem[]
}

export interface ReportDetail {
  id: number
  company: { id: number | null; symbol: string | null; name: string | null }
  report_type: string
  title: string
  publish_date: string | null
  file_url: string
  file_size: number | null
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  extracted_text: string | null
  char_count: number | null
  formatted_markdown: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  markdown_error: string | null
}

export interface CompanyWithReports {
  company_id: number
  symbol: string
  name: string
  brvm_report_slug: string | null
  reports_count: number
  reports_with_text: number | null
  latest_report_date: string | null
}

export interface DiscoverResult {
  company_id: number
  symbol: string
  total_on_site: number
  new_count: number
  new_reports: { id: number; title: string }[]
}

export interface CompanyMatchResult {
  total_slugs_found: number
  assigned: { symbol: string; slug: string }[]
  review: { symbol: string; suggestion: string | null; score: number }[]
}

export interface ReportProcessResult {
  id: number
  company_id: number
  symbol: string
  report_type: string
  title: string
  status: 'success' | 'failed'
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
}

export interface KeyFinancials {
  currency?: string | null
  revenue?: number | null
  revenue_prior_year?: number | null
  revenue_growth_percent?: number | null
  net_income?: number | null
  net_income_prior_year?: number | null
  net_margin_percent?: number | null
  ebitda?: number | null
  roe_percent?: number | null
  roa_percent?: number | null
  [key: string]: unknown
}

export interface ValuationAssessment {
  shares_outstanding?: number | null
  eps?: number | null
  pe_ratio?: number | null
  price_to_book?: number | null
  ev_to_ebitda?: number | null
  dividend_yield_percent?: number | null
  payout_ratio_percent?: number | null
  verdict?: string
  rationale?: string
  [key: string]: unknown
}

/** Corps structuré partagé par ReportAnalysis et CompanyDocumentAnalysis (même schéma de sortie IA, voir class/ReportAnalysisService.php et class/CompanyDocumentAnalysisService.php). */
export interface StructuredAnalysisContent {
  executive_summary: string
  company_overview?: string | null
  key_financials?: KeyFinancials
  financial_analysis?: string | null
  growth_trends?: string | null
  cash_flow_analysis?: string | null
  swot?: { strengths: string[]; weaknesses: string[]; opportunities: string[]; threats: string[] }
  risks?: { category: string; description: string }[]
  governance_and_audit?: string | null
  outlook_guidance?: string | null
  market_context_note?: string | null
  technical_reading?: string | null
  valuation_assessment?: ValuationAssessment
  investment_thesis?: { bull_case: string; bear_case: string; key_watch_points: string[] }
  data_quality_note?: string | null
  glossary?: { term: string; explanation: string }[]
}

export interface ReportAnalysis {
  id: number
  report: { id: number; title: string; report_type: string; publish_date: string | null }
  company: { id: number; symbol: string; name: string }
  provider: string
  model: string
  market_context_date: string | null
  status: 'success' | 'failed'
  error_message: string | null
  rating: number | null
  notes: string | null
  analysis: StructuredAnalysisContent | null
  chart_data: { price_history: OhlcPoint[] }
  disclaimer: string
  cached: boolean
  created_at: string | null
  updated_at: string | null
}

/** Analyse IA d'un document complémentaire (api_company_document_analysis.php) — même forme que ReportAnalysis, source 'document' au lieu de 'report'. */
export interface CompanyDocumentAnalysis {
  id: number
  document: { id: number; title: string; uploaded_at: string | null }
  company: { id: number; symbol: string; name: string }
  provider: string
  model: string
  market_context_date: string | null
  status: 'success' | 'failed'
  error_message: string | null
  rating: number | null
  notes: string | null
  analysis: StructuredAnalysisContent | null
  chart_data: { price_history: OhlcPoint[] }
  disclaimer: string
  cached: boolean
  created_at: string | null
  updated_at: string | null
}

export interface ComparisonResult {
  id: number
  company_ids: number[]
  report_ids: number[]
  start_date: string
  end_date: string
  report_type: string | null
  provider: string
  model: string
  status: 'success' | 'failed'
  error_message: string | null
  rating: number | null
  notes: string | null
  analysis: {
    comparative_summary: string
    trend_analysis?: { company_symbol: string; company_name: string; narrative: string; revenue_trend_percent: number | null; net_income_trend_percent: number | null }[]
    cross_company_ranking?: string | null
    price_correlation_note?: string
    risks_evolution?: string
    decision_support_notes?: { company_symbol: string; bull_case: string; bear_case: string; key_watch_points: string[] }[]
  } | null
  companies: { id: number; symbol: string; name: string }[]
  chart_data: {
    price_series: { company_id: number; symbol: string; data: OhlcPoint[] }[]
    financials_series: { company_id: number; symbol: string; data: { report_id: number; publish_date: string; report_type: string; revenue: number | null; net_income: number | null; net_margin_percent: number | null; roe_percent: number | null }[] }[]
  } | null
  disclaimer: string
  cached: boolean
  created_at: string | null
}

export interface BulletinSummary {
  id: number
  publish_date: string
  title: string
  file_url: string
  file_size: number | null
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  analyses_count: number
  analyzed_models: string[]
}

export interface BulletinDetail {
  id: number
  publish_date: string
  title: string
  file_url: string
  file_size: number | null
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
  extracted_text: string | null
  char_count: number | null
  formatted_markdown: string | null
  markdown_status: 'processing' | 'success' | 'failed' | null
  markdown_error: string | null
}

export interface BulletinStats {
  total: number
  downloaded: number
  extracted: number
  errors: number
  pending: number
  oldest_bulletin: string | null
  newest_bulletin: string | null
}

export interface BulletinLookupResult {
  found: boolean
  already_known: boolean
  bulletin: { id: number; title: string; publish_date: string } | null
}

export interface BulletinProcessResult {
  id: number
  publish_date: string
  title: string
  status: 'success' | 'failed'
  text_extracted: boolean
  extraction_method: string | null
  extraction_error: string | null
}

export interface BulletinDiscoverResult {
  total_on_site: number
  new_count: number
  new_bulletins: { id: number; title: string; publish_date: string }[]
}

export interface BulletinAnalysis {
  bulletin: { id: number; title: string; publish_date: string }
  provider: string
  model: string
  status: 'success' | 'failed'
  error_message: string | null
  analysis: {
    session_summary: string
    notable_movements: string
    sector_trends: string | null
    anomalies_or_alerts: string | null
    sentiment: { verdict: 'haussier' | 'baissier' | 'neutre' | 'mixte'; rationale: string }
    key_figures: {
      total_volume: number | null
      total_turnover: number | null
      advancers_count: number | null
      decliners_count: number | null
      unchanged_count: number | null
    }
    glossary: { term: string; explanation: string }[]
  } | null
  disclaimer: string
  cached: boolean
  created_at: string | null
  updated_at: string | null
}

/**
 * Statistiques agrégées des analyses IA déjà réalisées sur les bulletins
 * (api_bulletin_analysis.php, action 'stats') — portée marché entier, pas
 * une entreprise en particulier.
 */
export interface BulletinAnalysisStats {
  total_bulletins: number
  analyzed_bulletins: number
  pending_bulletins: number
  sentiment_distribution: { sentiment: string; count: number }[]
  market_trend: {
    bulletin_id: number
    publish_date: string | null
    sentiment: 'haussier' | 'baissier' | 'neutre' | 'mixte' | null
    total_volume: number | null
    total_turnover: number | null
    advancers_count: number | null
    decliners_count: number | null
    unchanged_count: number | null
  }[]
  start_date: string | null
  end_date: string | null
}

export interface BulletinComparisonResult {
  bulletin_ids: number[]
  provider: string
  model: string
  status: 'success' | 'failed'
  error_message: string | null
  analysis: {
    period_overview: string
    trend_by_index: string
    recurring_movers: string
    volume_turnover_trend: string
    sentiment_evolution: string
    key_takeaways: string[]
    glossary: { term: string; explanation: string }[]
  } | null
  bulletins: { id: number; title: string; publish_date: string }[]
  chart_data: {
    index_series: { code: string; name: string; data: { date: string; close_value: number | string; variation_percent: number | string | null }[] }[]
    key_figures_series: {
      bulletin_id: number
      publish_date: string
      total_volume: number | null
      total_turnover: number | null
      advancers_count: number | null
      decliners_count: number | null
      unchanged_count: number | null
    }[]
  } | null
  skipped_bulletins: { bulletin_id: number; reason: string }[]
  disclaimer: string
  cached: boolean
}

/**
 * Une opération sur titres extraite par IA d'un bulletin (api_bulletin_corporate_actions.php).
 * `company_id` peut être null si le nom mentionné dans le bulletin n'a pas
 * pu être rapproché avec confiance suffisante — dans ce cas se fier à
 * `company_name_raw` (texte brut du bulletin).
 */
export interface CorporateAction {
  id: number
  bulletin_id: number
  company_id: number | null
  company_symbol: string | null
  company_name: string | null
  company_name_raw: string
  match_confidence: 'exact' | 'fuzzy' | null
  action_type: 'dividende' | 'augmentation_capital' | 'admission' | 'assemblee_generale' | 'autre'
  event_date: string | null
  amount: number | string | null
  currency: string
  description: string | null
  source_section: string | null
  bulletin_publish_date?: string
  bulletin_title?: string
}

/** Bulletin dont le texte est disponible mais pas encore extrait pour les opérations sur titres. */
export interface PendingCorporateActionsBulletin {
  id: number
  title: string
  publish_date: string
}

/** api_bulletin_corporate_actions.php, action 'list'. */
export interface CorporateActionsListResult {
  actions: CorporateAction[]
  count: number
  pending_bulletins: PendingCorporateActionsBulletin[]
  pending_count: number
}

/** api_bulletin_corporate_actions.php, action 'extract'/'get'. */
export interface CorporateActionsExtractResult {
  bulletin: { id: number; title: string; publish_date: string }
  status: 'success' | 'error' | null
  error_message: string | null
  provider: string | null
  model: string | null
  actions: CorporateAction[]
  cached: boolean
  updated_at: string | null
}

/** Une ligne du tableau "par valeur" d'un BOC : PER et rendement net officiels BRVM pour une séance. */
export interface StockMetric {
  id: number
  bulletin_id: number
  publish_date: string
  company_id: number | null
  company_symbol: string | null
  company_name: string | null
  symbol_raw: string
  company_name_raw: string | null
  close_price: number | string | null
  per: number | string | null
  yield_net_percent: number | string | null
  bulletin_title?: string
}

/** Bulletin dont le texte est disponible mais pas encore extrait pour les métriques par valeur. */
export interface PendingStockMetricsBulletin {
  id: number
  title: string
  publish_date: string
}

/** Bulletin déjà extrait pour les métriques par valeur (pour un sélecteur). */
export interface ExtractedStockMetricsBulletin {
  id: number
  title: string
  publish_date: string
}

/** api_bulletin_stock_metrics.php, action 'list'. */
export interface StockMetricsListResult {
  metrics: StockMetric[]
  count: number
  bulletins: ExtractedStockMetricsBulletin[]
  pending_bulletins: PendingStockMetricsBulletin[]
  pending_count: number
}

/** api_bulletin_stock_metrics.php, action 'extract'/'get'. */
export interface StockMetricsExtractResult {
  bulletin: { id: number; title: string; publish_date: string }
  status: 'success' | 'error' | null
  error_message: string | null
  provider: string | null
  model: string | null
  metrics: StockMetric[]
  cached: boolean
  updated_at: string | null
}

export type BondCategory =
  | 'sovereign'
  | 'financial_institution'
  | 'corporate'
  | 'gss_financial'
  | 'gss_corporate'
  | 'fctc_public'
  | 'fctc_financial'
  | 'fctc_corporate'
  | 'fctc_gss_corporate'
  | 'sukuk'
  | 'convertible'

/** Une ligne obligataire d'un BOC : cours, coupon couru, périodicité, échéance (api_bulletin_bond_metrics.php). */
export interface BondMetric {
  id: number
  bulletin_id: number
  publish_date: string
  symbol: string
  title: string | null
  category: BondCategory
  nominal_value: number | string | null
  previous_price: number | string | null
  day_price: number | string | null
  day_price_status: 'NC' | 'SP' | null
  reference_price: number | string | null
  volume: number | string | null
  value_traded: number | string | null
  accrued_coupon: number | string | null
  period_type: 'A' | 'S' | 'T' | null
  net_amount: number | string | null
  maturity_date: string | null
  amortization_type: string | null
  bulletin_title?: string
}

/** Bulletin dont le texte est disponible mais pas encore extrait pour le marché obligataire. */
export interface PendingBondMetricsBulletin {
  id: number
  title: string
  publish_date: string
}

/** Bulletin déjà extrait pour le marché obligataire (pour un sélecteur). */
export interface ExtractedBondMetricsBulletin {
  id: number
  title: string
  publish_date: string
}

/** api_bulletin_bond_metrics.php, action 'list'. */
export interface BondMetricsListResult {
  bonds: BondMetric[]
  count: number
  bulletins: ExtractedBondMetricsBulletin[]
  pending_bulletins: PendingBondMetricsBulletin[]
  pending_count: number
}

/** api_bulletin_bond_metrics.php, action 'extract'/'get'. */
export interface BondMetricsExtractResult {
  bulletin: { id: number; title: string; publish_date: string }
  status: 'success' | 'error' | null
  error_message: string | null
  provider: string | null
  model: string | null
  bonds: BondMetric[]
  cached: boolean
  updated_at: string | null
}

/** api_bulletin_bond_metrics.php, action 'symbols'. */
export interface BondSymbolOption {
  symbol: string
  title: string | null
  category: BondCategory
}

export interface CombinedAnalysisResult {
  id: number
  report_ids: number[]
  bulletin_ids: number[]
  provider: string
  model: string
  status: 'success' | 'failed'
  error_message: string | null
  rating: number | null
  notes: string | null
  analysis: {
    combined_overview: string
    company_performance_notes: { company_symbol: string; company_name: string; narrative: string }[]
    market_context_summary: string
    correlation_analysis: string
    timeline_narrative: string
    decision_support_notes: { company_symbol: string; bull_case: string; bear_case: string; key_watch_points: string[] }[]
    key_takeaways: string[]
    glossary: { term: string; explanation: string }[]
  } | null
  companies: { id: number; symbol: string; name: string }[]
  reports: { id: number; title: string; publish_date: string | null }[]
  bulletins: { id: number; title: string; publish_date: string }[]
  chart_data: {
    price_series: { company_id: number; symbol: string; data: OhlcPoint[] }[]
    index_series: { code: string; name: string; data: { date: string; close_value: number | string; variation_percent: number | string | null }[] }[]
  } | null
  skipped_reports: { report_id: number; reason: string }[]
  skipped_bulletins: { bulletin_id: number; reason: string }[]
  disclaimer: string
  cached: boolean
  created_at: string | null
}

/**
 * Un tour de la conversation avec l'assistant IA du tableau de bord
 * entreprise (api_company_chat.php) — 'sources' n'est renseigné que pour
 * role='assistant' quand le fournisseur IA a effectué une recherche
 * internet (voir class/AiChatClientInterface.php côté backend).
 */
export interface CompanyChatMessage {
  id: number
  company_id: number
  role: 'user' | 'assistant'
  content: string
  provider: 'gemini' | 'anthropic' | 'grok' | null
  model: string | null
  sources: { title: string | null; url: string }[]
  created_at: string
}

// ---------------------------------------------------------------------------
// Carnet d'ordres & liquidité (api_order_book.php — voir TODO_CARNET_ORDRES.md)
// Convention d'étiquetage : 🟦 observé (lu à la source), 🟨 calculé
// (arithmétique exacte), 🟧 estimé (hypothèse explicite) — le backend
// renvoie ces natures, le frontend DOIT les afficher.
// ---------------------------------------------------------------------------

/** Photographie du carnet fin de séance (Bulletin Officiel de la Cote). */
export interface OrderBookSnapshotRow {
  id: number
  company_id: number
  snapshot_datetime: string
  snapshot_date: string
  source: string
  bulletin_id: number | null
  best_bid_price: string | null
  best_ask_price: string | null
  bid_at_market: number
  ask_at_market: number
  bid_residual_qty: number | null
  ask_residual_qty: number | null
  reference_price: string | null
  spread_abs: string | null
  spread_percent: string | null
  imbalance_ratio: string | null
  delta_bid_qty: number | null
  delta_ask_qty: number | null
  executed_volume_day: number | null
  reading: string | null
}

export interface OrderBookSnapshotsResult {
  snapshots: OrderBookSnapshotRow[]
  source: string
}

/** Une séance agrégée pour tout le marché (api_order_book.php, action 'market_pressure'). */
export interface MarketPressureDay {
  snapshot_date: string
  bulletin_id: number
  bulletin_title: string | null
  companies_total: number
  companies_no_book: number
  total_bid_qty: number | string
  total_ask_qty: number | string
  companies_buyer: number
  companies_seller: number
  net_qty: number
  imbalance_ratio: number | null
  dominant: 'acheteur' | 'vendeur' | 'equilibre'
}

/** Bulletin dont le carnet d'ordres n'est pas encore extrait. */
export interface PendingOrderBookBulletin {
  id: number
  title: string
  publish_date: string
}

/** api_order_book.php, action 'market_pressure'. */
export interface MarketPressureResult {
  days: MarketPressureDay[]
  pending_bulletins: PendingOrderBookBulletin[]
  pending_count: number
  nature: Record<string, string[]>
  note: string
}

/**
 * Statistiques du marché (tableau « Statistiques du marché » du BOC) pour un
 * bulletin — Actions et Obligations, capitalisation, volume, valeur et
 * compteurs de titres transigés/en hausse/en baisse/inchangés
 * (api_bulletin_market_stats.php).
 */
export interface MarketStatsDay {
  id: number
  bulletin_id: number
  publish_date: string
  actions_volume: number | string | null
  actions_volume_change_percent: number | string | null
  actions_value_traded: number | string | null
  actions_value_change_percent: number | string | null
  actions_capitalization: number | string | null
  actions_capitalization_change_percent: number | string | null
  actions_titles_traded: number | string | null
  actions_titles_traded_change_percent: number | string | null
  actions_titles_up: number | string | null
  actions_titles_up_change_percent: number | string | null
  actions_titles_down: number | string | null
  actions_titles_down_change_percent: number | string | null
  actions_titles_unchanged: number | string | null
  actions_titles_unchanged_change_percent: number | string | null
  obligations_capitalization: number | string | null
  obligations_capitalization_change_percent: number | string | null
  obligations_volume: number | string | null
  obligations_volume_change_percent: number | string | null
  obligations_value_traded: number | string | null
  obligations_value_change_percent: number | string | null
  obligations_titles_traded: number | string | null
  obligations_titles_traded_change_percent: number | string | null
  obligations_titles_up: number | string | null
  obligations_titles_up_change_percent: number | string | null
  obligations_titles_down: number | string | null
  obligations_titles_down_change_percent: number | string | null
  obligations_titles_unchanged: number | string | null
  obligations_titles_unchanged_change_percent: number | string | null
  /** Tableau « Indicateurs du marché » (BRVM COMPOSITE) — un seul niveau chacun, pas de % d'évolution. */
  per_moyen_marche: number | string | null
  taux_rendement_moyen: number | string | null
  taux_rentabilite_moyen: number | string | null
  nombre_societes_cotees: number | string | null
  nombre_lignes_obligataires: number | string | null
  volume_moyen_annuel_seance: number | string | null
  valeur_moyenne_annuelle_seance: number | string | null
  ratio_moyen_liquidite: number | string | null
  ratio_moyen_satisfaction: number | string | null
  ratio_moyen_tendance: number | string | null
  ratio_moyen_couverture: number | string | null
  taux_rotation_moyen: number | string | null
  prime_risque_marche: number | string | null
  nombre_sgi_participantes: number | string | null
  bulletin_title: string
}

/** api_bulletin_market_stats.php, action 'list'. */
export interface MarketStatsListResult {
  days: MarketStatsDay[]
  pending_bulletins: PendingOrderBookBulletin[]
  pending_count: number
}

/** Intervalle d'exécution intraday (delta du volume cumulé brvm.org). */
export interface ExecutionIntervalRow {
  trading_date: string
  interval_start: string
  interval_end: string
  price_start: string | number | null
  price_end: string | number | null
  executed_volume: number
  executed_value: string | number | null
  price_direction: number
  pressure_side: 'achat' | 'vente' | null
  is_closing_auction: number
  live: number
}

export interface ExecutionFlowResult {
  intervals: ExecutionIntervalRow[]
  note: string
}

export interface PressureDayRow {
  trading_date: string
  total_volume: string
  buy_volume: string
  sell_volume: string
  neutral_volume: string
  total_value: string | null
  net_volume: number
  dominant: 'achat' | 'vente' | 'equilibre'
}

export interface PressureResult {
  days: PressureDayRow[]
  note: string
}

export interface HeatmapCell {
  trading_date: string
  slot: string
  executed_volume: string
  net_pressure: string
}

export interface HeatmapResult {
  cells: HeatmapCell[]
  slot_minutes: number
  note: string
}

export interface AbsorptionDayRow {
  trading_date: string
  offered_prev_close: number | null
  executed_volume: number | null
  absorption_rate_percent: number | null
  reading: string | null
}

export interface AbsorptionResult {
  days: AbsorptionDayRow[]
  note: string
}

export interface OrderBookTimelineEvent {
  datetime: string
  kind: 'execution' | 'cloture' | 'carnet'
  nature: string
  label: string
  value: number
}

export interface OrderBookTimelineResult {
  events: OrderBookTimelineEvent[]
}

export interface LiquiditySellEstimate {
  quantity: number
  median_daily_volume?: number
  active_days_basis?: number
  estimated_hours?: number | null
  estimated_sessions?: number | null
  last_bid_residual?: { date: string; qty: number } | null
  formula?: string
  estimate?: null
  reason?: string
}

export interface LiquidityScoreResult {
  score: number | null
  coverage_percent: number
  sub_scores: Record<string, number | null>
  weights: Record<string, number>
  details: Record<string, Record<string, number | string>>
  sell_estimate: LiquiditySellEstimate | null
  verdict: string
  disclaimer: string
}

export interface OrderBookAnomalyRow {
  date: string
  metric: string
  value: number
  unit: string
  average: number
  z_score: number
  direction: 'hausse' | 'baisse'
}

export interface OrderBookAnomaliesResult {
  anomalies: OrderBookAnomalyRow[]
  threshold: number
  note: string
}

/** Données réelles autour du dernier fixing de clôture (action fixing_preview). */
export interface FixingPreviewResult {
  last_fixing: {
    trading_date: string
    fixing_volume: number
    fixing_price: number | null
    day_volume: number | null
    fixing_share_percent: number | null
    coverage_caveat: boolean
  } | null
  residual_book: {
    snapshot_date: string
    best_bid_price: string | null
    best_ask_price: string | null
    bid_at_market: number
    ask_at_market: number
    bid_residual_qty: number | null
    ask_residual_qty: number | null
    reference_price: string | null
    spread_percent: string | null
    imbalance_ratio: string | null
  } | null
  same_date: boolean
  next_session: {
    reference_price: string | null
    spread_percent: string | null
    imbalance_ratio: string | null
    immediate_sell_capacity: { qty: number; price: string | null; at_market: number } | null
    immediate_buy_capacity: { qty: number; price: string | null; at_market: number } | null
  } | null
  note: string
}

/** Comparateur de liquidité inter-entreprises (action compare). */
export interface LiquidityCompareCompany {
  company_id: number
  symbol: string
  name: string
  score: number | null
  coverage_percent: number
  sub_scores: Record<string, number | null>
}

export interface LiquidityCompareSeriesDay {
  date: string
  executed_volume: number | null
  buy_volume: number | null
  sell_volume: number | null
  net_pressure: number | null
  /** Pression nette normalisée -100..+100 : comparable entre titres de tailles différentes. */
  net_pressure_percent: number | null
  spread_percent: number | null
  imbalance_ratio: number | null
  bid_residual_qty: number | null
  ask_residual_qty: number | null
}

export interface LiquidityCompareResult {
  companies: LiquidityCompareCompany[]
  series: { company_id: number; days: LiquidityCompareSeriesDay[] }[]
  weights: Record<string, number>
  note: string
}

/** Classement marché sur les dimensions du moteur de liquidité (action ranking). */
export interface LiquidityRankingRow {
  company_id: number
  symbol: string
  name: string
  liquidity_score: number | null
  coverage_percent: number
  sub_scores: Record<string, number | null>
  executed_volume: number
  executed_value: number
  active_days: number
  buy_volume: number
  sell_volume: number
  net_pressure: number
  sell_pressure_percent: number | null
  buy_pressure_percent: number | null
  avg_ask_qty: number | null
  avg_bid_qty: number | null
  avg_spread_percent: number | null
  avg_imbalance: number | null
  last_book_date: string | null
  last_bid_qty: number | null
  last_ask_qty: number | null
  /** Volume ÉCHANGÉ lors de la dernière séance cotée (transactions conclues). */
  last_session_volume: number | null
  last_session_date: string | null
}

export interface LiquidityRankingResult {
  rows: LiquidityRankingRow[]
  weights: Record<string, number>
  period: { start_date: string; end_date: string }
  note: string
}

// ---------------------------------------------------------------------------
// Dividendes (api_dividends.php) et volatilité (api_volatility.php)
// ---------------------------------------------------------------------------

export interface DividendCoverage {
  distinct_payments: number
  companies: number
  first_date: string | null
  last_date: string | null
  bulletins_processed: number
}

export interface DividendRankingRow {
  company_id: number
  symbol: string
  name: string
  total_amount: number
  payments: number
  last_amount: number | null
  last_date: string | null
  first_date: string | null
  last_price: number | null
  price_date: string | null
  yield_percent: number | null
  total_yield_percent: number | null
}

export interface DividendRankingResult {
  rows: DividendRankingRow[]
  without_dividend: { company_id: number; symbol: string; name: string }[]
  months: number
  coverage: DividendCoverage
  note: string
}

export interface DividendCalendarEntry {
  company_id: number
  symbol: string
  name: string
  event_date: string
  amount: number
  currency: string
  description: string | null
  days_from_today: number
}

export interface DividendCalendarResult {
  upcoming: DividendCalendarEntry[]
  past: DividendCalendarEntry[]
  monthly: { month: string; total_amount: number; payments: number }[]
  coverage: DividendCoverage
  note: string
}

export interface DividendForecast {
  company_id: number
  symbol: string
  name: string
  estimated_date: string
  window_start: string
  window_end: string
  days_from_today: number
  status: 'annonce' | 'attendu_bientot' | 'a_venir' | 'en_retard'
  confidence: 'regulier' | 'modere' | 'faible'
  years_count: number
  payments_count: number
  spread_days: number
  last_date: string
  last_amount: number
  avg_amount: number
  last_price: number | null
  estimated_yield_percent: number | null
  announced_amount: number | null
  history: { event_date: string; amount: number; description: string | null }[]
}

export interface DividendForecastResult {
  as_of: string
  forecasts: DividendForecast[]
  coverage: DividendCoverage
}

export interface VolatilityRow {
  company_id: number
  symbol: string
  name: string
  trading_days: number
  returns_count: number
  low_confidence: boolean
  daily_volatility_percent: number | null
  annualized_volatility_percent: number | null
  avg_amplitude_percent: number | null
  max_drawdown_percent: number | null
  max_drawdown_peak_date: string | null
  max_drawdown_trough_date: string | null
  net_return_percent: number | null
}

export interface VolatilityRankingResult {
  rows: VolatilityRow[]
  skipped: { symbol: string; name: string; trading_days: number }[]
  period: { start_date: string; end_date: string }
  min_reliable_returns: number
  note: string
}

export interface VolatilitySeriesPoint {
  date: string
  close: number
  rolling_volatility_percent: number | null
  drawdown_percent: number | null
}

export interface VolatilitySeriesResult {
  series: {
    company_id: number
    symbol: string
    name: string
    returns_count: number
    low_confidence: boolean
    window_reached: boolean
    points: VolatilitySeriesPoint[]
  }[]
  window: number
  min_reliable_returns: number
  note: string
}

export interface RiskReturnPoint {
  company_id: number
  symbol: string
  name: string
  volatility_percent: number
  return_percent: number | null
  max_drawdown_percent: number | null
  returns_count: number
  low_confidence: boolean
  return_per_risk: number | null
}

export interface RiskReturnResult {
  points: RiskReturnPoint[]
  skipped: { symbol: string; trading_days: number }[]
  period: { start_date: string; end_date: string }
  min_reliable_returns: number
  note: string
}

export interface VolatilityDistributionResult {
  symbol?: string
  name?: string
  bins: { from: number; to: number; count: number }[]
  returns_count: number
  low_confidence: boolean
  var_percent: number | null
  cvar_percent: number | null
  confidence?: number
  worst_day: { date: string; variation_percent: number } | null
  best_day: { date: string; variation_percent: number } | null
  note: string
}

/** Comparaison des dividendes entre entreprises (api_dividends.php, action compare). */
export interface DividendComparePayment {
  event_date: string
  amount: number
  yield_percent: number | null
  description: string | null
}

export interface DividendCompareCompany {
  company_id: number
  symbol: string
  name: string
  last_price: number | null
  price_date: string | null
  payments: DividendComparePayment[]
  payments_count: number
  total_amount: number
  last_amount: number | null
  last_date: string | null
  yield_percent: number | null
  total_yield_percent: number | null
}

export interface DividendCompareResult {
  companies: DividendCompareCompany[]
  months: number
  coverage: DividendCoverage
  note: string
}

/** Simulateur de file d'attente et de stratégie de vente (api_order_book.php, action sell_simulation). */
export interface SellSimulationResult {
  company: { company_id: number; symbol: string; name: string }
  quantity: number
  group_quantity: number
  book: {
    snapshot_date: string
    best_bid_price: number | null
    best_ask_price: number | null
    bid_residual_qty: number | null
    ask_residual_qty: number | null
    reference_price: number | null
    spread_percent: number | null
    bid_at_market: number
    ask_at_market: number
  } | null
  tick_size: number | null
  median_daily_volume: number | null
  active_days_basis: number
  queue_position: {
    status: 'premier' | 'derriere' | 'inconnu'
    ahead_of_me: number | null
    sessions_to_reach_front: number | null
    buyers_waiting: number | null
  }
  scenarios: {
    immediate: {
      price: number
      served_immediately: number | null
      remaining_after: number | null
      cost_per_share: number | null
      total_cost: number | null
      cost_percent: number | null
      queue_ahead: number
    } | null
    queue: {
      price: number
      queue_ahead: number | null
      sessions_to_reach_front: number | null
      sessions_to_complete: number | null
      cost_per_share: number
      total_cost: number
    } | null
    undercut: {
      price: number
      jumped_ahead_of: number | null
      cost_per_share: number
      total_cost: number
      cost_percent: number
      still_above_bid: boolean | null
      sessions_to_complete: number | null
    } | null
  }
  daily_limit: { percent: number; floor_price: number | null; max_undercut_per_share: number | null }
  group_impact: {
    total_to_sell: number
    median_daily_volume: number
    days_of_volume: number
    percent_of_daily_volume: number
    level: 'faible' | 'modere' | 'eleve' | 'critique'
    my_share_percent: number | null
  } | null
  stagger: {
    tranche_per_session: number
    sessions_needed: number
    group_sessions_needed: number
    basis_percent_of_daily_volume: number
  } | null
  limits: string[]
}

/** Performance nette des positions achetées (api_portfolio.php, action 'performance'). */
export interface PortfolioNetPerformance {
  positions: {
    company_id: number
    symbol: string
    name: string
    quantity: number
    purchase_date: string | null
    purchase_price: number
    close_price: number
    invested: number
    net_value: number
    dividends: number
    fees: number
    tax: number
    net_gain: number
    net_return_percent: number
    price_return_percent: number
    break_even_price: number
    index_return_percent: number | null
  }[]
  totals: {
    invested: number
    net_value: number
    dividends: number
    fees: number
    tax: number
    net_gain: number
    net_return_percent: number | null
  }
  benchmark: { portfolio_return_percent: number; index_return_percent: number; invested: number } | null
  assumptions: { fee_percent: number; capital_gain_tax_percent: number }
}

/** api_data_reliability.php — champ corrigeable d'une alerte. */
export interface ReliabilityField {
  name: string
  label: string
  type: 'number' | 'date' | 'text' | 'company'
  current: number | string | null
  suggested: number | string | null
}

export type ReliabilitySeverity = 'erreur' | 'alerte' | 'info'

export interface ReliabilityIssue {
  key: string
  fingerprint: string
  check: string
  domain: string
  severity: ReliabilitySeverity
  title: string
  detail: string
  company_id: number | null
  symbol: string | null
  date: string | null
  report: { id: number; title: string; file_url: string | null; provider: string | null } | null
  fields: ReliabilityField[]
  confidence: 'haute' | 'moyenne' | null
  /** Une valeur est proposée pour chaque champ : applicable sans saisie. */
  auto: boolean
  /** Traitement à lancer (téléchargement, extraction) quand il n'y a pas de valeur à saisir. */
  action: { endpoint: string; action: string; params: Record<string, unknown>; label: string } | null
  link: { to: string; label: string } | null
  /** Documents cités par l'alerte, chacun avec son bouton d'ouverture. */
  documents: { kind: 'report' | 'bulletin'; id: number; title: string; file_url: string | null }[]
  ignored: boolean
  note: string | null
}

export interface ReliabilityScan {
  domains: { id: string; label: string; checked: number; faulty: number; reliable_percent: number | null }[]
  issues: ReliabilityIssue[]
}

export interface ReliabilityCorrection {
  id: number
  title: string
  summary: { label: string; before: number | string | null; after: number | string | null }[]
  note: string | null
  username: string | null
  created_at: string
  reverted_at: string | null
}

export interface MarketFactor {
  code: string
  name: string
  category: 'matiere_premiere' | 'change' | 'taux'
  unit: string
  frequency: 'quotidien' | 'mensuel' | 'decision'
  source_name: string
  description: string | null
  last_value: number | null
  last_date: string | null
  last_synced_at: string | null
  change_1m_percent: number | null
  change_3m_percent: number | null
  change_12m_percent: number | null
  change_3m_xof_percent: number | null
  change_12m_xof_percent: number | null
  series: { month: string; value: number; value_xof: number | null }[]
  decisions: { date: string; value: number }[]
  news_count: number
}

export interface FactorCorrelation {
  r: number
  n: number
  significant: boolean
}

export type FactorPressure = 'favorable' | 'defavorable' | 'neutre' | 'a_surveiller' | 'inconnu'

export interface FactorExposure {
  company_id: number
  symbol: string
  company_name: string
  factor_code: string
  factor_name: string
  role: 'revenu' | 'cout' | 'economie'
  direction: -1 | 0 | 1
  rationale: string
  change_3m_percent: number | null
  change_12m_percent: number | null
  pressure: FactorPressure
  correlation: FactorCorrelation | null
  best_lag: number | null
  best_correlation: FactorCorrelation | null
  company_news_count: number
  factor_news_count: number
}

export interface MarketNewsItem {
  id: number
  source: string
  title: string
  url: string
  published_at: string | null
  symbols: string[]
  factors: string[]
  /** Relevé du texte de l'article : 'ok' = une copie est enregistrée, 'echec' = abandonné (page disparue ou illisible). */
  content_status?: 'en_attente' | 'ok' | 'echec'
  has_content?: boolean
  content_chars?: number | null
  /** Article réservé aux abonnés : seul l'extrait public a pu être enregistré. */
  is_partial?: boolean
  content_stored_at?: string | null
  /** Texte saisi ou corrigé à la main : un nouveau relevé automatique ne l'écrase pas sans confirmation. */
  is_manual?: boolean
  content_updated_at?: string | null
  /** Présent avec with_content ou l'action 'article'. */
  content?: string | null
  content_error?: string | null
}

export interface MarketFactorsOverview {
  factors: MarketFactor[]
  exposures: FactorExposure[]
}

export interface CompanyMarketFactorsData {
  exposures: FactorExposure[]
  news: MarketNewsItem[]
}

/** Facteur qui pèse sur tout un secteur d'activité (api_market_factors.php, action 'sector'). */
export interface SectorFactor extends MarketFactor {
  role: FactorExposure['role']
  direction: -1 | 0 | 1
  rationale: string
  /** Taux fixés par décision : mouvement en points sur trois mois (0 = inchangé, null = inconnu). */
  change_3m_points: number | null
  pressure: FactorPressure
}

export interface CompanySectorFactorsData {
  company: { company_id: number; symbol: string; name: string }
  /** null : la société n'est rangée dans aucun secteur. */
  sector: { id: number; name: string } | null
  factors: SectorFactor[]
  /** Sociétés cotées du même secteur, celle-ci comprise. */
  peers: { company_id: number; symbol: string; name: string }[]
  /** Expositions propres à chaque société du secteur (matières premières vendues ou achetées). */
  exposures: FactorExposure[]
  /** Presse du secteur : articles sur l'une de ses sociétés ou sur l'un de ses facteurs. */
  news: MarketNewsItem[]
}

export type MarketFactorsRefresh = Record<string, { ok: boolean; count: number; message: string }>

export interface FactorSeriesStats {
  months: number
  first_month: string
  last_month: string
  last: number
  mean: number
  min: { value: number; month: string }
  max: { value: number; month: string }
  percentile: number
  change_percent: number | null
  volatility_percent: number | null
  best_month: { month: string; percent: number } | null
  worst_month: { month: string; percent: number } | null
  max_drawdown: { percent: number; peak_month: string; trough_month: string } | null
}

export interface MarketFactorHistory {
  factor: Pick<MarketFactor, 'code' | 'name' | 'category' | 'unit' | 'frequency' | 'source_name'>
  decisions: { date: string; value: number }[]
  news_by_month: { month: string; count: number }[]
  series: { month: string; value: number | null; value_xof: number | null; stock: number | null; factor_index: number | null; stock_index: number | null }[]
  stats: FactorSeriesStats | null
  stats_unit: string
  company: {
    company_id: number
    symbol: string
    name: string
    stats: FactorSeriesStats | null
    lags: Record<string, FactorCorrelation | null>
    best_lag: number | null
  } | null
}

// ---------------------------------------------------------------------------
// Historique des analyses externes (api_company_external_analyses.php)
// ---------------------------------------------------------------------------

/** Fiche d'une analyse faite hors de l'application, sans ses contenus (action 'list'). */
export interface ExternalAnalysisSummary {
  id: number
  /** null : l'analyse porte sur toute la cote (voir scope). */
  company_id: number | null
  /** Écran d'où vient l'analyse : une entreprise, ou l'écran Classements. */
  scope: 'entreprise' | 'classements'
  title: string
  analysis_date: string
  /** Qui a produit l'analyse : nom de l'IA, du modèle ou de l'analyste. */
  source: string | null
  period_start: string | null
  period_end: string | null
  summary: string | null
  has_html: boolean
  html_size: number
  has_markdown: boolean
  markdown_size: number
  has_pdf: boolean
  pdf_original_name: string | null
  pdf_size: number | null
  created_at: string
  updated_at: string
  /** Présent seulement avec with_content (export du dossier complet). */
  markdown_content?: string | null
}

/** Fiche complète (actions 'get', 'save', 'upload_pdf', 'remove_pdf'). */
export interface ExternalAnalysis extends ExternalAnalysisSummary {
  html_content: string | null
  markdown_content: string | null
}

/** Étiquette d'entreprise (api_company_tags.php). Les étiquettes du catalogue ont un guide d'étude, retrouvé par leur code. */
export interface CompanyTag {
  id: number
  code: string
  label: string
  family: 'profil' | 'metier' | 'bourse' | 'perso'
  description: string | null
  is_system: boolean
  company_count: number
  /** Règle qui pose et retire l'étiquette toute seule, chaque jour ; null = étiquette purement manuelle. */
  auto_rule?: string | null
}

export interface CompanyTagLink {
  company_id: number
  symbol: string
  company_name: string
  tag_id: number
  note: string | null
  /** auto : posée par une règle, suit les données ; manuel : choisie par l'utilisateur, jamais modifiée par le recalcul. */
  source: 'auto' | 'manuel'
  created_at: string
}

export interface CompanyTagsOverview {
  tags: CompanyTag[]
  links: CompanyTagLink[]
  /** Étiquettes automatiques retirées à la main : le recalcul ne les repose pas. */
  exclusions?: { company_id: number; tag_id: number }[]
}
