import { CONFIDENCE, latestAnnual, VERDICTS } from './theoreticalValue'
import { callApi } from './apiClient'
import { dateOnly, fcfa, keyValues, num, numberOrNull, paragraph, pctText, percent, subtitle, table, text } from './dossierModel'
import type { DossierBlock, DossierSection, Value } from './dossierModel'
import { documentBlocks } from './dossierText'
import type {
  CompanyKeyFigures,
  AbsorptionResult,
  BacktestResult,
  Company,
  CompanyChatMessage,
  CompositeScoreRow,
  DividendRankingResult,
  ExecutionFlowResult,
  ExecutionIntervalRow,
  FixingPreviewResult,
  FundamentalsRow,
  IssuerAnnouncementDetail,
  IssuerAnnouncementRow,
  LimitStreaks,
  LiquidityExit,
  OrderBookAnomaliesResult,
  OrderBookSnapshotsResult,
  PerformanceRankingRow,
  PressureResult,
  ReportAnalysis,
  ReportDetail,
  ReportSummary,
  RiskAdjustedResult,
  ScreenerRow,
  ShareTurnover,
  ValuationHistory,
  ValuationModel,
  ValuationOverview,
  VolumeRankingRow,
} from './types'

/**
 * Suite du dossier d'entreprise : ce que montrent les AUTRES écrans de
 * l'application à propos de cette entreprise (Analyses BRVM, Statistiques,
 * Screener et classements, Fondamentaux, Backtesting, Carnet d'ordres,
 * États financiers, assistant IA) et le texte des documents publiés.
 *
 * Tout est lu ; rien n'est lancé : aucune analyse IA n'est déclenchée par
 * l'export, seules celles déjà enregistrées sont reprises.
 */

/** Réglages repris des écrans d'origine, pour que le dossier dise la même chose qu'eux. */
export const BACKTEST_DEFAULTS = { capital: 1_000_000, fee_percent: 1.2, participation_percent: 20 }
export const EXIT_DEFAULTS = { amount: 1_000_000, participation_percent: 20 }
/** Textes intégraux : aucun plafond, ni en nombre ni en longueur — le dossier est complet, quitte à être très gros. */
export const MAX_FULL_TEXTS = Number.POSITIVE_INFINITY
/** Requêtes de texte lancées en même temps : une entreprise peut avoir plus de cent rapports. */
const TEXT_BATCH = 6
const MAX_AI_ANALYSES = 5
const MAX_CORRELATION_PEERS = 8
/** Plafond de lignes des tableaux de détail dans le PDF : aucun, le PDF reprend tout comme le Markdown. */
const PDF_DETAIL_ROWS: number | undefined = undefined

interface DatedSeries<P> {
  company_id: number
  data: P[]
}
interface VolatilityRanking {
  rows: {
    company_id: number
    trading_days: number
    low_confidence: boolean
    daily_volatility_percent: number | null
    annualized_volatility_percent: number | null
    avg_amplitude_percent: number | null
    max_drawdown_percent: number | null
    max_drawdown_peak_date: string | null
    max_drawdown_trough_date: string | null
    net_return_percent: number | null
  }[]
}
interface VolatilityDistribution {
  bins: { from: number; to: number; count: number }[]
  returns_count: number
  low_confidence: boolean
  var_percent: number | null
  cvar_percent: number | null
  confidence: number
  worst_day: { date: string; variation_percent: number } | null
  best_day: { date: string; variation_percent: number } | null
  note?: string
}
interface OrderRanking {
  rows: {
    company_id: number
    liquidity_score: number | null
    coverage_percent: number | null
    executed_volume: Value
    executed_value: Value
    active_days: Value
    buy_pressure_percent: Value
    sell_pressure_percent: Value
    avg_spread_percent: Value
  }[]
}
interface Crossover {
  date: string
  pair: string
  type: string
  fast_value: Value
  slow_value: Value
}
interface Divergence {
  date: string
  type: string
  previous_date: string
  price: Value
  previous_price: Value
  rsi: Value
  previous_rsi: Value
}
interface SignalHistoryPoint {
  date: string
  close_price: Value
  score: number | null
  label: string
}
interface CorrelationResult {
  symbols: string[]
  matrix: Record<string, Record<string, number | null>>
  common_days: number
}
interface Statement {
  statement_type: string
  statement_label: string
  period_end_date: string
  period_type: string
  currency: string | null
  unit_multiplier: number
  is_active: boolean
  source_note: string | null
  values: Record<string, number | null>
  subtotals: Record<string, number | null>
  subtotal_labels: Record<string, string>
}
interface StatementSchema {
  key: string
  label: string
  sign_note?: string
  groups: { key: string; label: string; lines: { key: string; label: string }[] }[]
  subtotals: { key: string; label: string }[]
}
interface StatementsList {
  groups: { type: string; label: string; statements: Statement[] }[]
}
interface ReportStats {
  total_reports: number
  analyzed_reports: number
  pending_reports: number
  verdict_distribution: Record<string, number> | { verdict: string; count: number }[]
  financial_trend: {
    source_title: string
    publish_date: string | null
    revenue: number | null
    net_income: number | null
    net_margin_percent: number | null
    roe_percent: number | null
    pe_ratio: number | null
    verdict: string | null
  }[]
}

/** Ce que le dossier de base a déjà chargé et dont la suite a besoin. */
export interface ExtrasBase {
  screener?: ScreenerRow[]
  volumes?: VolumeRankingRow[]
  fundamentals?: FundamentalsRow[]
  reports?: ReportSummary[]
  announcements?: { announcements: IssuerAnnouncementRow[] }
}

/** Une clé absente = la requête a échoué (elle figure alors dans les avertissements). */
export interface ExtrasData {
  keyFigures?: CompanyKeyFigures[]
  valuationOverview?: ValuationOverview
  valuationHistory?: ValuationHistory
  limitStreaks?: LimitStreaks
  liquidityExit?: LiquidityExit
  performanceRanking?: PerformanceRankingRow[]
  volatilityRanking?: VolatilityRanking
  volatilityDistribution?: VolatilityDistribution
  composite?: CompositeScoreRow[]
  fundamentalsMarket?: FundamentalsRow[]
  dividendRanking?: DividendRankingResult
  orderRanking?: OrderRanking
  riskAdjusted?: RiskAdjustedResult[]
  shareTurnover?: ShareTurnover[]
  totalVariation?: DatedSeries<{ date: string; total_gain_percent: Value; total_loss_percent: Value; total_variation_percent: Value }>[]
  relativeStrength?: DatedSeries<{ date: string; company_variation_percent: Value; index_variation_percent: Value; relative_strength: Value }>[]
  liquidityHistory?: DatedSeries<{ date: string; avg_volume: Value; zero_volume_ratio: Value; window_trading_days: Value; liquidity: string | null }>[]
  correlation?: CorrelationResult | null
  crossovers?: Crossover[]
  divergences?: Divergence[]
  signalHistory?: SignalHistoryPoint[]
  backtestSignal?: BacktestResult
  backtestCross?: BacktestResult
  pressure?: PressureResult
  executionFlow?: ExecutionFlowResult
  snapshots?: OrderBookSnapshotsResult
  anomalies?: OrderBookAnomaliesResult
  absorption?: AbsorptionResult
  fixing?: FixingPreviewResult
  statements?: { list: StatementsList; schemas: StatementSchema[] }
  chat?: CompanyChatMessage[]
  reportAnalyses?: ReportAnalysis[]
  reportStats?: ReportStats
  valuationModel?: ValuationModel | null
  reportTexts?: ReportDetail[]
  announcementTexts?: IssuerAnnouncementDetail[]
}

export const EXTRAS_LABELS: Record<keyof ExtrasData, string> = {
  keyFigures: 'Chiffres clés du marché',
  valuationOverview: 'Analyses BRVM — valorisation',
  valuationHistory: 'Analyses BRVM — historique de valorisation',
  limitStreaks: 'Analyses BRVM — séries de variations limites',
  liquidityExit: 'Analyses BRVM — délai de sortie',
  performanceRanking: 'Classement des performances',
  volatilityRanking: 'Classement des volatilités',
  volatilityDistribution: 'Distribution des variations',
  composite: 'Score composite',
  fundamentalsMarket: 'Fondamentaux du marché',
  dividendRanking: 'Classement des dividendes',
  orderRanking: 'Classement de liquidité du carnet',
  riskAdjusted: 'Statistiques — rendement ajusté du risque',
  shareTurnover: 'Statistiques — rotation du capital',
  totalVariation: 'Statistiques — variation totale',
  relativeStrength: 'Statistiques — force relative',
  liquidityHistory: 'Statistiques — historique de liquidité',
  correlation: 'Statistiques — corrélation avec le secteur',
  crossovers: 'Croisements de moyennes mobiles',
  divergences: 'Divergences cours / RSI',
  signalHistory: 'Historique du signal technique',
  backtestSignal: 'Backtest — règle du signal',
  backtestCross: 'Backtest — croisement de moyennes',
  pressure: 'Carnet — pression acheteuse et vendeuse',
  executionFlow: 'Carnet — flux d’exécution',
  snapshots: 'Carnet — relevés du carnet',
  anomalies: 'Carnet — anomalies',
  absorption: 'Carnet — absorption',
  fixing: 'Carnet — préparation du fixing',
  statements: 'États financiers saisis',
  chat: 'Conversation avec l’assistant IA',
  reportAnalyses: 'Analyses IA des rapports',
  reportStats: 'Synthèse des analyses de rapports',
  valuationModel: 'Modèle de valorisation',
  reportTexts: 'Texte des rapports',
  announcementTexts: 'Texte des annonces',
}

/** Lance toutes les requêtes ; celles qui échouent deviennent des avertissements, jamais un échec global. */
export async function settleRequests<T extends object>(
  requests: { [K in keyof T]-?: () => Promise<T[K]> },
  labels: Record<keyof T, string>,
): Promise<{ data: Partial<T>; warnings: string[] }> {
  const keys = Object.keys(requests) as (keyof T)[]
  const settled = await Promise.allSettled(keys.map((key) => requests[key]()))
  const data: Partial<T> = {}
  const warnings: string[] = []
  settled.forEach((result, index) => {
    const key = keys[index]
    if (result.status === 'fulfilled') {
      data[key] = result.value
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
      warnings.push(`${labels[key]} : ${reason}`)
    }
  })
  return { data, warnings }
}

/** Ordre des textes intégraux : les documents de la période d'abord, puis les autres du plus récent au plus ancien. */
export function pickDocuments<D extends { id: number; publish_date: string | null }>(documents: D[], startDate: string, endDate: string): D[] {
  const sorted = [...documents].sort((a, b) => (b.publish_date ?? '').localeCompare(a.publish_date ?? ''))
  const inPeriod = sorted.filter((d) => d.publish_date !== null && d.publish_date.slice(0, 10) >= startDate && d.publish_date.slice(0, 10) <= endDate)
  const others = sorted.filter((d) => !inPeriod.includes(d))
  return [...inPeriod, ...others]
}

/** Charge une liste par petits paquets, pour ne pas lancer cent requêtes d'un coup. */
async function inBatches<I, O>(items: I[], load: (item: I) => Promise<O>): Promise<O[]> {
  const results: O[] = []
  for (let start = 0; start < items.length; start += TEXT_BATCH) results.push(...(await Promise.all(items.slice(start, start + TEXT_BATCH).map(load))))
  return results
}

export async function loadDossierExtras(company: Company, startDate: string, endDate: string, base: ExtrasBase): Promise<{ data: ExtrasData; warnings: string[] }> {
  const id = company.company_id
  const period = { start_date: startDate, end_date: endDate }
  const one = { company_ids: [id], ...period }
  const own = { company_id: id, ...period }

  const sectorId = base.screener?.find((r) => r.company_id === id)?.sector_id ?? null
  const peers = sectorId === null ? [] : (base.screener ?? []).filter((r) => r.sector_id === sectorId && r.company_id !== id).slice(0, MAX_CORRELATION_PEERS).map((r) => r.company_id)
  const latestFundamentals = latestAnnual(base.fundamentals ?? [])
  const reports = pickDocuments((base.reports ?? []).filter((r) => r.text_extracted), startDate, endDate)
  const announcements = pickDocuments((base.announcements?.announcements ?? []).filter((a) => Number(a.text_extracted) === 1), startDate, endDate)

  return settleRequests<ExtrasData>(
    {
      keyFigures: () => callApi('api_market_insights.php', 'key_figures', {}),
      valuationOverview: () => callApi('api_market_insights.php', 'valuation_overview', {}),
      valuationHistory: () => callApi('api_market_insights.php', 'valuation_history', { company_id: id }),
      limitStreaks: () => callApi('api_market_insights.php', 'limit_streaks', { sessions: 250 }),
      liquidityExit: () => callApi('api_market_insights.php', 'liquidity_exit', EXIT_DEFAULTS),
      performanceRanking: () => callApi('api_quotes.php', 'performance_ranking', period),
      volatilityRanking: () => callApi('api_volatility.php', 'ranking', period),
      volatilityDistribution: () => callApi('api_volatility.php', 'distribution', own),
      composite: () => callApi('api_composite_score.php', 'compute', period),
      fundamentalsMarket: () => callApi('api_fundamentals.php', 'list', {}),
      dividendRanking: () => callApi('api_dividends.php', 'ranking', { months: 24 }),
      orderRanking: () => callApi('api_order_book.php', 'ranking', period),
      riskAdjusted: () => callApi('api_quotes.php', 'risk_adjusted', one),
      shareTurnover: () => callApi('api_quotes.php', 'share_turnover', one),
      totalVariation: () => callApi('api_quotes.php', 'total_variation', one),
      relativeStrength: () => callApi('api_quotes.php', 'relative_strength', one),
      liquidityHistory: () => callApi('api_quotes.php', 'liquidity_history', one),
      correlation: () => (peers.length === 0 ? Promise.resolve(null) : callApi('api_quotes.php', 'correlation', { company_ids: [id, ...peers], end_date: endDate, days: 90 })),
      crossovers: () => callApi('api_signals.php', 'crossovers', own),
      divergences: () => callApi('api_signals.php', 'divergence', own),
      signalHistory: () => callApi('api_signals.php', 'history', own),
      backtestSignal: () => callApi('api_backtest.php', 'run', { company_id: id, rule: 'signal_score', ...period, buy_threshold: 1, sell_threshold: -1, ...BACKTEST_DEFAULTS }),
      backtestCross: () => callApi('api_backtest.php', 'run', { company_id: id, rule: 'golden_cross', ...period, fast_sma: '10', slow_sma: '20', ...BACKTEST_DEFAULTS }),
      pressure: () => callApi('api_order_book.php', 'pressure', own),
      executionFlow: () => callApi('api_order_book.php', 'execution_flow', own),
      snapshots: () => callApi('api_order_book.php', 'snapshots', own),
      anomalies: () => callApi('api_order_book.php', 'anomalies', own),
      absorption: () => callApi('api_order_book.php', 'absorption', own),
      fixing: () => callApi('api_order_book.php', 'fixing_preview', { company_id: id }),
      statements: async () => {
        const list = await callApi<StatementsList>('api_financial_statements.php', 'list', { company_id: id })
        const types = (list?.groups ?? []).filter((g) => g.statements.length > 0).map((g) => g.type)
        const schemas = await Promise.all(types.map((type) => callApi<StatementSchema>('api_financial_statements.php', 'schema', { statement_type: type })))
        return { list, schemas }
      },
      chat: () => callApi('api_company_chat.php', 'list', { company_id: id }),
      reportAnalyses: () => callApi('api_report_analysis.php', 'history', { company_id: id }),
      reportStats: () => callApi('api_report_analysis.php', 'stats', { company_id: id }),
      valuationModel: () => (latestFundamentals ? callApi('api_valuation.php', 'compute', { company_id: id, fundamentals: latestFundamentals }) : Promise.resolve(null)),
      reportTexts: () => inBatches(reports, (r) => callApi<ReportDetail>('api_reports.php', 'get', { id: r.id })),
      announcementTexts: () => inBatches(announcements, (a) => callApi<IssuerAnnouncementDetail>('api_issuer_announcements.php', 'get', { id: a.id })),
    },
    EXTRAS_LABELS,
  )
}

// ---------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------

const section = (title: string, blocks: DossierBlock[]): DossierSection | null => (blocks.length > 0 ? { title, blocks } : null)

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Rang d'une entreprise sur un critère (1 = premier). `best` dit ce qui place premier : la valeur la plus haute ou la plus basse. */
export function rankAmong<R extends { company_id: number }>(rows: R[] | undefined, companyId: number, pick: (row: R) => Value, best: 'high' | 'low' = 'high'): { value: number; rank: number; size: number; median: number | null } | null {
  const valued = (rows ?? []).map((row) => ({ id: row.company_id, value: numberOrNull(pick(row)) })).filter((r): r is { id: number; value: number } => r.value !== null)
  const mine = valued.find((r) => r.id === companyId)
  if (!mine) return null
  const ahead = valued.filter((r) => (best === 'high' ? r.value > mine.value : r.value < mine.value)).length
  return { value: mine.value, rank: ahead + 1, size: valued.length, median: median(valued.map((r) => r.value)) }
}

const rankText = (r: { rank: number; size: number }): string => `${r.rank}${r.rank === 1 ? 'er' : 'e'} sur ${r.size}`

/** Une série quotidienne ramenée à son dernier point de chaque mois : lisible, et la tendance reste visible. */
function monthEnds<P extends { date: string }>(points: P[]): P[] {
  const byMonth = new Map<string, P>()
  for (const point of [...points].sort((a, b) => a.date.localeCompare(b.date))) byMonth.set(point.date.slice(0, 7), point)
  return [...byMonth.values()]
}

/** Texte tiré d'un PDF : la mise en page d'origine (colonnes, retraits) devient des espaces en trop, qu'on retire. */
export function tidyText(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------------------------------------------------------------------------
// Rubriques
// ---------------------------------------------------------------------------

/** Écrans « Screener » et « Classements » : où se situe l'entreprise parmi toutes les valeurs cotées. */
export function rankingsSection(id: number, x: ExtrasData, base: ExtrasBase): DossierSection | null {
  type Line = [string, ReturnType<typeof rankAmong>, (v: Value) => string, string]
  const lines: Line[] = [
    ['Performance du cours sur la période', rankAmong(x.performanceRanking, id, (r) => r.variation_percent), (v) => pctText(v), 'Le plus haut d’abord'],
    ['Performance dividendes inclus', rankAmong(x.performanceRanking, id, (r) => r.total_return_percent), (v) => pctText(v), 'Le plus haut d’abord'],
    ['Performance retenue par le Screener', rankAmong(base.screener, id, (r) => r.period_performance_percent), (v) => pctText(v), 'Le plus haut d’abord'],
    ['Score composite (0 à 100)', rankAmong(x.composite, id, (r) => r.composite_score), (v) => num(v, 1), 'Le plus haut d’abord'],
    ['Valeur échangée sur la période (FCFA)', rankAmong(base.volumes, id, (r) => r.total_turnover), (v) => num(v, 0), 'Le plus haut d’abord'],
    ['Part du capital échangée', rankAmong(base.volumes, id, (r) => r.turnover_percent), (v) => percent(v), 'Le plus haut d’abord'],
    ['Volatilité annualisée', rankAmong(x.volatilityRanking?.rows, id, (r) => r.annualized_volatility_percent, 'low'), (v) => percent(v), 'Le plus calme d’abord'],
    ['Repli maximal', rankAmong(x.volatilityRanking?.rows, id, (r) => r.max_drawdown_percent), (v) => percent(v), 'Le plus faible repli d’abord'],
    ['PER', rankAmong(x.valuationOverview?.rows, id, (r) => r.per, 'low'), (v) => num(v), 'Le moins cher d’abord'],
    ['Rendement du dividende', rankAmong(x.valuationOverview?.rows, id, (r) => r.yield_percent), (v) => percent(v), 'Le plus haut d’abord'],
    ['Dividendes versés sur 24 mois, rapportés au cours', rankAmong(x.dividendRanking?.rows, id, (r) => r.total_yield_percent), (v) => percent(v), 'Le plus haut d’abord'],
    ['Score de liquidité du carnet (0 à 100)', rankAmong(x.orderRanking?.rows, id, (r) => r.liquidity_score), (v) => num(v, 0), 'Le plus haut d’abord'],
    [`Jours pour revendre ${num(x.liquidityExit?.amount ?? EXIT_DEFAULTS.amount, 0)} FCFA`, rankAmong(x.liquidityExit?.rows, id, (r) => r.days_to_exit, 'low'), (v) => num(v, 1), 'Le plus rapide d’abord'],
  ]
  const rows = lines.filter((line): line is [string, NonNullable<Line[1]>, Line[2], string] => line[1] !== null).map(([label, r, format, order]) => [label, format(r.value), rankText(r), format(r.median), order])
  if (rows.length === 0) return null
  return section('Place dans le marché — Screener et classements', [
    paragraph('Rang de l’entreprise parmi les valeurs cotées pour lesquelles le critère est calculable, sur la période du dossier. La médiane est celle de ces mêmes valeurs.'),
    table(['Critère', 'Entreprise', 'Rang', 'Médiane du marché', 'Sens du classement'], rows),
  ])
}

const SUB_SCORES: [keyof CompositeScoreRow['sub_scores'], string][] = [
  ['fundamental', 'Fondamental'],
  ['technical', 'Technique'],
  ['momentum', 'Élan du cours'],
  ['liquidity', 'Liquidité'],
  ['sector', 'Secteur'],
  ['market', 'Marché'],
]

export function compositeSection(id: number, x: ExtrasData): DossierSection | null {
  const row = x.composite?.find((r) => r.company_id === id)
  if (!row || row.composite_score === null) return null
  return section('Score composite', [
    paragraph('Synthèse pondérée de six dimensions, de 0 à 100. Ce n’est pas un conseil d’achat ou de vente. Une couverture faible signifie qu’une partie des dimensions n’a pas pu être calculée.'),
    keyValues([
      ['Score composite', `${num(row.composite_score, 1)} / 100`],
      ['Part du score réellement calculée', percent(row.coverage_percent, 0)],
      ['Performance sur la période, dividendes inclus', pctText(row.period_performance_percent)],
      ['Performance du cours seul', pctText(row.price_performance_percent)],
      [`Indice de comparaison${row.benchmark_code ? ` (${row.benchmark_code})` : ''}`, pctText(row.benchmark_return_percent)],
      ['PER', num(row.per)],
      ['PER médian du secteur', num(row.sector_median_per)],
      ['Signal technique', row.signal_label ? `${row.signal_label}${row.signal_score !== null ? ` (${row.signal_score})` : ''}` : '—'],
      ['Liquidité', text(row.liquidity)],
    ]),
    table(['Dimension', 'Note sur 100', 'Poids'], SUB_SCORES.map(([key, label]) => [label, num(row.sub_scores[key], 1), `${num(row.weights[key], 0)} %`])),
  ])
}

/** Écran « Analyses BRVM » : valorisation, séries de variations limites, délai de sortie. */
export function insightsSection(id: number, x: ExtrasData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const valuation = x.valuationOverview?.rows.find((r) => r.company_id === id)
  if (valuation && (valuation.per !== null || valuation.yield_percent !== null)) {
    const position = (h: typeof valuation.per_history, digits: number, unit: string): string[] =>
      h ? [`${num(h.percentile, 0)} %`, `${num(h.median, digits)}${unit}`, `${num(h.min, digits)}${unit}`, `${num(h.max, digits)}${unit}`, num(h.sessions, 0)] : ['—', '—', '—', '—', '—']
    blocks.push(
      subtitle('Valorisation : face à son propre historique et à son secteur'),
      table(
        ['Mesure', 'Aujourd’hui', 'Secteur', 'Position dans son historique', 'Médiane', 'Plus bas', 'Plus haut', 'Séances'],
        [
          ['PER', num(valuation.per), `${num(valuation.sector_per)}${valuation.per_vs_sector_percent !== null ? ` (écart ${pctText(valuation.per_vs_sector_percent, 0)})` : ''}`, ...position(valuation.per_history, 2, '')],
          ['Rendement du dividende', percent(valuation.yield_percent), percent(valuation.sector_yield), ...position(valuation.yield_history, 2, ' %')],
        ],
      ),
      paragraph('Position dans son historique : part des séances où la mesure était plus basse qu’aujourd’hui. 90 % pour le PER = l’action a rarement été aussi chère par rapport à ses bénéfices.'),
    )
  }
  const history = monthEnds(x.valuationHistory?.series ?? [])
  if (history.length > 0) {
    blocks.push(
      subtitle('Historique de valorisation (fin de chaque mois)'),
      table(['Date', 'PER', 'PER du secteur', 'Rendement', 'Rendement du secteur'], [...history].reverse().map((p) => [p.date, num(p.per), num(p.sector_per), percent(p.yield_percent), percent(p.sector_yield_percent)])),
    )
  }
  if (x.limitStreaks) {
    const streaks = x.limitStreaks.streaks.filter((s) => s.company_id === id)
    blocks.push(subtitle(`Séries de variations limites (±7,5 %) sur ${x.limitStreaks.sessions} séances`))
    if (streaks.length === 0) blocks.push(paragraph('Aucune série de hausses ou de baisses limites pour cette entreprise sur la fenêtre.'))
    else {
      blocks.push(
        table(
          ['Sens', 'Séances', 'Du', 'Au', 'En cours', 'Variation cumulée', 'Volume moyen', 'Volume / habituel', 'Séance suivante'],
          streaks.map((s) => [s.direction === 'up' ? 'Hausse' : 'Baisse', String(s.sessions), s.start_date, s.end_date, s.active ? 'Oui' : 'Non', pctText(s.cumulative_percent), num(s.average_volume, 0), s.volume_ratio !== null ? `× ${num(s.volume_ratio)}` : '—', pctText(s.next_session_percent)]),
        ),
      )
    }
  }
  const exit = x.liquidityExit?.rows.find((r) => r.company_id === id)
  if (exit && x.liquidityExit) {
    blocks.push(
      subtitle('Délai pour sortir d’une position'),
      keyValues([
        ['Montant à revendre', fcfa(x.liquidityExit.amount)],
        ['Part du volume quotidien qu’on s’autorise', percent(x.liquidityExit.participation_percent, 0)],
        ['Jours de bourse nécessaires', exit.days_to_exit !== null ? num(exit.days_to_exit, 1) : 'Non calculable (pas assez d’échanges)'],
        ['Valeur échangée médiane par séance', fcfa(exit.median_turnover)],
        ['Valeur échangée moyenne par séance', fcfa(exit.avg_turnover)],
        ['Séances sans aucun échange', `${num(exit.zero_volume_days, 0)} sur ${num(exit.sessions, 0)}`],
        ['Liquidité', exit.liquidity],
      ]),
    )
  }
  return section('Analyses BRVM — valorisation, variations limites, sortie de position', blocks)
}

/** Écran « Statistiques ». */
export function statisticsSection(company: Company, x: ExtrasData): DossierSection | null {
  const id = company.company_id
  const blocks: DossierBlock[] = []
  const adjusted = x.riskAdjusted?.find((r) => r.company_id === id)
  const turnover = x.shareTurnover?.find((r) => r.company_id === id)
  const summary = keyValues([
    ['Performance nette sur la période', pctText(adjusted?.net_return_percent)],
    ['Agitation totale (somme des mouvements de toutes les séances)', percent(adjusted?.total_volatility_percent)],
    ['Performance rapportée à l’agitation', num(adjusted?.risk_adjusted_ratio, 3)],
    ['Nombre de titres', num(turnover?.shares_outstanding, 0)],
    ['Titres échangés sur la période', num(turnover?.total_volume_traded, 0)],
    ['Part du capital échangée', percent(turnover?.turnover_percent)],
    ['Titres jamais échangés (estimation)', num(turnover?.shares_untouched_estimate, 0)],
    ['Capital entièrement renouvelé', turnover ? (turnover.fully_rotated ? 'Oui' : 'Non') : '—'],
    ['Capitalisation boursière', fcfa(turnover?.market_cap)],
    ['Part du capital en bourse (flottant)', percent(turnover?.floating_percent)],
    ['Capitalisation flottante', fcfa(turnover?.floating_market_cap)],
  ])
  if (summary.type === 'table' && summary.rows.length > 0) blocks.push(summary)

  const strength = x.relativeStrength?.find((s) => s.company_id === id)?.data ?? []
  if (strength.length > 0) {
    const values = strength.map((p) => numberOrNull(p.relative_strength)).filter((v): v is number => v !== null)
    const last = strength[strength.length - 1]
    blocks.push(
      subtitle('Force relative face à l’indice'),
      paragraph(`Écart cumulé entre l’action et l’indice depuis le début de la période. Dernier relevé (${last.date}) : action ${pctText(last.company_variation_percent)}, indice ${pctText(last.index_variation_percent)}, écart ${pctText(last.relative_strength)}. Sur la période, l’écart a varié de ${pctText(Math.min(...values))} à ${pctText(Math.max(...values))}.`),
      table(['Fin de mois', 'Action', 'Indice', 'Écart'], monthEnds(strength).reverse().map((p) => [p.date, pctText(p.company_variation_percent), pctText(p.index_variation_percent), pctText(p.relative_strength)])),
    )
  }
  const variation = x.totalVariation?.find((s) => s.company_id === id)?.data ?? []
  if (variation.length > 0) {
    const total = (pick: (p: (typeof variation)[number]) => Value): number => variation.reduce((sum, p) => sum + (numberOrNull(pick(p)) ?? 0), 0)
    const busiest = [...variation].sort((p, q) => (numberOrNull(q.total_variation_percent) ?? 0) - (numberOrNull(p.total_variation_percent) ?? 0)).slice(0, 10)
    blocks.push(
      subtitle('Agitation du cours à l’intérieur des séances'),
      paragraph('Pour chaque séance, l’application additionne tous les mouvements du cours relevés dans la journée, à la hausse comme à la baisse. Cela mesure combien le titre bouge réellement, quel que soit son cours de clôture.'),
      keyValues([
        ['Séances mesurées', String(variation.length)],
        ['Somme des hausses sur la période', percent(total((p) => p.total_gain_percent))],
        ['Somme des baisses sur la période', percent(total((p) => p.total_loss_percent))],
        ['Agitation totale sur la période', percent(total((p) => p.total_variation_percent))],
        ['Agitation moyenne par séance', percent(total((p) => p.total_variation_percent) / variation.length)],
      ]),
      table(['Séances les plus agitées', 'Hausses', 'Baisses', 'Total'], busiest.map((p) => [p.date, percent(p.total_gain_percent), percent(p.total_loss_percent), percent(p.total_variation_percent)])),
    )
  }
  const liquidity = x.liquidityHistory?.find((s) => s.company_id === id)?.data ?? []
  if (liquidity.length > 0) {
    blocks.push(
      subtitle('Liquidité au fil du temps (moyenne glissante)'),
      table(['Fin de mois', 'Volume moyen par séance', 'Séances sans échange', 'Niveau'], monthEnds(liquidity).reverse().map((p) => [p.date, num(p.avg_volume, 0), percent(numberOrNull(p.zero_volume_ratio) !== null ? Number(p.zero_volume_ratio) * 100 : null, 0), text(p.liquidity)])),
    )
  }
  const own = x.correlation?.matrix[company.symbol]
  if (x.correlation && own) {
    const rows = Object.entries(own).filter(([symbol]) => symbol !== company.symbol).sort((a, b) => (b[1] ?? -2) - (a[1] ?? -2)).map(([symbol, r]) => [symbol, num(r)])
    if (rows.length > 0) {
      blocks.push(
        subtitle('Corrélation avec les valeurs du même secteur'),
        paragraph(`Calculée sur les variations quotidiennes des 90 derniers jours (${x.correlation.common_days} séances communes). +1 : les deux cours bougent ensemble ; 0 : sans lien ; −1 : en sens contraire.`),
        table(['Valeur', 'Corrélation'], rows),
      )
    }
  }
  return section('Statistiques', blocks)
}

/** Événements techniques datés : croisements, divergences, changements de signal, distribution des variations. */
export function technicalEventsSection(x: ExtrasData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const signals = [...(x.signalHistory ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const changes = signals.filter((point, index) => index === 0 || point.label !== signals[index - 1].label)
  if (changes.length > 0) {
    blocks.push(subtitle('Changements du signal technique'), table(['Date', 'Signal', 'Score', 'Cours'], [...changes].reverse().map((p) => [p.date, p.label, num(p.score, 0), num(p.close_price)])))
  }
  if ((x.crossovers ?? []).length > 0) {
    blocks.push(
      subtitle('Croisements de moyennes mobiles'),
      table(['Date', 'Moyennes', 'Croisement', 'Moyenne courte', 'Moyenne longue'], [...(x.crossovers ?? [])].reverse().map((c) => [c.date, c.pair, c.type === 'golden' ? 'Haussier (la courte passe au-dessus)' : 'Baissier (la courte passe en dessous)', num(c.fast_value), num(c.slow_value)])),
    )
  }
  if ((x.divergences ?? []).length > 0) {
    blocks.push(
      subtitle('Divergences entre le cours et le RSI'),
      table(
        ['Date', 'Type', 'Cours', 'Cours précédent', 'RSI', 'RSI précédent', 'Comparé au'],
        [...(x.divergences ?? [])].reverse().map((d) => [d.date, d.type === 'bullish' ? 'Haussière' : d.type === 'bearish' ? 'Baissière' : d.type, num(d.price), num(d.previous_price), num(d.rsi, 1), num(d.previous_rsi, 1), d.previous_date]),
      ),
    )
  }
  const distribution = x.volatilityDistribution
  if (distribution && distribution.returns_count > 0) {
    blocks.push(
      subtitle('Distribution des variations quotidiennes'),
      keyValues([
        ['Variations observées', `${num(distribution.returns_count, 0)}${distribution.low_confidence ? ' (trop peu pour être fiable)' : ''}`],
        [`Perte d’un mauvais jour (VaR ${num(distribution.confidence * 100, 0)} %)`, percent(distribution.var_percent)],
        ['Perte moyenne les pires jours (CVaR)', percent(distribution.cvar_percent)],
        ['Pire séance', distribution.worst_day ? `${pctText(distribution.worst_day.variation_percent)} (${distribution.worst_day.date})` : '—'],
        ['Meilleure séance', distribution.best_day ? `${pctText(distribution.best_day.variation_percent)} (${distribution.best_day.date})` : '—'],
      ]),
      table(['Variation de', 'à', 'Nombre de séances'], distribution.bins.filter((b) => b.count > 0).map((b) => [pctText(b.from), pctText(b.to), String(b.count)])),
    )
  }
  return section('Événements techniques et distribution des variations', blocks)
}

/** Écran « ★ Fondamentaux » : l'entreprise face à son secteur et au marché. */
export function fundamentalsMarketSection(id: number, x: ExtrasData): DossierSection | null {
  const rows = x.fundamentalsMarket ?? []
  const mine = rows.find((r) => r.company_id === id)
  if (!mine) return null
  const sectorRows = rows.filter((r) => r.sector_id !== null && r.sector_id === mine.sector_id)
  type Metric = [string, (r: FundamentalsRow) => Value, (v: Value) => string, 'high' | 'low']
  const metrics: Metric[] = [
    ['PER', (r) => r.pe_ratio, (v) => num(v), 'low'],
    ['Cours / actif net', (r) => r.price_to_book, (v) => num(v), 'low'],
    ['VE / EBITDA', (r) => r.ev_to_ebitda, (v) => num(v), 'low'],
    ['Rendement du dividende', (r) => r.dividend_yield_percent, (v) => percent(v), 'high'],
    ['Taux de distribution', (r) => r.payout_ratio_percent, (v) => percent(v), 'high'],
    ['Croissance du chiffre d’affaires', (r) => r.revenue_growth_percent, (v) => pctText(v), 'high'],
    ['Croissance du résultat net', (r) => r.net_income_growth_percent, (v) => pctText(v), 'high'],
    ['Marge opérationnelle', (r) => r.operating_margin_percent, (v) => percent(v), 'high'],
    ['Marge nette', (r) => r.net_margin_percent, (v) => percent(v), 'high'],
    ['Rentabilité des fonds propres (ROE)', (r) => r.roe_percent, (v) => percent(v), 'high'],
    ['Rentabilité de l’actif (ROA)', (r) => r.roa_percent, (v) => percent(v), 'high'],
    ['Dette / fonds propres', (r) => r.debt_to_equity, (v) => num(v), 'low'],
    ['Dette nette / EBITDA', (r) => r.net_debt_to_ebitda, (v) => num(v), 'low'],
    ['Couverture des intérêts', (r) => r.interest_coverage_ratio, (v) => num(v), 'high'],
    ['Liquidité générale', (r) => r.current_ratio, (v) => num(v), 'high'],
  ]
  const lines = metrics
    .map(([label, pick, format, best]) => {
      const market = rankAmong(rows, id, pick, best)
      if (!market) return null
      const sector = rankAmong(sectorRows, id, pick, best)
      return [label, format(market.value), sector ? format(sector.median) : '—', sector ? rankText(sector) : '—', format(market.median), rankText(market), best === 'high' ? 'Le plus haut d’abord' : 'Le plus bas d’abord']
    })
    .filter((line): line is string[] => line !== null)
  if (lines.length === 0) return null
  return section('Fondamentaux — comparaison avec le secteur et le marché', [
    paragraph(`Dernier rapport analysé de chaque entreprise (${rows.length} entreprises, dont ${sectorRows.length} dans le secteur ${mine.sector ?? '—'}). Le rang ne compte que les entreprises pour lesquelles le ratio est connu.`),
    table(['Ratio', 'Entreprise', 'Médiane du secteur', 'Rang dans le secteur', 'Médiane du marché', 'Rang dans le marché', 'Sens du classement'], lines),
  ])
}

export function valuationModelSection(model: ValuationModel | null | undefined): DossierSection | null {
  if (!model) return null
  const { summary, inputs } = model
  const conclusion: DossierBlock[] = [
    subtitle('Résultat'),
    keyValues([
      ['Conclusion', summary.verdict ? VERDICTS[summary.verdict].label : 'Aucune des deux méthodes ne s’applique'],
      ['Confiance', summary.confidence ? `${CONFIDENCE[summary.confidence].label} — ${CONFIDENCE[summary.confidence].help}` : '—'],
      ['Comptes utilisés', inputs.report_title ?? '—'],
      ['Cours', `${fcfa(inputs.market_price)}${inputs.price_date ? ` (${inputs.price_date})` : ''}`],
      ['Nombre d’actions', num(inputs.shares_outstanding, 0)],
      ['Dividende par action', `${fcfa(inputs.dividend_per_share, 2)}${inputs.dividend_source === 'bulletin' ? ` net, versé le ${inputs.dividend_date} (bulletin officiel)` : ''}`],
      ['Hausse annuelle du dividende que suppose le cours', percent(model.ddm.implied_growth_percent)],
    ]),
    ...summary.warnings.map((w) => paragraph(`Réserve : ${w}`)),
  ]
  const blocks: DossierBlock[] = [
    paragraph('Estimations théoriques tirées du dernier rapport annuel analysé, du dernier cours et du dividende officiel. Elles dépendent entièrement des hypothèses ci-dessous : un petit changement d’hypothèse déplace beaucoup le résultat.'),
    ...conclusion,
    subtitle('Hypothèses et coût du capital'),
    keyValues([
      ['Taux sans risque', percent(model.assumptions.risk_free_rate_percent)],
      ['Prime de risque du marché', percent(model.assumptions.market_risk_premium_percent)],
      ['Taux d’impôt sur les sociétés', percent(model.assumptions.corporate_tax_rate_percent)],
      ['Croissance à long terme', percent(model.assumptions.terminal_growth_rate_percent)],
      ['Années projetées', num(model.assumptions.dcf_explicit_years, 0)],
      ['Bêta', `${num(model.beta, 3)} (${model.beta_source === 'computed' ? `calculé sur ${model.beta_sample_days} séances` : 'supposé égal à 1, faute d’historique'})`],
      ['Rendement exigé par l’actionnaire', percent(model.cost_of_equity_percent)],
      ['Coût de la dette avant impôt', `${percent(model.wacc.cost_of_debt_pre_tax_percent)} (${model.wacc.cost_of_debt_source === 'extracted' ? 'tiré des comptes' : 'supposé'})`],
      ['Coût de la dette après impôt', percent(model.wacc.cost_of_debt_after_tax_percent)],
      ['Coût moyen du capital (WACC)', model.wacc.wacc_percent !== null ? percent(model.wacc.wacc_percent) : `Non calculable${model.wacc.reason ? ` — ${model.wacc.reason}` : ''}`],
      ['Résultat d’exploitation après impôt', fcfa(model.roic_eva.nopat)],
      ['Capitaux investis', fcfa(model.roic_eva.invested_capital)],
      ['Rentabilité des capitaux investis (ROIC)', percent(model.roic_eva.roic_percent)],
      ['Valeur créée (EVA)', fcfa(model.roic_eva.eva)],
      ['Écart ROIC − WACC', percent(model.roic_eva.eva_spread_percent)],
    ]),
  ]
  const method = (title: string, m: { applicable: boolean; reason: string | null; growth_rate_percent: number | null; value_per_share: number | null; market_price: number | null; upside_percent: number | null }, extra: [string, string][]): void => {
    blocks.push(subtitle(title))
    if (!m.applicable) {
      blocks.push(paragraph(`Méthode non applicable${m.reason ? ` : ${m.reason}` : '.'}`))
      return
    }
    blocks.push(
      keyValues([
        ['Croissance retenue', percent(m.growth_rate_percent)],
        ...extra,
        ['Valeur théorique par action', fcfa(m.value_per_share, 2)],
        ['Cours de bourse', fcfa(m.market_price)],
        ['Écart avec le cours', pctText(m.upside_percent, 0)],
      ]),
    )
  }
  method('Actualisation des flux de trésorerie (DCF)', model.dcf, [
    ['Valeur de l’entreprise', fcfa(model.dcf.enterprise_value)],
    ['Dette nette déduite', fcfa(model.dcf.net_debt_deducted)],
    ['Valeur des fonds propres', fcfa(model.dcf.equity_value)],
  ])
  method('Actualisation des dividendes (DDM)', model.ddm, [['Dividende projeté par action', fcfa(model.ddm.projected_dividend_per_share, 2)]])
  if (model.disclaimer) blocks.push(paragraph(model.disclaimer))
  return section('Modèle de valorisation (DCF, dividendes, ROIC)', blocks)
}

const PERIOD_TYPES: Record<string, string> = { annuel: 'Annuel', semestriel: 'Semestriel', trimestriel: 'Trimestriel' }

/** États financiers saisis ligne à ligne : une colonne par période, une ligne par poste. */
export function statementsSection(statements: ExtrasData['statements']): DossierSection | null {
  if (!statements) return null
  const blocks: DossierBlock[] = []
  for (const group of statements.list?.groups ?? []) {
    const active = group.statements.filter((s) => s.is_active).sort((a, b) => b.period_end_date.localeCompare(a.period_end_date))
    if (active.length === 0) continue
    const schema = statements.schemas.find((s) => s.key === group.type)
    const multiplier = active[0].unit_multiplier
    blocks.push(subtitle(group.label))
    blocks.push(paragraph(`${active.length} période(s). Montants en ${active[0].currency ?? 'FCFA'}${multiplier > 1 ? `, déjà convertis en unités (saisie d’origine en ${num(multiplier, 0)})` : ''}.${schema?.sign_note ? ` ${schema.sign_note}` : ''}`))
    const headers = ['Poste', ...active.map((s) => `${s.period_end_date} (${PERIOD_TYPES[s.period_type] ?? s.period_type})`)]
    const rows: string[][] = []
    const known = new Set<string>()
    for (const lineGroup of schema?.groups ?? []) {
      for (const line of lineGroup.lines) {
        known.add(line.key)
        if (active.some((s) => s.values[line.key] !== null && s.values[line.key] !== undefined)) rows.push([line.label, ...active.map((s) => num(s.values[line.key], 0))])
      }
    }
    // Postes présents dans la saisie mais inconnus du schéma : repris tels quels plutôt que perdus.
    for (const key of new Set(active.flatMap((s) => Object.keys(s.values)))) {
      if (!known.has(key)) rows.push([key.replace(/_/g, ' '), ...active.map((s) => num(s.values[key], 0))])
    }
    for (const key of new Set(active.flatMap((s) => Object.keys(s.subtotals)))) {
      const label = active[0].subtotal_labels[key] ?? schema?.subtotals.find((s) => s.key === key)?.label ?? key
      rows.push([`= ${label}`, ...active.map((s) => num(s.subtotals[key], 0))])
    }
    blocks.push(table(headers, rows))
    const notes = active.filter((s) => s.source_note).map((s) => `${s.period_end_date} : ${s.source_note}`)
    if (notes.length > 0) blocks.push({ type: 'list', items: notes })
  }
  return section('États financiers saisis ligne à ligne', blocks)
}

export function backtestSection(x: ExtrasData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const runs: [string, BacktestResult | undefined][] = [
    ['Règle 1 — suivre le signal technique (achat dès « Achat », vente dès « Vente »)', x.backtestSignal],
    ['Règle 2 — croisement des moyennes mobiles 10 et 20 séances', x.backtestCross],
  ]
  for (const [title, run] of runs) {
    if (!run) continue
    blocks.push(subtitle(title))
    if (run.insufficient_history) blocks.push(paragraph(`Attention : seulement ${run.trading_days} séances sur la période (${run.min_trading_days_for_reliability ?? 60} au minimum pour un résultat exploitable).`))
    blocks.push(
      keyValues([
        ['Résultat de la stratégie', pctText(run.strategy_return_percent)],
        ['Résultat en achetant au début et en gardant', pctText(run.buy_hold_return_percent)],
        ['Opérations terminées', String(run.total_trades)],
        ['Opérations gagnantes', run.total_trades > 0 ? `${run.winning_trades} (${percent(run.win_rate_percent, 0)})` : '—'],
        ['Résultat moyen par opération', pctText(run.avg_trade_return_percent)],
        ['Frais payés', percent(run.fees_percent)],
        ['Dividendes encaissés', percent(run.dividends_percent)],
        ['Séances où l’ordre a dû attendre faute de volume', num(run.delayed_sessions, 0)],
        ['Position encore ouverte', run.open_position ? `Achetée le ${run.open_position.entry_date} à ${num(run.open_position.entry_price)}` : 'Non'],
        ['Séances simulées', String(run.trading_days)],
      ]),
    )
    if (run.trades.length > 0) {
      blocks.push(table(['Achat le', 'Prix d’achat', 'Vente le', 'Prix de vente', 'Résultat'], run.trades.map((t) => [t.entry_date, num(t.entry_price), t.exit_date, num(t.exit_price), pctText(t.return_percent)])))
    } else {
      blocks.push(paragraph(run.open_position ? 'Aucune opération terminée : l’achat a eu lieu, la vente pas encore.' : 'Aucune opération déclenchée par cette règle sur la période.'))
    }
  }
  if (blocks.length === 0) return null
  return section('Backtest — ce que deux règles simples auraient donné', [
    paragraph(`Simulation sur la période du dossier avec les réglages par défaut de l’écran Backtesting : capital de ${num(BACKTEST_DEFAULTS.capital, 0)} FCFA, frais de ${num(BACKTEST_DEFAULTS.fee_percent)} % par ordre, au plus ${BACKTEST_DEFAULTS.participation_percent} % du volume d’une séance. Un résultat passé ne dit rien du résultat futur.`),
    ...blocks,
  ])
}

const SIDES: Record<string, string> = { achat: 'Achat', vente: 'Vente', equilibre: 'Équilibre' }

/** Le flux d'exécution regroupé par séance : une ligne par jour, lisible, avant le détail intervalle par intervalle. */
export function flowByDay(intervals: ExecutionIntervalRow[]): string[][] {
  const days = new Map<string, ExecutionIntervalRow[]>()
  for (const interval of intervals) days.set(interval.trading_date, [...(days.get(interval.trading_date) ?? []), interval])
  return [...days.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, rows]) => {
      const ordered = [...rows].sort((a, b) => a.interval_start.localeCompare(b.interval_start))
      const traded = ordered.filter((r) => Number(r.executed_volume) > 0)
      const volume = ordered.reduce((sum, r) => sum + Number(r.executed_volume || 0), 0)
      const value = ordered.reduce((sum, r) => sum + (numberOrNull(r.executed_value) ?? 0), 0)
      const closing = ordered.filter((r) => Number(r.is_closing_auction) === 1).reduce((sum, r) => sum + Number(r.executed_volume || 0), 0)
      const side = (name: 'achat' | 'vente') => traded.filter((r) => r.pressure_side === name).reduce((sum, r) => sum + Number(r.executed_volume || 0), 0)
      return [date, String(ordered.length), String(traded.length), num(volume, 0), num(value, 0), num(ordered[0]?.price_start), num(ordered[ordered.length - 1]?.price_end), num(side('achat'), 0), num(side('vente'), 0), volume > 0 ? percent((closing / volume) * 100, 0) : '—']
    })
}

/** Écran « Carnet d'ordres & liquidité », détail compris. */
export function orderBookSection(x: ExtrasData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const fixing = x.fixing
  if (fixing && (fixing.last_fixing || fixing.residual_book)) {
    blocks.push(
      subtitle('Dernier fixing et carnet restant'),
      keyValues([
        ['Dernier fixing connu', fixing.last_fixing ? `${fixing.last_fixing.trading_date} — ${num(fixing.last_fixing.fixing_volume, 0)} titres à ${num(fixing.last_fixing.fixing_price)}` : '—'],
        ['Part du fixing dans le volume du jour', percent(fixing.last_fixing?.fixing_share_percent, 0)],
        ['Carnet relevé le', text(fixing.residual_book?.snapshot_date)],
        ['Meilleure demande (achat)', fixing.residual_book ? `${num(fixing.residual_book.bid_residual_qty, 0)} titres à ${num(fixing.residual_book.best_bid_price)}` : '—'],
        ['Meilleure offre (vente)', fixing.residual_book ? `${num(fixing.residual_book.ask_residual_qty, 0)} titres à ${num(fixing.residual_book.best_ask_price)}` : '—'],
        ['Écart entre achat et vente', percent(fixing.residual_book?.spread_percent)],
        ['Poids des acheteurs dans le carnet (0 à 1)', num(fixing.residual_book?.imbalance_ratio, 4)],
        ['Cours de référence de la prochaine séance', num(fixing.next_session?.reference_price)],
        ['Vendable tout de suite', fixing.next_session?.immediate_sell_capacity ? `${num(fixing.next_session.immediate_sell_capacity.qty, 0)} titres à ${num(fixing.next_session.immediate_sell_capacity.price)}` : '—'],
        ['Achetable tout de suite', fixing.next_session?.immediate_buy_capacity ? `${num(fixing.next_session.immediate_buy_capacity.qty, 0)} titres à ${num(fixing.next_session.immediate_buy_capacity.price)}` : '—'],
      ]),
    )
    if (fixing.note) blocks.push(paragraph(fixing.note))
  }
  const pressure = x.pressure?.days ?? []
  if (pressure.length > 0) {
    blocks.push(
      subtitle('Pression acheteuse et vendeuse, séance par séance'),
      table(
        ['Date', 'Volume', 'À l’achat', 'À la vente', 'Neutre', 'Solde', 'Valeur échangée', 'Dominante'],
        [...pressure].sort((a, b) => b.trading_date.localeCompare(a.trading_date)).map((d) => [d.trading_date, num(d.total_volume, 0), num(d.buy_volume, 0), num(d.sell_volume, 0), num(d.neutral_volume, 0), num(d.net_volume, 0), num(d.total_value, 0), SIDES[d.dominant] ?? d.dominant]),
      ),
    )
    if (x.pressure?.note) blocks.push(paragraph(x.pressure.note))
  }
  const absorption = (x.absorption?.days ?? []).filter((d) => d.absorption_rate_percent !== null || d.offered_prev_close !== null)
  if (absorption.length > 0) {
    blocks.push(
      subtitle('Absorption de l’offre'),
      table(['Date', 'Titres offerts la veille au soir', 'Titres échangés', 'Part absorbée', 'Lecture'], [...absorption].sort((a, b) => b.trading_date.localeCompare(a.trading_date)).map((d) => [d.trading_date, num(d.offered_prev_close, 0), num(d.executed_volume, 0), percent(d.absorption_rate_percent, 0), text(d.reading)])),
    )
  }
  const anomalies = x.anomalies?.anomalies ?? []
  if (anomalies.length > 0) {
    blocks.push(
      subtitle('Anomalies détectées'),
      table(['Date', 'Mesure', 'Valeur', 'Moyenne habituelle', 'Écart (en écarts-types)', 'Sens'], [...anomalies].sort((a, b) => b.date.localeCompare(a.date)).map((a) => [a.date, a.metric, `${num(a.value)} ${a.unit}`.trim(), num(a.average), num(a.z_score, 1), a.direction === 'hausse' ? 'Au-dessus' : 'En dessous'])),
    )
    if (x.anomalies?.note) blocks.push(paragraph(x.anomalies.note))
  }
  const snapshots = x.snapshots?.snapshots ?? []
  if (snapshots.length > 0) {
    blocks.push(
      subtitle(`Relevés du carnet d’ordres (${snapshots.length})`),
      table(
        ['Relevé', 'Achat : prix', 'Achat : titres', 'Vente : prix', 'Vente : titres', 'Écart', 'Poids acheteurs', 'Volume du jour', 'Lecture'],
        [...snapshots].sort((a, b) => b.snapshot_datetime.localeCompare(a.snapshot_datetime)).map((s) => [s.snapshot_datetime.slice(0, 16), num(s.best_bid_price), num(s.bid_residual_qty, 0), num(s.best_ask_price), num(s.ask_residual_qty, 0), percent(s.spread_percent), num(s.imbalance_ratio, 3), num(s.executed_volume_day, 0), text(s.reading)]),
        PDF_DETAIL_ROWS,
      ),
    )
  }
  const intervals = x.executionFlow?.intervals ?? []
  if (intervals.length > 0) {
    blocks.push(
      subtitle('Flux d’exécution : résumé par séance'),
      table(['Date', 'Relevés', 'Relevés avec échange', 'Volume', 'Valeur', 'Premier cours', 'Dernier cours', 'Volume poussé par l’achat', 'Volume poussé par la vente', 'Part du fixing de clôture'], flowByDay(intervals)),
    )
    const active = intervals.filter((i) => Number(i.executed_volume) > 0).sort((a, b) => b.interval_start.localeCompare(a.interval_start))
    if (active.length > 0) {
      blocks.push(
        subtitle(`Flux d’exécution : détail des ${active.length} intervalles avec échange`),
        paragraph(`${intervals.length - active.length} intervalles sans aucun échange ne sont pas listés.`),
        table(
          ['Début', 'Fin', 'Cours au début', 'Cours à la fin', 'Volume', 'Valeur', 'Côté', 'Fixing de clôture'],
          active.map((i) => [i.interval_start.slice(0, 16), i.interval_end.slice(11, 16), num(i.price_start), num(i.price_end), num(i.executed_volume, 0), num(i.executed_value, 0), i.pressure_side ? SIDES[i.pressure_side] : '—', Number(i.is_closing_auction) === 1 ? 'Oui' : 'Non']),
          PDF_DETAIL_ROWS,
        ),
      )
    }
    if (x.executionFlow?.note) blocks.push(paragraph(x.executionFlow.note))
  }
  return section('Carnet d’ordres et flux d’exécution — détail', blocks)
}

const FINANCIAL_LABELS: [string, string, 'amount' | 'percent' | 'ratio'][] = [
  ['revenue', 'Chiffre d’affaires', 'amount'],
  ['revenue_prior_year', 'Chiffre d’affaires, année précédente', 'amount'],
  ['revenue_growth_percent', 'Croissance du chiffre d’affaires', 'percent'],
  ['gross_profit', 'Marge brute', 'amount'],
  ['gross_margin_percent', 'Taux de marge brute', 'percent'],
  ['operating_income', 'Résultat d’exploitation', 'amount'],
  ['operating_margin_percent', 'Marge d’exploitation', 'percent'],
  ['ebitda', 'EBITDA', 'amount'],
  ['ebitda_margin_percent', 'Marge d’EBITDA', 'percent'],
  ['net_income', 'Résultat net', 'amount'],
  ['net_income_prior_year', 'Résultat net, année précédente', 'amount'],
  ['net_margin_percent', 'Marge nette', 'percent'],
  ['operating_cash_flow', 'Flux de trésorerie d’exploitation', 'amount'],
  ['capex', 'Investissements', 'amount'],
  ['free_cash_flow', 'Flux de trésorerie disponible', 'amount'],
  ['total_debt', 'Dette totale', 'amount'],
  ['total_equity', 'Fonds propres', 'amount'],
  ['total_assets', 'Total de l’actif', 'amount'],
  ['cash_position', 'Trésorerie', 'amount'],
  ['debt_to_equity', 'Dette / fonds propres', 'ratio'],
  ['debt_to_ebitda', 'Dette / EBITDA', 'ratio'],
  ['interest_expense', 'Charges d’intérêts', 'amount'],
  ['interest_coverage_ratio', 'Couverture des intérêts', 'ratio'],
  ['current_assets', 'Actif circulant', 'amount'],
  ['current_liabilities', 'Passif circulant', 'amount'],
  ['current_ratio', 'Liquidité générale', 'ratio'],
  ['quick_ratio', 'Liquidité réduite', 'ratio'],
  ['working_capital', 'Fonds de roulement', 'amount'],
  ['receivable_days', 'Délai de paiement des clients (jours)', 'ratio'],
  ['payable_days', 'Délai de paiement des fournisseurs (jours)', 'ratio'],
  ['inventory_days', 'Durée de stockage (jours)', 'ratio'],
  ['dividend_per_share', 'Dividende par action', 'ratio'],
  ['roe_percent', 'Rentabilité des fonds propres (ROE)', 'percent'],
  ['roa_percent', 'Rentabilité de l’actif (ROA)', 'percent'],
]

/** Une analyse structurée (rapport ou document déposé), reprise en entier. */
export function analysisBlocks(heading: string, item: Pick<ReportAnalysis, 'analysis' | 'provider' | 'model' | 'created_at' | 'market_context_date' | 'rating' | 'notes'>): DossierBlock[] {
  const blocks: DossierBlock[] = []
    const a = item.analysis
    if (!a) return blocks
    blocks.push(subtitle(heading))
    blocks.push(paragraph(`Auteur : ${item.provider === 'manuel' ? 'saisie manuelle' : `${item.provider} / ${item.model}`}. Analyse du ${dateOnly(item.created_at)}${item.market_context_date ? `, cours du ${item.market_context_date}` : ''}.${item.rating !== null ? ` Note donnée : ${item.rating}/5.` : ''}`))
    const prose: [string, string | null | undefined][] = [
      ['Résumé', a.executive_summary],
      ['L’entreprise', a.company_overview],
      ['Analyse financière', a.financial_analysis],
      ['Croissance', a.growth_trends],
      ['Trésorerie', a.cash_flow_analysis],
      ['Gouvernance et audit', a.governance_and_audit],
      ['Perspectives annoncées', a.outlook_guidance],
      ['Contexte de marché', a.market_context_note],
      ['Lecture technique', a.technical_reading],
    ]
    for (const [label, value] of prose) if (value && value.trim() !== '') blocks.push(paragraph(`${label}. ${value.trim()}`))
    const financials = (a.key_financials ?? {}) as unknown as Record<string, Value>
    const figures = FINANCIAL_LABELS.map(([key, label, kind]): [string, string] => [label, kind === 'percent' ? percent(financials[key]) : num(financials[key], kind === 'amount' ? 0 : 2)])
    const figuresTable = keyValues(figures)
    if (figuresTable.type === 'table' && figuresTable.rows.length > 0) {
      blocks.push(paragraph(`Chiffres clés${financials.period_end_date ? ` au ${financials.period_end_date}` : ''}${financials.currency ? `, en ${financials.currency}` : ''} :`), figuresTable)
    }
    if (a.swot) {
      const swot: [string, string[]][] = [['Forces', a.swot.strengths], ['Faiblesses', a.swot.weaknesses], ['Opportunités', a.swot.opportunities], ['Menaces', a.swot.threats]]
      const items = swot.flatMap(([label, values]) => (values ?? []).map((v) => `${label} — ${v}`))
      if (items.length > 0) blocks.push({ type: 'list', items })
    }
    if ((a.risks ?? []).length > 0) blocks.push(table(['Risque', 'Description'], (a.risks ?? []).map((r) => [r.category, r.description])))
    const valuation = a.valuation_assessment as unknown as Record<string, Value> | undefined
    if (valuation && (valuation.verdict || valuation.rationale)) blocks.push(paragraph(`Valorisation : ${valuation.verdict ?? '—'}.${valuation.rationale ? ` ${valuation.rationale}` : ''}`))
    if (a.investment_thesis) {
      blocks.push({
        type: 'list',
        items: [`Scénario favorable — ${a.investment_thesis.bull_case}`, `Scénario défavorable — ${a.investment_thesis.bear_case}`, ...(a.investment_thesis.key_watch_points ?? []).map((p) => `À surveiller — ${p}`)],
      })
    }
    if (a.data_quality_note) blocks.push(paragraph(`Qualité des données. ${a.data_quality_note}`))
    if (item.notes) blocks.push(paragraph(`Note personnelle. ${item.notes}`))
  return blocks
}

/** Analyses de rapports déjà enregistrées (IA ou saisie manuelle), reprises en entier. */
export function reportAnalysesSection(x: ExtrasData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const stats = x.reportStats
  if (stats && stats.total_reports > 0) {
    blocks.push(keyValues([
      ['Rapports connus', String(stats.total_reports)],
      ['Rapports analysés', String(stats.analyzed_reports)],
      ['Rapports en attente d’analyse', String(stats.pending_reports)],
    ]))
    const verdicts = Array.isArray(stats.verdict_distribution) ? stats.verdict_distribution.map((v) => [v.verdict, String(v.count)]) : Object.entries(stats.verdict_distribution ?? {}).map(([verdict, count]) => [verdict, String(count)])
    if (verdicts.length > 0) blocks.push(subtitle('Verdicts de valorisation rendus'), table(['Verdict', 'Nombre d’analyses'], verdicts))
    if ((stats.financial_trend ?? []).length > 0) {
      blocks.push(
        subtitle('Chiffres extraits, rapport après rapport'),
        table(
          ['Publié le', 'Rapport', 'Chiffre d’affaires', 'Résultat net', 'Marge nette', 'ROE', 'PER', 'Verdict'],
          stats.financial_trend.map((t) => [dateOnly(t.publish_date), t.source_title, num(t.revenue, 0), num(t.net_income, 0), percent(t.net_margin_percent), percent(t.roe_percent), num(t.pe_ratio), text(t.verdict)]),
        ),
      )
    }
  }
  const analyses = (x.reportAnalyses ?? []).filter((a) => a.status === 'success' && a.analysis).sort((a, b) => (b.report.publish_date ?? '').localeCompare(a.report.publish_date ?? ''))
  const shown = analyses.slice(0, MAX_AI_ANALYSES)
  if (analyses.length > shown.length) blocks.push(paragraph(`${analyses.length} analyses enregistrées ; les ${shown.length} portant sur les rapports les plus récents sont reprises ci-dessous.`))
  for (const item of shown) blocks.push(...analysisBlocks(`Analyse — ${item.report.title} (publié le ${dateOnly(item.report.publish_date)})`, item))
  if (shown.length > 0) blocks.unshift(paragraph('Analyses rédigées à partir des rapports publiés, par un modèle d’IA ou saisies à la main. À lire comme un avis, pas comme un fait.'))
  return section('Analyses des rapports financiers', blocks)
}

export function chatSection(messages: CompanyChatMessage[] | undefined): DossierSection | null {
  if (!messages || messages.length === 0) return null
  const blocks: DossierBlock[] = [paragraph(`${messages.length} message(s). Les réponses de l’assistant sont celles d’un modèle d’IA : à vérifier avant de s’y fier.`)]
  for (const message of [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const author = message.role === 'user' ? 'Question' : `Assistant${message.model ? ` (${message.model})` : ''}`
    blocks.push(subtitle(`${author} — ${message.created_at.slice(0, 16)}`), paragraph(message.content))
    if ((message.sources ?? []).length > 0) blocks.push(table(['Source citée', 'Lien'], message.sources.map((s) => [text(s.title), s.url])))
  }
  return section('Conversation avec l’assistant IA', blocks)
}

/** Texte intégral des documents publiés. Renvoie aussi ce qui a été laissé de côté, pour le dire dans le dossier. */
export function fullTextsSection(x: ExtrasData, base: ExtrasBase): { section: DossierSection | null; limits: string[] } {
  const blocks: DossierBlock[] = []
  const limits: string[] = []
  const index: string[][] = []
  const add = (kind: string, documents: (ReportDetail | IssuerAnnouncementDetail)[]): void => {
    for (const document of documents) {
      const { blocks: content, source } = documentBlocks(document ?? {})
      if (source === null || content.length === 0) continue
      const tables = content.filter((b) => b.type === 'table').length
      const origin = source === 'markdown' ? 'Mise en forme par l’application' : 'Texte du PDF, tableaux reconstitués automatiquement'
      index.push([dateOnly(document.publish_date), kind, document.title, String(tables), origin])
      blocks.push(
        subtitle(`${kind} — ${document.title} (${dateOnly(document.publish_date)})`),
        table(['Publié le', 'Nature', 'Tableaux de données', 'Origine du texte', 'Document d’origine'], [[dateOnly(document.publish_date), 'report_type' in document ? document.report_type : document.type_label, String(tables), origin, document.file_url]]),
        ...content,
      )
    }
  }
  add('Rapport', x.reportTexts ?? [])
  add('Annonce', x.announcementTexts ?? [])

  const reports = base.reports ?? []
  const readableReports = reports.filter((r) => r.text_extracted).length
  const shownReports = (x.reportTexts ?? []).filter((r) => r?.extracted_text?.trim() || r?.formatted_markdown?.trim()).length
  if (reports.length > 0 && shownReports < reports.length) {
    limits.push(`Texte des rapports : ${shownReports} repris en entier sur ${reports.length} (${reports.length - readableReports} n’ont pas de texte lisible dans l’application : PDF scanné ou extraction pas encore faite). Tous restent listés avec leur lien.`)
  }
  const announcements = base.announcements?.announcements ?? []
  const readableAnnouncements = announcements.filter((a) => Number(a.text_extracted) === 1).length
  const shownAnnouncements = (x.announcementTexts ?? []).filter((a) => a?.extracted_text?.trim() || a?.formatted_markdown?.trim()).length
  if (announcements.length > 0 && shownAnnouncements < announcements.length) {
    limits.push(`Texte des annonces BRVM : ${shownAnnouncements} repris en entier sur ${announcements.length} (${announcements.length - readableAnnouncements} n’ont pas encore de texte extrait dans l’application). Toutes restent listées avec leur lien.`)
  }
  if (index.length > 0) {
    blocks.unshift(
      paragraph('Chaque document est repris en entier, ses chiffres rangés en tableaux. Quand l’application a déjà mis le document en forme, ses tableaux sont repris tels quels ; sinon ils sont reconstitués à partir de l’alignement des colonnes du PDF, ce qui peut laisser des imperfections (colonnes décalées, en-têtes génériques « Valeur 1 », « Valeur 2 »).'),
      table(['Publié le', 'Nature', 'Document', 'Tableaux', 'Origine du texte'], index),
    )
  }
  return { section: section('Annexe — texte intégral des rapports et annonces', blocks), limits }
}
