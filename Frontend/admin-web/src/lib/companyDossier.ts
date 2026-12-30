import { callApi } from './apiClient'
import { todayIso } from './format'
import type {
  ChartAnalysisResult,
  Company,
  CompanyAnalysisNote,
  CompanyBusinessRelationship,
  CompanyCyclicalityProfile,
  CompanyTagsOverview,
  CompanyInternationalPricingEntry,
  CompanyMarketEvent,
  CompanyMarketFactorsData,
  CompanyMarketPositionEntry,
  CompanySeasonalityMonth,
  CompanyShareholder,
  CompanySignal,
  CompanySubsidiary,
  CorporateActionsListResult,
  FactorExposure,
  FundamentalsRow,
  IssuerAnnouncementRow,
  LiquidityScoreResult,
  OhlcPoint,
  ReportSummary,
  RiskMetricsRow,
  ScreenerRow,
  TechnicalIndicatorPoint,
  VolumeRankingRow,
} from './types'

import { dateOnly, fcfa, keyValues, num, numberOrNull, paragraph, pctText, percent, promptBlocks, subtitle, table, text } from './dossierModel'
import { companyPrompt } from './companyPrompt'
import { STUDY_GUIDES, TAG_FAMILIES } from './companyGuides'
import { studyCompany, type StudySources } from './companyStudy'
import { LIMITS, OPINION_LABELS, summarizeStudy } from './studyReport'
import { assignedTags } from './useCompanyTags'
import { highlightsOf, withRatios } from './accountRatios'
import { ACCOUNT_LINES_ENDPOINT, ACCOUNT_SECTIONS, change, formatChange, periodGroups, safeHistory, yearSeries } from './accountLines'
import type { CompanyDossier, DossierBlock, DossierSection } from './dossierModel'
import {
  backtestSection,
  chatSection,
  compositeSection,
  fullTextsSection,
  fundamentalsMarketSection,
  insightsSection,
  loadDossierExtras,
  orderBookSection,
  rankingsSection,
  reportAnalysesSection,
  settleRequests,
  statementsSection,
  statisticsSection,
  technicalEventsSection,
  valuationModelSection,
} from './companyDossierExtras'
import type { ExtrasData } from './companyDossierExtras'
import { alertsSection, bulletinsSection, externalAnalysesSection, pressSection, sectorFactorsSection, documentsSection, documentTextBlocks, factorsOverviewSection, loadDossierMarket, marketContextSection, marketLimits } from './companyDossierMarket'
import type { MarketData } from './companyDossierMarket'

export { num } from './dossierModel'
export type { CompanyDossier, DossierBlock, DossierSection } from './dossierModel'

const SIGNAL_INDICATORS: Record<string, string> = { rsi: 'RSI 14', macd: 'MACD', sma: 'Moyenne mobile', trend: 'Tendance (moyenne mobile)', bollinger: 'Bandes de Bollinger' }
const YES_NO: Record<string, string> = { oui: 'Oui', non: 'Non', partiellement: 'Partiellement' }
const SIGNAL_SENSE: Record<string, string> = { '1': 'Achat', '0': 'Neutre', '-1': 'Vente' }
const ACTION_TYPES: Record<string, string> = {
  dividende: 'Dividende',
  augmentation_capital: 'Augmentation de capital',
  admission: 'Admission',
  assemblee_generale: 'Assemblée générale',
  autre: 'Autre',
}
const SHAREHOLDER_TYPES: Record<CompanyShareholder['shareholder_type'], string> = {
  etat: 'État',
  groupe_industriel: 'Groupe industriel',
  banque_institution_financiere: 'Banque ou institution financière',
  fonds_investissement: "Fonds d'investissement",
  flottant_public: 'Flottant (public)',
  salaries: 'Salariés',
  autre: 'Autre',
}
const RELATIONSHIP_TYPES: Record<CompanyBusinessRelationship['relationship_type'], string> = {
  actionnaire_technique: 'Actionnaire technique',
  licence_marque: 'Licence de marque',
  fournisseur_cle: 'Fournisseur clé',
  equipementier: 'Équipementier',
  distributeur: 'Distributeur',
  client_principal: 'Client principal',
  client_categorie: 'Catégorie de clients',
  autre: 'Autre',
}
const NOTE_TYPES: Record<CompanyAnalysisNote['note_type'], string> = {
  perspective_generale: 'Perspective générale',
  facteur_hausse: 'Facteurs de hausse',
  facteur_baisse: 'Facteurs de baisse',
  signal_achat: "Signaux d'achat",
  signal_vente: 'Signaux de vente',
  levier_remuneration: "Leviers de rémunération de l'actionnaire",
  perspective_remuneration: 'Perspective de rémunération',
}
const CYCLICALITY: Record<CompanyCyclicalityProfile['cyclicality_level'], string> = { non_cyclique: 'Non cyclique', modere: 'Modérée', fort: 'Forte' }
const PRESSURES: Record<FactorExposure['pressure'], string> = {
  favorable: 'Vent porteur',
  defavorable: 'Vent contraire',
  neutre: 'Stable',
  a_surveiller: 'À surveiller',
  inconnu: '—',
}
const ROLES: Record<FactorExposure['role'], string> = { revenu: 'Prix de vente', cout: 'Coût', economie: 'Environnement' }
const IMPACTS: Record<string, string> = { positif: 'Positif', negatif: 'Négatif', neutre: 'Neutre', indetermine: 'Indéterminé' }
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const SOURCES: Record<string, string> = { sika_finance: 'Sika Finance', financial_afrik: 'Financial Afrik' }

interface DividendHistory {
  series: { event_date: string; amount: number; yield_percent: number | null; description: string | null }[]
  total_amount: number
  last_price: number | null
  payments: number
  note: string
}

/** Tout ce qui est chargé pour un dossier. Une clé absente = la requête a échoué. */
interface DossierData {
  ohlc?: OhlcPoint[]
  signal?: CompanySignal
  indicators?: TechnicalIndicatorPoint[]
  screener?: ScreenerRow[]
  volumes?: VolumeRankingRow[]
  risk?: RiskMetricsRow[]
  fundamentals?: FundamentalsRow[]
  dividends?: DividendHistory
  actions?: CorporateActionsListResult
  cyclicality?: CompanyCyclicalityProfile | null
  tags?: CompanyTagsOverview
  accounts?: unknown
  seasonality?: { months: CompanySeasonalityMonth[] }
  pricing?: { history: CompanyInternationalPricingEntry[] }
  positions?: { positions: CompanyMarketPositionEntry[] }
  shareholders?: { shareholders: CompanyShareholder[] }
  subsidiaries?: { subsidiaries: CompanySubsidiary[] }
  relationships?: { relationships: CompanyBusinessRelationship[] }
  notes?: { notes: CompanyAnalysisNote[] }
  factors?: CompanyMarketFactorsData
  events?: { events: CompanyMarketEvent[] }
  announcements?: { announcements: IssuerAnnouncementRow[] }
  reports?: ReportSummary[]
  liquidity?: LiquidityScoreResult
  aiAnalyses?: ChartAnalysisResult[]
}

const REQUEST_LABELS: Record<keyof DossierData, string> = {
  ohlc: 'Cours de la période',
  signal: 'Signal technique',
  indicators: 'Indicateurs techniques',
  screener: 'Classement sectoriel',
  volumes: 'Volumes et capitalisation',
  risk: 'Performance et risque',
  fundamentals: 'Fondamentaux',
  dividends: 'Dividendes',
  actions: 'Opérations sur titres',
  cyclicality: 'Profil de cyclicité',
  tags: 'Étiquettes et guides d’étude',
  accounts: 'Comptes comparés N / N-1',
  seasonality: 'Saisonnalité',
  pricing: 'Prix fixés à l’international',
  positions: 'Position de marché',
  shareholders: 'Actionnariat',
  subsidiaries: 'Filiales',
  relationships: 'Relations d’affaires',
  notes: 'Notes d’analyse',
  factors: 'Facteurs de marché et presse',
  events: 'Journal d’événements',
  announcements: 'Annonces BRVM',
  reports: 'Rapports financiers',
  liquidity: 'Liquidité du carnet',
  aiAnalyses: 'Analyses IA',
}

export async function loadCompanyDossier(company: Company, startDate: string, endDate: string): Promise<CompanyDossier> {
  const id = company.company_id
  const period = { start_date: startDate, end_date: endDate }
  const requests: { [K in keyof DossierData]-?: () => Promise<DossierData[K]> } = {
    ohlc: () => callApi('api_quotes.php', 'ohlc', { company_id: id, ...period }),
    signal: () => callApi('api_signals.php', 'get', { company_id: id }),
    indicators: () => callApi('api_technical_indicators.php', 'get_indicators', { company_id: id, ...period }),
    screener: () => callApi('api_screener.php', 'screen', period),
    volumes: () => callApi('api_quotes.php', 'volume_ranking', period),
    risk: () => callApi('api_risk_metrics.php', 'compute', { company_ids: [id], ...period }),
    fundamentals: () => callApi('api_fundamentals.php', 'history', { company_id: id }),
    dividends: () => callApi('api_dividends.php', 'company_history', { company_id: id, months: 60 }),
    actions: () => callApi('api_bulletin_corporate_actions.php', 'list', { company_id: id }),
    cyclicality: () => callApi('api_company_cyclicality_profile.php', 'get', { company_id: id }),
    tags: () => callApi('api_company_tags.php', 'overview', {}),
    accounts: () => callApi(ACCOUNT_LINES_ENDPOINT, 'history', { company_id: id }),
    seasonality: () => callApi('api_company_seasonality_calendar.php', 'list', { company_id: id }),
    pricing: () => callApi('api_company_international_pricing.php', 'list', { company_id: id }),
    positions: () => callApi('api_company_market_position.php', 'list', { company_id: id }),
    shareholders: () => callApi('api_company_shareholders.php', 'list', { company_id: id }),
    subsidiaries: () => callApi('api_company_subsidiaries.php', 'list', { company_id: id }),
    relationships: () => callApi('api_company_business_relationships.php', 'list', { company_id: id }),
    notes: () => callApi('api_company_analysis_notes.php', 'list', { company_id: id }),
    factors: () => callApi('api_market_factors.php', 'company', { company_id: id }),
    events: () => callApi('api_company_market_events.php', 'list', { company_id: id }),
    announcements: () => callApi('api_issuer_announcements.php', 'list', { company_id: id }),
    reports: () => callApi('api_reports.php', 'list', { company_id: id }),
    liquidity: () => callApi('api_order_book.php', 'liquidity_score', { company_id: id }),
    aiAnalyses: () => callApi('api_chart_analysis.php', 'list_by_company', { chart_type: 'company_dashboard', company_id: id }),
  }

  const { data, warnings } = await settleRequests<DossierData>(requests, REQUEST_LABELS)
  // Seconde vague : les autres écrans de l'application. Elle a besoin de la première (secteur, liste des rapports).
  const [extras, market] = await Promise.all([loadDossierExtras(company, startDate, endDate, data), loadDossierMarket(company, startDate, endDate)])
  return buildCompanyDossier(company, startDate, endDate, data, [...warnings, ...extras.warnings, ...market.warnings], extras.data, market.data)
}

/** Assemble le dossier à partir de données déjà chargées. Sans réseau : c'est ce que testent les tests. */
export function buildCompanyDossier(company: Company, startDate: string, endDate: string, data: DossierData, warnings: string[] = [], extras: ExtrasData = {}, market: MarketData = {}): CompanyDossier {
  const id = company.company_id
  const ohlc = [...(data.ohlc ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const screenerRow = data.screener?.find((r) => r.company_id === id)
  const volumeRow = data.volumes?.find((r) => r.company_id === id)
  const riskRow = data.risk?.find((r) => r.company_id === id)
  const lastQuote = ohlc[ohlc.length - 1]
  const fundamentals = [...(data.fundamentals ?? [])].sort((a, b) => (b.source_publish_date ?? '').localeCompare(a.source_publish_date ?? ''))

  const fullTexts = fullTextsSection(extras, data)
  const press = pressSection(market)
  const sectorFactors = sectorFactorsSection(company, market)
  const documentTexts = documentTextBlocks(market)
  const texts: DossierSection | null = fullTexts.section || documentTexts.length > 0 ? { title: 'Annexe — texte intégral des rapports, annonces et documents', blocks: [...(fullTexts.section?.blocks ?? []), ...documentTexts] } : null
  const firstClose = Number(ohlc[0]?.close)
  const lastClose = Number(lastQuote?.close)
  const priceReturn = ohlc.length > 1 && Number.isFinite(firstClose) && Number.isFinite(lastClose) && firstClose !== 0 ? ((lastClose - firstClose) / firstClose) * 100 : null

  const sections = [
    identitySection(company, data),
    tagsSection(company, data, extras, market),
    summarySection(lastQuote, ohlc[ohlc.length - 2], screenerRow, volumeRow, riskRow, data.signal),
    rankingsSection(id, extras, data),
    compositeSection(id, extras),
    marketContextSection(company, market, priceReturn),
    quotesSection(ohlc),
    technicalSection(data),
    technicalEventsSection(extras),
    riskSection(riskRow),
    statisticsSection(company, extras),
    insightsSection(id, extras),
    fundamentalsSection(fundamentals, lastQuote),
    fundamentalsMarketSection(id, extras),
    valuationModelSection(extras.valuationModel),
    statementsSection(extras.statements),
    accountsSection(data.accounts),
    dividendsSection(data.dividends),
    actionsSection(data.actions),
    ownershipSection(data),
    notesSection(data.notes?.notes),
    factorsSection(data.factors),
    factorsOverviewSection(company, market),
    newsSection(data),
    press.section,
    sectorFactors.section,
    reportsSection(data.reports),
    reportAnalysesSection(extras),
    documentsSection(market),
    bulletinsSection(company, market, startDate, endDate),
    liquiditySection(data.liquidity),
    orderBookSection(extras),
    backtestSection(extras),
    aiSection(data.aiAnalyses),
    chatSection(extras.chat),
    externalAnalysesSection(market),
    alertsSection(id, market),
    dailyQuotesSection(ohlc),
    texts,
    // En fin de dossier : les rubriques gardent leur numéro, et un assistant lit la consigne juste après les données.
    { title: 'Consigne d’analyse (prompt)', blocks: [paragraph('À donner tel quel à l’assistant qui analysera ce document (le bouton « Copier le prompt d’analyse » de l’application donne le même texte). Les lignes entre crochets sont à adapter.'), ...promptBlocks(companyPrompt(company.symbol, company.name, startDate, endDate))] },
  ].filter((section): section is DossierSection => section !== null && section.blocks.length > 0)

  sections.push({
    title: 'Limites de ce dossier',
    blocks: [
      {
        type: 'list',
        items: [
          ...press.limits,
          ...sectorFactors.limits,
          ...fullTexts.limits,
          ...emptySources(data, extras),
          ...marketLimits(market),
          'Une rubrique absente du sommaire signifie que l’application n’a aucune donnée à y mettre pour cette entreprise sur la période.',
          'Aucune analyse IA n’est lancée par l’export : seules celles déjà enregistrées sont reprises.',
          ...warnings.map((w) => `Indisponible au moment de l’export — ${w}`),
        ],
      },
    ],
  })

  return {
    symbol: company.symbol,
    name: company.name,
    startDate,
    endDate,
    generatedOn: todayIso(),
    meta: [
      `Période analysée : du ${startDate} au ${endDate}`,
      `Document généré le ${todayIso()} par BRVM Insights`,
      ...(company.sector_name ? [`Secteur : ${company.sector_name}`] : []),
      'Montants en FCFA sauf mention contraire. « — » : donnée absente.',
    ],
    sections,
    closes: ohlc.map((p) => ({ date: p.date, close: Number(p.close) })).filter((p) => Number.isFinite(p.close)),
    warnings,
  }
}

/** Ce qui a été demandé et a répondu « rien » : dit en clair, pour ne pas laisser croire à un oubli. */
function emptySources(data: DossierData, extras: ExtrasData): string[] {
  const empty: string[] = []
  if (extras.statements?.list?.groups && extras.statements.list.groups.every((g) => g.statements.length === 0)) empty.push('États financiers ligne à ligne : aucun état n’a été saisi pour cette entreprise.')
  if (extras.chat && extras.chat.length === 0) empty.push('Assistant IA : aucune conversation enregistrée pour cette entreprise.')
  if (extras.reportAnalyses && extras.reportAnalyses.length === 0) empty.push('Analyses de rapports : aucune analyse enregistrée pour cette entreprise.')
  if (extras.executionFlow?.intervals?.length === 0 && extras.snapshots?.snapshots?.length === 0) empty.push('Carnet d’ordres : aucun relevé ni flux d’exécution sur la période.')
  if (data.aiAnalyses && data.aiAnalyses.length === 0) empty.push('Analyses IA du tableau de bord : aucune enregistrée.')
  if (data.accounts !== undefined && safeHistory(data.accounts).lines.length === 0) empty.push('Comptes comparés N / N-1 : aucune ligne comptable enregistrée pour cette entreprise.')
  return empty
}

/** Les étiquettes de la société et, pour chacune, son guide d'étude en entier : le dossier doit se suffire. */
/**
 * Toutes les lignes de la vue « Comparaison N / N-1 » (onglet Fondamentaux), une table par fin de période
 * (septembre avec septembre, décembre avec décembre). Valeurs exactes, sans arrondi d'affichage : le dossier sert à recalculer.
 */
function accountsSection(raw: unknown): DossierSection | null {
  const history = withRatios(safeHistory(raw))
  if (history.lines.length === 0) return null
  const exact = (value: number | undefined, kind: string): string => {
    if (value === undefined) return '—'
    const shown = kind === 'montant' ? value / 1_000_000 : value
    return shown.toLocaleString('fr-FR', { maximumFractionDigits: 6 }).replace(/[\u00a0\u202f]/g, ' ')
  }
  const units: Record<string, string> = { montant: 'M FCFA', pourcentage: '%', nombre: 'nombre' }
  const blocks: DossierBlock[] = [
    paragraph(
      'Lignes publiées dans les rapports de la société pour la période N et la même période N-1, gardées année après année sous le libellé que la société leur donne. Les montants sont en millions de FCFA (M FCFA), les ratios en %. L’évolution compare les deux dernières années connues quand elles se suivent : en % pour un montant, en points (pt) pour un ratio. Origine : « rapport » = lu dans un rapport puis validé à l’écran, « saisie » = saisi ou corrigé à la main, « fondamentaux » = repris des chiffres de la section Fondamentaux (dernière analyse de chaque rapport ; montants ramenés en FCFA, ratios recalculés à partir des montants), « calcul » = calculé à partir des autres lignes. « (SYSCOHADA) » après un libellé : norme comptable du rapport, à ne pas comparer aux lignes de l’autre norme.',
    ),
  ]
  for (const group of periodGroups(history.periods)) {
    const rows: string[][] = []
    for (const section of ACCOUNT_SECTIONS) {
      for (const line of history.lines.filter((l) => l.section === section.id)) {
        const series = yearSeries(line, group.monthDay)
        if (series.length === 0) continue
        const byYear = new Map(series.map((point) => [point.year, point.value]))
        const sources = new Set(series.map((point) => (point.source === 'manuel' ? 'saisie' : point.source)))
        rows.push([
          section.label,
          line.label,
          units[line.value_kind] ?? '',
          ...group.years.map((year) => exact(byYear.get(year), line.value_kind)),
          formatChange(line.value_kind, change(line.value_kind, series[series.length - 2], series[series.length - 1])).replace(/[\u00a0\u202f]/g, ' '),
          [...sources].join(' et '),
        ])
      }
    }
    if (rows.length === 0) continue
    const highlights = highlightsOf(history, group.monthDay)
    blocks.push(subtitle(`${group.label} (${group.years.join(', ')})`))
    if (highlights && highlights.items.length > 0) {
      const tones = { vigilance: 'À surveiller', bon: 'Point fort', info: 'À savoir' }
      blocks.push(
        paragraph(`À retenir pour ${highlights.year}${highlights.norm ? ` (${highlights.norm})` : ''}, d’après des repères courants d’analyse financière :`),
        table(['Lecture', 'Constat'], highlights.items.map((item) => [tones[item.tone], item.text.replace(/[\u00a0\u202f]/g, ' ')])),
      )
    }
    blocks.push(table(['Rubrique', 'Ligne', 'Unité', ...group.years.map(String), 'Évolution', 'Origine'], rows))
  }
  return { title: 'Comptes comparés N / N-1', blocks }
}

function tagsSection(company: Company, data: DossierData, extras: ExtrasData, market: MarketData): DossierSection | null {
  const overview = data.tags
  if (!overview || !Array.isArray(overview.tags) || !Array.isArray(overview.links)) return null
  const assigned = assignedTags(overview, company.company_id)
  if (assigned.length === 0) return null
  const plain = (value: string | null) => (value ?? '—').replace(/[\u00a0\u202f]/g, ' ')
  const study = studyCompany(
    {
      company,
      accounts: data.accounts,
      fundamentals: data.fundamentals,
      keyFigures: extras.keyFigures,
      valuation: extras.valuationOverview,
      exit: extras.liquidityExit,
      risk: data.risk,
      riskPeriod: 'sur la période du dossier',
      factors: data.factors,
      sectorFactors: market.sectorFactors,
      signal: data.signal,
      orderBook: extras.orderRanking?.rows as StudySources['orderBook'],
      dividends: extras.dividendRanking?.rows,
      turnover: extras.shareTurnover,
    },
    assigned,
    todayIso(),
  )
  const { readings } = study
  const statuses = { vigilance: 'À surveiller', bon: 'Favorable', neutre: 'Neutre' }
  const labelled = (value: string): DossierBlock => paragraph(`${value} :`)
  const familyLabel = (id: string) => TAG_FAMILIES.find((f) => f.id === id)?.label ?? id
  const blocks: DossierBlock[] = [
    paragraph('Une étiquette dit comment étudier la société. « Automatique » : posée par une règle appliquée aux données, recalculée chaque jour ; « Choisie » : posée à la main.'),
    table(
      ['Étiquette', 'Famille', 'Ce qu’elle veut dire', 'Pourquoi ici', 'Origine'],
      assigned.map(({ tag, link }) => [tag.label, familyLabel(tag.family), text(tag.description), text(link.note), link.source === 'auto' ? 'Automatique' : 'Choisie']),
    ),
  ]
  if (readings.length > 0) {
    const summary = summarizeStudy(study)
    const points = (list: typeof summary.watch) => list.map((p) => plain(`${p.label} (${p.value}) : ${p.why.join(' ')}`))
    blocks.push(subtitle('Étude automatique'), paragraph(plain(`Avis : ${OPINION_LABELS[summary.opinion]}. ${summary.why}`)))
    if (summary.strengths.length > 0) blocks.push(labelled('Points forts'), { type: 'list', items: points(summary.strengths) })
    if (summary.watch.length > 0) blocks.push(labelled('Points de vigilance'), { type: 'list', items: points(summary.watch) })
    if (summary.advice.length > 0) blocks.push(labelled('Conseils'), { type: 'list', items: summary.advice.map(plain) })
    blocks.push(paragraph(LIMITS))
    blocks.push(
      subtitle('Lecture guidée : les indicateurs des guides, avec les chiffres de la société'),
      paragraph('Le même chiffre se lit différemment selon le type de société : la lecture est donnée guide par guide, d’après des repères courants. Un indicateur sans valeur n’a pas de chiffre dans l’application.'),
      table(
        ['Indicateur', 'Valeur', 'Précision', 'Lecture selon chaque guide'],
        readings.map((r) => [
          r.label,
          plain(r.value),
          plain(r.value === null ? r.missing : r.detail),
          plain(r.guides.flatMap((g) => (g.verdict ? [`${g.tag} : ${statuses[g.verdict.status]}. ${g.verdict.why}`] : [])).join(' / ') || null),
        ]),
      ),
    )
  }
  for (const { tag } of assigned) {
    const guide = STUDY_GUIDES[tag.code]
    if (!guide) continue
    blocks.push(
      subtitle(`Guide d’étude — ${tag.label}`),
      paragraph(guide.essence),
      labelled('À quoi on la reconnaît'),
      { type: 'list', items: guide.recognize },
      table(['N°', 'Question à se poser'], guide.study.map((line, index) => [String(index + 1), line])),
      table(['Indicateur', 'Ce qu’on en attend'], guide.indicators.map((i) => [i.label, i.hint])),
      labelled('Quand s’y intéresser'),
      { type: 'list', items: guide.buy },
      labelled('Quand s’en méfier ou alléger'),
      { type: 'list', items: guide.sell },
      labelled('Les pièges'),
      { type: 'list', items: guide.traps },
      paragraph(`Sur notre marché : ${guide.brvm}`),
    )
  }
  return { title: 'Étiquettes et guides d’étude', blocks }
}

function identitySection(company: Company, data: DossierData): DossierSection {
  const blocks: DossierBlock[] = []
  if (company.description) blocks.push(paragraph(company.description))
  if (company.products_services) blocks.push({ type: 'subtitle', text: 'Produits et services' }, paragraph(company.products_services))

  const currentPricing = data.pricing?.history.find((h) => h.valid_to === null) ?? data.pricing?.history[0]
  const profile: [string, string][] = [
    ['Code de cotation', company.symbol],
    ['Secteur', text(company.sector_name)],
    ['Activité saisonnière', company.is_seasonal ? (YES_NO[company.is_seasonal] ?? company.is_seasonal) : '—'],
    ['Saisonnalité, détail', text(company.seasonal_detail)],
    ['Société de négoce', company.is_trading_company ? `Oui${company.trading_classification_note ? ` — ${company.trading_classification_note}` : ''}` : '—'],
    ['Cyclicité', data.cyclicality ? CYCLICALITY[data.cyclicality.cyclicality_level] : '—'],
    ['Moteur du cycle', text(data.cyclicality?.cycle_driver)],
    ['Matière première de référence', text(data.cyclicality?.commodity_reference)],
    ['Prix fixés à l’international', currentPricing ? (YES_NO[currentPricing.pricing_level] ?? currentPricing.pricing_level) : '—'],
    ['Prix à l’international, détail', text(currentPricing?.explanation)],
  ]
  blocks.push(keyValues(profile))
  if (data.cyclicality?.notes) blocks.push(paragraph(data.cyclicality.notes))

  const months = data.seasonality?.months ?? []
  if (months.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Calendrier de saisonnalité' },
      table(['Mois', 'Activité', 'Remarque'], [...months].sort((a, b) => a.month - b.month).map((m) => [MONTHS[m.month - 1] ?? String(m.month), m.activity_level, text(m.note)])),
    )
  }
  return { title: 'Identité et activité', blocks }
}

function summarySection(
  lastQuote: OhlcPoint | undefined,
  previousQuote: OhlcPoint | undefined,
  screenerRow: ScreenerRow | undefined,
  volumeRow: VolumeRankingRow | undefined,
  riskRow: RiskMetricsRow | undefined,
  signal: CompanySignal | undefined,
): DossierSection {
  const marketCap = volumeRow?.shares_outstanding && lastQuote ? volumeRow.shares_outstanding * Number(lastQuote.close) : null
  return {
    title: 'Synthèse de la période',
    blocks: [
      keyValues([
        ['Dernier cours de clôture', lastQuote ? `${fcfa(lastQuote.close)} (${lastQuote.date})` : '—'],
        ['Clôture de la séance précédente', previousQuote ? `${fcfa(previousQuote.close)} (${previousQuote.date})` : '—'],
        ['Performance du cours sur la période', pctText(screenerRow?.period_performance_percent ?? riskRow?.net_return_percent)],
        ['Performance dividendes inclus', pctText(riskRow?.total_return_percent)],
        ['Performance de l’indice de référence', pctText(riskRow?.benchmark_return_percent)],
        ['Signal technique', signal ? `${signal.label}${signal.score !== null ? ` (score ${signal.score} sur une échelle de -2 à +2)` : ''}` : '—'],
        ['Liquidité', text(screenerRow?.liquidity ?? signal?.liquidity)],
        ['Rang dans le secteur sur la période', screenerRow?.sector_rank ? `${screenerRow.sector_rank} sur ${screenerRow.sector_size ?? '—'}` : '—'],
        ['Capitalisation boursière estimée', fcfa(marketCap)],
        ['Nombre de titres', num(volumeRow?.shares_outstanding, 0)],
        ['Volume échangé sur la période', num(volumeRow?.total_volume, 0)],
        ['Valeur échangée sur la période', fcfa(volumeRow?.total_turnover)],
        ['Part du capital échangée', percent(volumeRow?.turnover_percent)],
      ]),
      // Un export fait en séance reprend le dernier cours traité, pas la clôture : on le dit plutôt que de laisser deux cours se contredire.
      ...(lastQuote && lastQuote.date === todayIso()
        ? [paragraph(`Le dernier cours est celui du jour de l’export (${lastQuote.date}). Si le dossier a été produit avant la fin de la séance (vers 15 h), ce cours est provisoire : la clôture officielle peut différer, et avec elle la performance et les ratios calculés dessus.`)]
        : []),
    ],
  }
}

function quotesSection(ohlc: OhlcPoint[]): DossierSection | null {
  if (ohlc.length === 0) return null
  const closes = ohlc.map((p) => Number(p.close))
  const volumes = ohlc.map((p) => Number(p.volume))
  const high = ohlc.reduce((a, b) => (Number(b.high) > Number(a.high) ? b : a))
  const low = ohlc.reduce((a, b) => (Number(b.low) < Number(a.low) ? b : a))
  const moves = ohlc.filter((p) => numberOrNull(p.variation_percent) !== null)
  const best = moves.length ? moves.reduce((a, b) => (Number(b.variation_percent) > Number(a.variation_percent) ? b : a)) : null
  const worst = moves.length ? moves.reduce((a, b) => (Number(b.variation_percent) < Number(a.variation_percent) ? b : a)) : null

  const byMonth = new Map<string, OhlcPoint[]>()
  for (const point of ohlc) byMonth.set(point.date.slice(0, 7), [...(byMonth.get(point.date.slice(0, 7)) ?? []), point])
  const monthly = [...byMonth.entries()].map(([month, points]) => {
    const first = Number(points[0].open) || Number(points[0].close)
    const last = Number(points[points.length - 1].close)
    return [
      month,
      num(first),
      num(last),
      first > 0 ? pctText((last / first - 1) * 100) : '—',
      num(Math.max(...points.map((p) => Number(p.high)))),
      num(Math.min(...points.map((p) => Number(p.low)))),
      num(points.reduce((sum, p) => sum + Number(p.volume), 0), 0),
      String(points.length),
    ]
  })

  return {
    title: 'Cours et volumes',
    blocks: [
      keyValues([
        ['Séances de cotation', String(ohlc.length)],
        ['Premier cours de la période', `${fcfa(ohlc[0].close)} (${ohlc[0].date})`],
        ['Dernier cours de la période', `${fcfa(closes[closes.length - 1])} (${ohlc[ohlc.length - 1].date})`],
        ['Plus haut', `${fcfa(high.high)} (${high.date})`],
        ['Plus bas', `${fcfa(low.low)} (${low.date})`],
        ['Cours moyen', fcfa(closes.reduce((a, b) => a + b, 0) / closes.length)],
        ['Volume moyen par séance', num(volumes.reduce((a, b) => a + b, 0) / volumes.length, 0)],
        ['Séances sans échange', String(volumes.filter((v) => v <= 0).length)],
        ['Meilleure séance', best ? `${pctText(best.variation_percent)} (${best.date})` : '—'],
        ['Pire séance', worst ? `${pctText(worst.variation_percent)} (${worst.date})` : '—'],
      ]),
      { type: 'subtitle', text: 'Résumé mois par mois' },
      table(['Mois', 'Ouverture', 'Clôture', 'Variation', 'Plus haut', 'Plus bas', 'Volume', 'Séances'], monthly),
      paragraph('Le détail séance par séance figure en fin de document.'),
    ],
  }
}

function technicalSection(data: DossierData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const signal = data.signal
  if (signal) {
    blocks.push(
      keyValues([
        ['Signal', `${signal.label}${signal.score !== null ? ` (score ${signal.score})` : ''}`],
        ['Date du signal', text(signal.signal_date)],
        ['Indicateurs pris en compte', String(signal.indicators_used)],
        ['Signal en début de période', signal.label_start ? `${signal.label_start} (score ${signal.score_start ?? '—'})` : '—'],
        ['ATR 14 en % du cours', percent(signal.atr_relative_percent)],
        ['Confiance réduite par la faible liquidité', signal.confidence_penalized_by_liquidity ? 'Oui' : '—'],
      ]),
    )
    const details = Object.entries(signal.details ?? {})
    if (details.length > 0) {
      blocks.push(
        { type: 'subtitle', text: 'Lecture indicateur par indicateur' },
        table(
          ['Indicateur', 'Valeur', 'Sens', 'Explication'],
          details.map(([key, d]) => [SIGNAL_INDICATORS[key] ?? key, num(d.value), SIGNAL_SENSE[String(d.signal)] ?? String(d.signal), d.reason]),
        ),
      )
    }
  }
  const indicators = [...(data.indicators ?? [])].sort((a, b) => a.trading_date.localeCompare(b.trading_date))
  const last = indicators[indicators.length - 1]
  if (last) {
    blocks.push(
      { type: 'subtitle', text: `Indicateurs techniques au ${last.trading_date}` },
      keyValues([
        ['Moyenne mobile 10 séances', num(last.sma_10)],
        ['Moyenne mobile 20 séances', num(last.sma_20)],
        ['Moyenne mobile 50 séances', num(last.sma_50)],
        ['Moyenne mobile 200 séances', num(last.sma_200)],
        ['Moyenne exponentielle 10 séances', num(last.ema_10)],
        ['Moyenne exponentielle 20 séances', num(last.ema_20)],
        ['RSI 14 (Wilder)', num(last.rsi_14)],
        ['MACD', num(last.macd_line)],
        ['MACD, ligne de signal', num(last.macd_signal)],
        ['MACD, histogramme', num(last.macd_histogram)],
        ['Bollinger, bande haute', num(last.bb_upper)],
        ['Bollinger, bande médiane', num(last.bb_middle)],
        ['Bollinger, bande basse', num(last.bb_lower)],
        ['ATR 14', num(last.atr_14)],
        ['ADX 14', num(last.adx_14)],
        ['Stochastique %K', num(last.stoch_k)],
        ['Stochastique %D', num(last.stoch_d)],
        ['Taux de variation 12 séances', percent(last.roc_12)],
        ['OBV', num(last.obv, 0)],
        ['VWAP du jour', num(last.vwap)],
      ]),
    )
  }
  return blocks.length > 0 ? { title: 'Analyse technique', blocks } : null
}

function riskSection(row: RiskMetricsRow | undefined): DossierSection | null {
  if (!row) return null
  const blocks: DossierBlock[] = []
  if (row.insufficient_history) blocks.push(paragraph('Historique trop court sur la période : ces mesures sont à lire avec prudence.'))
  blocks.push(
    keyValues([
      ['Séances de la période', String(row.trading_days)],
      ['Performance du cours', pctText(row.net_return_percent)],
      ['Performance dividendes inclus', pctText(row.total_return_percent)],
      ['Dont dividendes', pctText(row.dividends_percent)],
      ['Performance annualisée', pctText(row.cagr_percent)],
      ['Indice de référence', pctText(row.benchmark_return_percent)],
      ['Indice de référence, dividendes inclus', pctText(row.benchmark_total_return_percent)],
      ['Volatilité annualisée', percent(row.annualized_volatility_percent)],
      ['Ratio de Sharpe', num(row.sharpe_ratio)],
      ['Ratio de Sortino', num(row.sortino_ratio)],
      ['Plus forte baisse depuis un sommet', row.max_drawdown_percent !== null ? `${pctText(row.max_drawdown_percent)} (du ${dateOnly(row.max_drawdown_peak_date)} au ${dateOnly(row.max_drawdown_trough_date)})` : '—'],
      ['Ratio de Calmar', num(row.calmar_ratio)],
      ['Perte journalière dépassée 1 jour sur 20 (VaR 95 %)', pctText(row.var_percent)],
      ['Perte moyenne de ces pires jours (CVaR 95 %)', pctText(row.cvar_percent)],
      ['Asymétrie des variations', num(row.skewness)],
      ['Excès de kurtosis', num(row.excess_kurtosis)],
      ['Bêta face à l’indice', row.beta !== null ? `${num(row.beta)} (sur ${row.beta_common_days} séances communes)` : '—'],
    ]),
  )
  return { title: 'Performance et risque', blocks }
}

/** Une seule analyse par rapport : la plus récente. Une analyse refaite ne doit pas laisser l'ancienne dans l'historique. */
function latestPerReport(rows: FundamentalsRow[]): FundamentalsRow[] {
  const best = new Map<number, FundamentalsRow>()
  for (const row of rows) {
    const kept = best.get(row.source_report_id)
    if (!kept || (row.source_analysis_id ?? 0) > (kept.source_analysis_id ?? 0)) best.set(row.source_report_id, row)
  }
  return rows.filter((row) => best.get(row.source_report_id) === row)
}

const ratio = (a: number | null | undefined, b: number | null | undefined): number | null => (a != null && b != null && b !== 0 ? a / b : null)
const billions = (v: number): string => `${num(v / 1e9)} Md FCFA`

/**
 * Chiffres par action. Quand le rapport ne donne pas le nombre de titres, on prend
 * celui de la fiche société et on recalcule : chaque valeur recalculée est marquée,
 * pour qu'elle ne passe pas pour un chiffre du rapport.
 */
function perShare(latest: FundamentalsRow, lastClose: number | null) {
  const fromReport = latest.shares_outstanding
  const shares = fromReport ?? latest.company_shares_outstanding ?? null
  const price = latest.market_price
  let computed = fromReport === null && shares !== null
  const pick = (reported: number | null, fallback: number | null): number | null => {
    if (reported !== null) return reported
    if (fallback !== null) computed = true
    return fallback
  }
  const eps = pick(latest.eps, ratio(latest.net_income, shares))
  const bookValue = pick(latest.book_value_per_share, ratio(latest.total_equity, shares))
  const marketCap = pick(latest.market_cap, shares !== null && price !== null ? shares * price : null)
  const enterpriseValue = pick(latest.enterprise_value, marketCap !== null && latest.total_debt !== null && latest.cash_position !== null ? marketCap + latest.total_debt - latest.cash_position : null)
  // Un PER n'a de sens qu'avec un bénéfice positif.
  const positiveEps = eps !== null && eps > 0 ? eps : null
  return {
    shares,
    computed: () => computed,
    eps,
    bookValue,
    marketCap,
    enterpriseValue,
    pe: pick(latest.pe_ratio, ratio(price, positiveEps)),
    priceToBook: pick(latest.price_to_book, ratio(price, bookValue !== null && bookValue > 0 ? bookValue : null)),
    priceToSales: pick(latest.price_to_sales, ratio(marketCap, latest.revenue)),
    evToEbitda: pick(latest.ev_to_ebitda, ratio(enterpriseValue, latest.ebitda !== null && latest.ebitda > 0 ? latest.ebitda : null)),
    fcfYield: pick(latest.fcf_yield_percent, marketCap !== null && latest.free_cash_flow !== null && marketCap !== 0 ? (latest.free_cash_flow / marketCap) * 100 : null),
    peAtLastClose: lastClose !== null && lastClose !== price ? ratio(lastClose, positiveEps) : null,
    priceToBookAtLastClose: lastClose !== null && lastClose !== price ? ratio(lastClose, bookValue !== null && bookValue > 0 ? bookValue : null) : null,
  }
}

/** Ce qu'un lecteur doit contrôler avant de se fier aux chiffres : les pièges que l'application sait reconnaître. */
function fundamentalsChecks(latest: FundamentalsRow, superseded: number): string[] {
  const checks: string[] = []
  if (latest.net_debt !== null && latest.bank_overdrafts == null) {
    checks.push('Dette nette : calculée comme dette financière moins trésorerie active. La trésorerie passive (découverts, concours bancaires) n’est pas extraite des rapports : si le bilan en porte, la dette nette réelle est plus élevée d’autant. À reprendre dans le bilan en annexe.')
  }
  if (latest.operating_cash_flow !== null && latest.ebitda !== null && latest.operating_cash_flow > 0 && latest.operating_cash_flow > 2 * Math.max(latest.ebitda, 0)) {
    checks.push(
      `Flux de trésorerie : le flux d’exploitation (${billions(latest.operating_cash_flow)}) dépasse largement l’EBITDA (${billions(latest.ebitda)}). L’écart vient en général de la variation du besoin en fonds de roulement (dettes fournisseurs, avances reçues), qui ne se répète pas d’une année à l’autre. Le flux de trésorerie disponible affiché en profite : ${latest.free_cash_flow_before_working_capital != null ? `hors cette variation, il est de ${billions(latest.free_cash_flow_before_working_capital)}` : 'le recalculer hors variation du besoin en fonds de roulement avec le tableau de flux en annexe'}.`,
    )
  }
  if (latest.operating_income !== null && latest.net_income !== null && latest.operating_income < 0 && latest.net_income > 0) {
    checks.push('Résultat d’exploitation négatif mais résultat net positif : le bénéfice vient du résultat financier ou d’éléments hors exploitation, pas du métier.')
  }
  if (latest.interest_coverage_ebit != null && latest.interest_coverage_ebitda != null && latest.interest_coverage_ebit < 1 && latest.interest_coverage_ebitda >= 1) {
    checks.push('Couverture des intérêts : suffisante avec l’EBITDA, insuffisante avec le résultat d’exploitation. C’est la seconde qui dit si l’activité paie ses intérêts une fois l’usure des équipements comptée.')
  }
  if (latest.receivable_days !== null && latest.receivable_days > 365) {
    checks.push(`Délai clients de ${num(latest.receivable_days, 0)} jours, soit plus d’un an : le poste retenu inclut probablement d’autres créances que les clients. À vérifier dans le bilan.`)
  }
  if (latest.net_income_growth_percent !== null && Math.abs(latest.net_income_growth_percent) >= 80) {
    checks.push(`Résultat net en variation de ${pctText(latest.net_income_growth_percent)} sur un an : chercher l’élément exceptionnel (cession, produit financier, provision) dans l’un des deux exercices avant de raisonner sur un PER.`)
  }
  if (superseded > 0) {
    checks.push(`${superseded} analyse(s) plus ancienne(s) d’un même rapport ont été écartées de cette rubrique : seule la plus récente de chaque rapport est gardée.`)
  }
  return checks
}

function fundamentalsSection(allRows: FundamentalsRow[], lastQuote?: OhlcPoint): DossierSection | null {
  const rows = latestPerReport(allRows)
  const latest = rows[0]
  if (!latest) return null
  const closeValue = Number(lastQuote?.close)
  const lastClose = lastQuote && Number.isFinite(closeValue) ? closeValue : null
  const share = perShare(latest, lastClose)
  // L'astérisque marque ce que l'application a calculé à la place du rapport.
  const star = (reported: number | null, shown: string): string => (reported === null && shown !== '—' ? `${shown} *` : shown)
  // La valeur extraite ne dit pas sa base : on ne la garde que si elle ne correspond à aucune des deux recalculées.
  const extracted = latest.interest_coverage_ratio
  const sameAs = (v: number | null | undefined): boolean => extracted !== null && v != null && Math.abs(extracted - v) < 0.05
  const knownBase = sameAs(latest.interest_coverage_ebit) || sameAs(latest.interest_coverage_ebitda)
  const coverage: [string, string][] =
    latest.interest_coverage_ebit != null || latest.interest_coverage_ebitda != null
      ? [
          ['Charge d’intérêts', fcfa(latest.interest_expense)],
          ['Couverture des intérêts par le résultat d’exploitation', num(latest.interest_coverage_ebit)],
          ['Couverture des intérêts par l’EBITDA', num(latest.interest_coverage_ebitda)],
          ...(extracted !== null && !knownBase ? [['Couverture des intérêts lue dans le rapport (base non précisée)', num(extracted)] as [string, string]] : []),
        ]
      : [['Couverture des intérêts (base non précisée : résultat d’exploitation ou EBITDA)', num(extracted)]]
  const blocks: DossierBlock[] = [
    paragraph(
      `Source : ${latest.source_report_title} (${latest.source_report_type}, publié le ${dateOnly(latest.source_publish_date)}). Cours retenu pour les ratios : ${fcfa(latest.market_price)} au ${dateOnly(latest.market_context_date)}.`,
    ),
    { type: 'subtitle', text: 'Activité et rentabilité' },
    keyValues([
      ['Chiffre d’affaires', fcfa(latest.revenue)],
      ['Chiffre d’affaires de l’exercice précédent', fcfa(latest.revenue_prior_year)],
      ['Croissance du chiffre d’affaires', pctText(latest.revenue_growth_percent)],
      ['Marge brute', percent(latest.gross_margin_percent)],
      ['Résultat d’exploitation', fcfa(latest.operating_income)],
      ['Marge d’exploitation', percent(latest.operating_margin_percent)],
      ['EBITDA', fcfa(latest.ebitda)],
      ['Marge d’EBITDA', percent(latest.ebitda_margin_percent)],
      ['Résultat net', fcfa(latest.net_income)],
      ['Résultat net de l’exercice précédent', fcfa(latest.net_income_prior_year)],
      ['Croissance du résultat net', pctText(latest.net_income_growth_percent)],
      ['Marge nette', percent(latest.net_margin_percent)],
      ['Rentabilité des capitaux propres (ROE)', percent(latest.roe_percent)],
      ['Rentabilité de l’actif (ROA)', percent(latest.roa_percent)],
    ]),
    { type: 'subtitle', text: 'Bilan, dette et liquidité' },
    keyValues([
      ['Capitaux propres', fcfa(latest.total_equity)],
      ['Dette financière', fcfa(latest.total_debt)],
      ['Trésorerie active', fcfa(latest.cash_position)],
      ...(latest.bank_overdrafts != null
        ? ([
            ['Trésorerie passive (découverts, concours bancaires)', fcfa(latest.bank_overdrafts)],
            ['Dette nette (trésorerie passive comprise)', fcfa(latest.net_debt_with_overdrafts)],
          ] as [string, string][])
        : ([['Dette nette (hors trésorerie passive)', fcfa(latest.net_debt)]] as [string, string][])),
      ['Dette / capitaux propres', num(latest.debt_to_equity)],
      ['Dette nette / EBITDA', num(latest.net_debt_to_ebitda)],
      ...coverage,
      ['Liquidité générale', num(latest.current_ratio)],
      ['Liquidité réduite', num(latest.quick_ratio)],
      ['Fonds de roulement', fcfa(latest.working_capital)],
      ['Délai clients (jours)', num(latest.receivable_days, 0)],
      ['Délai fournisseurs (jours)', num(latest.payable_days, 0)],
      ['Rotation des stocks (jours)', num(latest.inventory_days, 0)],
      ['Flux de trésorerie d’exploitation', fcfa(latest.operating_cash_flow)],
      ['Investissements', fcfa(latest.capex)],
      ['Flux de trésorerie disponible (variation du besoin en fonds de roulement incluse)', fcfa(latest.free_cash_flow)],
      ...(latest.cash_flow_before_working_capital != null
        ? ([
            ['Capacité d’autofinancement (flux d’exploitation avant variation du besoin en fonds de roulement)', fcfa(latest.cash_flow_before_working_capital)],
            ['Apport de la variation du besoin en fonds de roulement', fcfa(latest.working_capital_cash_effect)],
            ['Flux de trésorerie disponible hors variation du besoin en fonds de roulement', fcfa(latest.free_cash_flow_before_working_capital)],
          ] as [string, string][])
        : []),
    ]),
    { type: 'subtitle', text: 'Par action et valorisation' },
    keyValues([
      ['Nombre de titres', star(latest.shares_outstanding, num(share.shares, 0))],
      ['Flottant', percent(latest.free_float_percent)],
      ['Capitalisation', star(latest.market_cap, fcfa(share.marketCap))],
      ['Valeur d’entreprise', star(latest.enterprise_value, fcfa(share.enterpriseValue))],
      ['Bénéfice par action', star(latest.eps, fcfa(share.eps, 2))],
      ['Actif net par action', star(latest.book_value_per_share, fcfa(share.bookValue, 2))],
      // Figé au cours du jour de l'analyse : le PER officiel du jour est dans la rubrique de valorisation BRVM.
      [`PER au cours retenu (${fcfa(latest.market_price)})`, star(latest.pe_ratio, num(share.pe))],
      ...(share.peAtLastClose !== null && lastQuote ? [[`PER au dernier cours de clôture (${fcfa(lastClose)}, ${lastQuote.date})`, `${num(share.peAtLastClose)} *`] as [string, string]] : []),
      ['PER médian du secteur (rapports)', latest.sector_median_pe_ratio !== null ? `${num(latest.sector_median_pe_ratio)} (écart ${pctText(latest.pe_ratio_vs_sector_percent, 0)}, ${latest.sector_peer_count} sociétés)` : '—'],
      ['Cours / actif net', star(latest.price_to_book, num(share.priceToBook))],
      ...(share.priceToBookAtLastClose !== null ? [['Cours / actif net au dernier cours de clôture', `${num(share.priceToBookAtLastClose)} *`] as [string, string]] : []),
      ['Cours / chiffre d’affaires', star(latest.price_to_sales, num(share.priceToSales))],
      ['VE / EBITDA', star(latest.ev_to_ebitda, num(share.evToEbitda))],
      ['PEG', num(latest.peg_ratio)],
      ['Rendement du flux de trésorerie disponible', star(latest.fcf_yield_percent, percent(share.fcfYield))],
      ['Dividende par action', fcfa(latest.dividend_per_share, 2)],
      ['Rendement du dividende à la date du rapport', percent(latest.dividend_yield_percent)],
      ['Rendement médian du secteur (rapports)', percent(latest.sector_median_dividend_yield_percent)],
      ['Taux de distribution', percent(latest.payout_ratio_percent)],
      ['Couverture du dividende', num(latest.dividend_coverage)],
    ]),
  ]
  if (share.computed()) {
    blocks.push(
      paragraph(
        `* Calculé par l’application, et non lu dans le rapport${latest.shares_outstanding === null && share.shares !== null ? `, avec le nombre de titres de la fiche société (${num(share.shares, 0)}). Ce nombre est celui d’aujourd’hui : après un fractionnement ou une augmentation de capital postérieurs à la clôture des comptes, les chiffres par action sont à corriger` : ''}.`,
      ),
    )
  }
  if (latest.valuation_verdict) {
    blocks.push(paragraph(`Verdict de valorisation tiré du rapport seul : ${latest.valuation_verdict}.${latest.valuation_rationale ? ` ${latest.valuation_rationale}` : ''}`))
  }
  const checks = fundamentalsChecks(latest, allRows.length - rows.length)
  if (checks.length > 0) blocks.push({ type: 'subtitle', text: 'Points à vérifier avant d’utiliser ces chiffres' }, { type: 'list', items: checks })
  const growth: [string, FundamentalsRow['revenue_cagr']][] = [
    ['Chiffre d’affaires', latest.revenue_cagr],
    ['Résultat net', latest.net_income_cagr],
    ['Dividende', latest.dividend_cagr],
  ]
  const growthRows = growth.filter(([, c]) => c && c.cagr_percent !== null).map(([label, c]) => [label, pctText(c.cagr_percent), `${dateOnly(c.start_date)} → ${dateOnly(c.end_date)}`])
  if (growthRows.length > 0) blocks.push({ type: 'subtitle', text: 'Croissance annuelle moyenne' }, table(['Poste', 'Par an', 'Période'], growthRows))

  if (rows.length > 1) {
    blocks.push(
      { type: 'subtitle', text: 'Historique par rapport publié' },
      table(
        ['Publié le', 'Type', 'Chiffre d’affaires', 'Résultat net', 'Marge nette', 'ROE', 'PER', 'Dividende par action'],
        rows.map((r) => [dateOnly(r.source_publish_date), r.source_report_type, num(r.revenue, 0), num(r.net_income, 0), percent(r.net_margin_percent), percent(r.roe_percent), num(r.pe_ratio), num(r.dividend_per_share)]),
      ),
    )
  }
  return { title: 'Fondamentaux', blocks }
}

function dividendsSection(dividends: DividendHistory | undefined): DossierSection | null {
  if (!dividends || dividends.series.length === 0) return null
  return {
    title: 'Dividendes',
    blocks: [
      keyValues([
        ['Paiements sur 5 ans', String(dividends.payments)],
        ['Total versé par action', fcfa(dividends.total_amount, 2)],
        ['Cours de référence', fcfa(dividends.last_price)],
      ]),
      table(
        ['Date', 'Montant net par action', 'Rendement', 'Description'],
        [...dividends.series].sort((a, b) => b.event_date.localeCompare(a.event_date)).map((d) => [d.event_date, fcfa(d.amount, 2), percent(d.yield_percent), text(d.description)]),
      ),
      ...(dividends.note ? [paragraph(dividends.note)] : []),
    ],
  }
}

function actionsSection(result: CorporateActionsListResult | undefined): DossierSection | null {
  const actions = result?.actions ?? []
  if (actions.length === 0) return null
  return {
    title: 'Opérations sur titres',
    blocks: [
      table(
        ['Date', 'Type', 'Montant', 'Description'],
        [...actions]
          .sort((a, b) => (b.event_date ?? '').localeCompare(a.event_date ?? ''))
          .map((a) => [dateOnly(a.event_date), ACTION_TYPES[a.action_type] ?? a.action_type, numberOrNull(a.amount) !== null ? `${num(a.amount)} ${a.currency}` : '—', text(a.description)]),
      ),
    ],
  }
}

function ownershipSection(data: DossierData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const shareholders = data.shareholders?.shareholders ?? []
  if (shareholders.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Actionnariat' },
      table(
        ['Actionnaire', 'Type', 'Part du capital', 'Actionnaire de référence', 'Depuis', 'Source'],
        [...shareholders]
          .sort((a, b) => (numberOrNull(b.ownership_percent) ?? 0) - (numberOrNull(a.ownership_percent) ?? 0))
          .map((s) => [s.shareholder_name, SHAREHOLDER_TYPES[s.shareholder_type], percent(s.ownership_percent), s.is_reference_shareholder ? 'Oui' : '—', dateOnly(s.valid_from), text(s.source_note)]),
      ),
    )
  }
  const subsidiaries = data.subsidiaries?.subsidiaries ?? []
  if (subsidiaries.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Filiales et participations' },
      table(['Filiale', 'Pays', 'Détention', 'Cotée sous', 'Description'], subsidiaries.map((s) => [s.subsidiary_name, text(s.country), percent(s.ownership_percent), text(s.linked_company_symbol), text(s.description)])),
    )
  }
  const positions = data.positions?.positions ?? []
  if (positions.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Position de marché' },
      table(['Périmètre', 'Catégorie', 'Rang', 'Part de marché', 'Source'], positions.map((p) => [p.scope, p.category, p.rank_label, percent(p.market_share_percent), text(p.source_note)])),
    )
  }
  const relationships = data.relationships?.relationships ?? []
  if (relationships.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Relations d’affaires' },
      table(['Type', 'Contrepartie', 'Description', 'Depuis'], relationships.map((r) => [RELATIONSHIP_TYPES[r.relationship_type], r.counterparty_name, text(r.description), dateOnly(r.since_date)])),
    )
  }
  return blocks.length > 0 ? { title: 'Actionnariat, groupe et position de marché', blocks } : null
}

function notesSection(notes: CompanyAnalysisNote[] | undefined): DossierSection | null {
  const active = (notes ?? []).filter((n) => n.is_active)
  if (active.length === 0) return null
  const blocks: DossierBlock[] = []
  for (const type of Object.keys(NOTE_TYPES) as CompanyAnalysisNote['note_type'][]) {
    const items = active.filter((n) => n.note_type === type).sort((a, b) => a.display_order - b.display_order).map((n) => n.content)
    if (items.length > 0) blocks.push({ type: 'subtitle', text: NOTE_TYPES[type] }, { type: 'list', items })
  }
  return { title: 'Notes d’analyse', blocks }
}

function factorsSection(factors: CompanyMarketFactorsData | undefined): DossierSection | null {
  if (!factors || factors.exposures.length === 0) return null
  return {
    title: 'Facteurs externes (matières premières, dollar)',
    blocks: [
      table(
        ['Facteur', 'Rôle', 'Variation 3 mois (FCFA)', 'Variation 12 mois (FCFA)', 'Pression actuelle', 'Lien observé sur le cours', 'Pourquoi'],
        factors.exposures.map((e) => [
          e.factor_name,
          ROLES[e.role],
          pctText(e.change_3m_percent, 1),
          pctText(e.change_12m_percent, 1),
          PRESSURES[e.pressure],
          !e.best_correlation ? 'Historique trop court' : !e.best_correlation.significant ? `Aucun lien net (${e.best_correlation.n} mois)` : `Corrélation ${num(e.best_correlation.r)} avec ${e.best_lag ?? 0} mois de décalage`,
          e.rationale,
        ]),
      ),
    ],
  }
}

function newsSection(data: DossierData): DossierSection | null {
  const blocks: DossierBlock[] = []
  const news = data.factors?.news ?? []
  if (news.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Presse financière' },
      table(['Date', 'Titre', 'Source', 'Lien'], news.map((n) => [dateOnly(n.published_at), n.title, SOURCES[n.source] ?? n.source, n.url])),
    )
  }
  const events = data.events?.events ?? []
  if (events.length > 0) {
    blocks.push(
      { type: 'subtitle', text: 'Journal d’événements' },
      table(
        ['Date', 'Événement', 'Description', 'Impact jugé', 'Source'],
        events.map((e) => [dateOnly(e.event_date), e.title, e.description, e.impact_assessment ? IMPACTS[e.impact_assessment] : '—', text(e.source_url)]),
      ),
    )
  }
  const announcements = [...(data.announcements?.announcements ?? [])].sort((a, b) => (b.publish_date ?? '').localeCompare(a.publish_date ?? ''))
  if (announcements.length > 0) {
    blocks.push(
      { type: 'subtitle', text: `Annonces officielles BRVM (${announcements.length})` },
      table(['Date', 'Type', 'Titre', 'Lien'], announcements.map((a) => [dateOnly(a.publish_date), a.announcement_type, a.title, a.file_url])),
    )
  }
  return blocks.length > 0 ? { title: 'Actualité, événements et annonces', blocks } : null
}

function reportsSection(reports: ReportSummary[] | undefined): DossierSection | null {
  if (!reports || reports.length === 0) return null
  const sorted = [...reports].sort((a, b) => (b.publish_date ?? '').localeCompare(a.publish_date ?? ''))
  return {
    title: `Rapports financiers disponibles (${sorted.length})`,
    blocks: [table(['Publié le', 'Type', 'Titre', 'Analyses IA', 'Lien'], sorted.map((r) => [dateOnly(r.publish_date), r.report_type, r.title, String(r.analyses_count), r.file_url]))],
  }
}

function liquiditySection(liquidity: LiquidityScoreResult | undefined): DossierSection | null {
  if (!liquidity || liquidity.score === null) return null
  const subScores = Object.entries(liquidity.sub_scores ?? {}).map(([key, value]) => [key.replace(/_/g, ' '), value !== null ? `${num(value, 0)} / 100` : '—', liquidity.weights?.[key] !== undefined ? `${num(liquidity.weights[key], 0)} %` : '—'])
  return {
    title: 'Liquidité du carnet d’ordres',
    blocks: [
      keyValues([
        ['Score de liquidité', `${num(liquidity.score, 0)} / 100`],
        ['Verdict', text(liquidity.verdict)],
        ['Part du score réellement calculée', percent(liquidity.coverage_percent, 0)],
      ]),
      ...(subScores.length > 0 ? [table(['Composante', 'Note', 'Poids'], subScores)] : []),
    ],
  }
}

function aiSection(analyses: ChartAnalysisResult[] | undefined): DossierSection | null {
  const successful = (analyses ?? []).filter((a) => a.status === 'success' && a.summary).slice(0, 3)
  if (successful.length === 0) return null
  const blocks: DossierBlock[] = [paragraph('Analyses rédigées par un modèle d’IA à partir des données de l’application. À lire comme un avis, pas comme un fait.')]
  for (const analysis of successful) {
    blocks.push({ type: 'subtitle', text: `${dateOnly(analysis.created_at)} — ${analysis.model}${analysis.period ? ` — ${analysis.period}` : ''}` }, paragraph(analysis.summary ?? ''))
    if (analysis.key_observations?.length) blocks.push({ type: 'list', items: analysis.key_observations })
    if (analysis.notable_points?.length) blocks.push({ type: 'list', items: analysis.notable_points })
  }
  return { title: 'Analyses IA enregistrées', blocks }
}

function dailyQuotesSection(ohlc: OhlcPoint[]): DossierSection | null {
  if (ohlc.length === 0) return null
  return {
    title: 'Annexe — cotations séance par séance',
    blocks: [
      table(
        ['Date', 'Ouverture', 'Plus haut', 'Plus bas', 'Clôture', 'Variation', 'Volume', 'Valeur échangée'],
        [...ohlc].reverse().map((p) => [p.date, num(p.open), num(p.high), num(p.low), num(p.close), pctText(p.variation_percent), num(p.volume, 0), num(p.turnover, 0)]),
      ),
    ],
  }
}

/** Une cellule ne doit ni casser le tableau (« | », retour à la ligne) ni disparaître quand elle est vide. */
function markdownCell(value: string): string {
  const cleaned = value.replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim()
  return cleaned === '' ? '—' : cleaned
}

export function companyDossierToMarkdown(dossier: CompanyDossier): string {
  const lines: string[] = [`# ${dossier.symbol} — ${dossier.name}`, '', ...dossier.meta.map((m) => `- ${m}`), '', '## Sommaire', '']
  dossier.sections.forEach((section, index) => lines.push(`${index + 1}. ${section.title}`))
  lines.push('')
  dossier.sections.forEach((section, index) => {
    lines.push(`## ${index + 1}. ${section.title}`, '')
    for (const block of section.blocks) {
      if (block.type === 'paragraph') lines.push(block.text.trim(), '')
      else if (block.type === 'subtitle') lines.push(`### ${block.text}`, '')
      else if (block.type === 'list') lines.push(...block.items.map((item) => `- ${item.replace(/\r?\n+/g, ' ').trim()}`), '')
      else if (block.type === 'table' && block.rows.length > 0) {
        lines.push(`| ${block.headers.map(markdownCell).join(' | ')} |`, `|${block.headers.map(() => '---').join('|')}|`)
        for (const row of block.rows) lines.push(`| ${row.map(markdownCell).join(' | ')} |`)
        lines.push('')
      }
    }
  })
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

export function dossierFileName(dossier: CompanyDossier, extension: 'md' | 'pdf'): string {
  return `dossier_${dossier.symbol}_${dossier.startDate}_${dossier.endDate}.${extension}`
}
