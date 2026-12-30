import { callApi } from './apiClient'
import { num, paragraph, pctText, percent, promptBlocks, subtitle, table } from './dossierModel'
import type { CompanyDossier, DossierBlock, DossierSection } from './dossierModel'
import { formatChange, formatValue } from './accountLines'
import { fmt, todayIso } from './format'
import { withAccounts, type AccountPeriod, type AccountsOverview } from './leaderAccounts'
import { columnsFor, display, exitText } from './leaderColumns'
import { bucketUnit, summarize, toBuckets, type LeaderHistoryData, type SectorHistory } from './leaderHistory'
import { EXCEPTIONAL_YIELD, LIMIT_WINDOW, PARTICIPATION_PERCENT, withInsights } from './leaderInsights'
import { RSI_HIGH, RSI_LOW, applyFilters, checkLeader, withScreening, type LeaderFilters } from './leaderScreening'
import { leadersPrompt } from './leadersPrompt'
import { SHADES, sectorShadeRgb } from './sectorColors'
import {
  CRITERIA, criterionValue, groupBySector, isScore, leaderAnalysisParameters, rankCompanies, sectorLeaderIds, withPeriod, withoutFundamentals,
  type LeaderCompany, type LeaderCriterion, type PeriodPerformance, type SectorLeadersOverview,
} from './sectorLeaders'
import { errorMessage } from './toast'
import type { ChartAnalysisResult, CompositeScoreRow, LimitStreaks, LiquidityExit, ScreenerRow, ValuationOverview } from './types'

/**
 * Export de l'écran « Leaders par secteur » : tous les classements, toutes les
 * sociétés et tout l'historique de la période, sans plafond, quels que soient
 * le critère et les filtres affichés. Même modèle que le dossier d'entreprise,
 * donc mêmes rendus Markdown et PDF.
 */

/** Ce que l'écran montre au moment de l'export : rappelé dans le document, sans rien retirer du reste. */
export interface LeadersSelection {
  criterion: LeaderCriterion
  filters: LeaderFilters
  /** Montant à placer, en FCFA. */
  amount: number
}

export interface LeadersData {
  overview: SectorLeadersOverview
  accounts?: AccountsOverview
  period?: PeriodPerformance
  screener?: ScreenerRow[]
  composite?: CompositeScoreRow[]
  valuation?: ValuationOverview
  limits?: LimitStreaks
  exit?: LiquidityExit
  history?: LeaderHistoryData
  analyses?: SavedAnalysis[]
}

export interface SavedAnalysis {
  criterion: LeaderCriterion
  /** Analyse des leaders restés après les filtres, et non des leaders de toute la cote. */
  filtered: boolean
  result: ChartAnalysisResult
}

/** Nombre de changements récents renvoyés par l'API. */
const RECENT_CHANGES = 30

const clean = (value: string): string => value.replace(/[\u202F\u00A0\u2009\u2007]/g, ' ')
const dense = (headers: string[], rows: string[][]): DossierBlock => ({ type: 'table', headers, rows: rows.map((row) => row.map(clean)), dense: true })
const list = (items: string[]): DossierBlock => ({ type: 'list', items: items.map(clean) })
const longDate = (iso: string): string => new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
const dateTime = (seconds: number): string => clean(new Date(seconds * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }))
const labelOf = (criterion: LeaderCriterion): string => CRITERIA.find((c) => c.value === criterion)!.label
const plural = (n: number, one: string): string => `${n} ${one}${n > 1 ? 's' : ''}`
const sectorOf = (company: { sector: string | null }): string => company.sector ?? 'Sans secteur'

function enrich(data: LeadersData): LeaderCompany[] {
  return withInsights(
    withScreening(withPeriod(withAccounts(data.overview.companies, data.accounts), data.period), data.screener, data.composite),
    data.valuation,
    data.limits,
    data.exit,
  )
}

export async function loadLeadersDossier(startDate: string, endDate: string, selection: LeadersSelection): Promise<CompanyDossier> {
  const dates = { start_date: startDate, end_date: endDate }
  const warnings: string[] = []
  const optional = async <T>(label: string, request: Promise<T>): Promise<T | undefined> => {
    try {
      return await request
    } catch (e) {
      warnings.push(`${label} : ${errorMessage(e)}`)
      return undefined
    }
  }
  // Le classement est l'objet de l'export : s'il manque, l'export échoue. Le reste est signalé dans le document.
  const [overview, period, screener, composite, valuation, limits, exit, history, accounts] = await Promise.all([
    callApi<SectorLeadersOverview>('api_sector_leaders.php', 'overview'),
    optional('Performance entre les deux dates', callApi<PeriodPerformance>('api_sector_leaders.php', 'period', dates)),
    optional('RSI', callApi<ScreenerRow[]>('api_screener.php', 'screen', dates)),
    optional('Signal technique et score composite', callApi<CompositeScoreRow[]>('api_composite_score.php', 'compute', dates)),
    optional('PER et rendement du bulletin officiel', callApi<ValuationOverview>('api_market_insights.php', 'valuation_overview', {})),
    optional('Séances à la limite de ±7,5 %', callApi<LimitStreaks>('api_market_insights.php', 'limit_streaks', { sessions: LIMIT_WINDOW })),
    optional('Temps pour revendre', callApi<LiquidityExit>('api_market_insights.php', 'liquidity_exit', { amount: selection.amount, participation_percent: PARTICIPATION_PERCENT })),
    optional('Historique des leaders', callApi<LeaderHistoryData>('api_sector_leaders.php', 'history', dates)),
    optional('Comptes des sociétés', callApi<AccountsOverview>('api_sector_leaders.php', 'accounts')),
  ])
  if (overview.companies.length === 0) throw new Error('aucune société classée pour le moment.')
  const data: LeadersData = { overview, period, screener, composite, valuation, limits, exit, history, accounts }

  // Analyses déjà enregistrées pour les leaders d'aujourd'hui : aucune n'est lancée ici.
  const companies = enrich(data)
  const kept = applyFilters(companies, selection.filters)
  const wanted = CRITERIA.map(({ value }) => ({ criterion: value, filtered: false, from: companies }))
  if (hasFilters(selection.filters)) wanted.push({ criterion: selection.criterion, filtered: true, from: kept })
  const found = await optional(
    'Analyses IA enregistrées',
    Promise.all(
      wanted.map(async ({ criterion, filtered, from }) => {
        const ids = sectorLeaderIds(groupBySector(rankCompanies(from, criterion), criterion))
        if (ids.length === 0) return []
        const results = await callApi<ChartAnalysisResult[]>('api_chart_analysis.php', 'history', {
          chart_type: 'composite_score',
          parameters: leaderAnalysisParameters(startDate, endDate, criterion, ids),
        })
        return results.filter((r) => r.status === 'success').map((result) => ({ criterion, filtered, result }))
      }),
    ),
  )
  data.analyses = found?.flat().filter((a, i, all) => all.findIndex((b) => b.result.id === a.result.id) === i)
  return buildLeadersDossier(data, startDate, endDate, selection, warnings)
}

export function leadersFileName(startDate: string, endDate: string, extension: 'md' | 'pdf'): string {
  return `leaders_par_secteur_BRVM_${startDate}_${endDate}.${extension}`
}

function hasFilters(filters: LeaderFilters): boolean {
  return Object.values(filters).some(Boolean)
}

export function buildLeadersDossier(data: LeadersData, startDate: string, endDate: string, selection: LeadersSelection, warnings: string[] = []): CompanyDossier {
  const { overview, history } = data
  const companies = enrich(data)
  const rankings = new Map(CRITERIA.map(({ value }) => [value, rankCompanies(companies, value)]))
  const sectors = history?.dates.length ? summarize(history) : []

  const sections: (DossierSection | null)[] = [
    { title: 'Consigne d’analyse (prompt)', blocks: [paragraph('À donner tel quel à l’assistant qui analysera ce document. Les lignes entre crochets sont à adapter.'), ...promptBlocks(leadersPrompt(startDate, endDate))] },
    guideSection(data),
    synthesisSection(companies, rankings),
    selectionSection(companies, selection),
    companiesSection(companies, selection.amount),
    accountsSection(companies),
    rankingsSection(data, companies, rankings),
    valuationSection(data.valuation),
    limitsMoveSection(data.limits),
    exitSection(data.exit),
    history && sectors.length > 0 ? historySection(history, sectors) : null,
    history && sectors.length > 0 ? scoresSection(history, sectors) : null,
    changesSection(overview),
    analysesSection(data.analyses),
    limitsSection(data, companies, startDate, endDate, warnings),
  ]

  return {
    symbol: 'Leaders par secteur',
    name: 'BRVM : tous les classements, toutes les sociétés, tout l’historique de la période',
    startDate,
    endDate,
    generatedOn: todayIso(),
    meta: [
      `Classement : séance du ${overview.session_date ?? 'date inconnue'}${overview.computed_at ? `, calculé le ${dateTime(overview.computed_at)}` : ''}`,
      `Période de l’historique, de la performance entre deux dates et du score composite : du ${startDate} au ${endDate}`,
      `${plural(companies.length, 'société')} dans ${plural(new Set(companies.map(sectorOf)).size, 'secteur')}`,
      ...(history?.dates.length ? [`Historique : ${plural(history.dates.length, 'séance')}, du ${history.dates[0]} au ${history.dates.at(-1)}`] : []),
      `Document produit par BRVM Insights le ${todayIso()}`,
    ],
    sections: sections.filter((s): s is DossierSection => s !== null),
    closes: [],
    landscape: true,
    warnings,
  }
}

function guideSection({ valuation }: LeadersData): DossierSection {
  // Les titres de colonnes de l'écran servent de lexique : une même définition partout.
  const terms = new Map<string, string>()
  for (const { value } of CRITERIA) for (const column of columnsFor(value)) if (column.title) terms.set(column.label, column.title)
  return {
    title: 'Objet du document et lecture des chiffres',
    blocks: [
      paragraph('Ce document rassemble tout ce que l’écran « Leaders par secteur » sait des sociétés de la BRVM : la première de chaque secteur selon onze critères, le classement complet pour chacun, et l’histoire des premières places sur la période.'),
      subtitle('Comment chaque note est calculée'),
      list([
        'Note de Bourse (0 à 100) : part des autres titres de la cote que la société bat. Elle mélange quatre durées : la séance (20 %), 5 séances (20 %), 1 mois (30 %) et 3 mois (30 %). Dividendes nets compris. Elle se compare d’un secteur à l’autre.',
        'Fondamentaux (0 à 100) : rentabilité ou ROE (25 %), évolution du bénéfice (20 %), évolution du chiffre d’affaires (10 %), PER (15 %), rendement du dividende (10 %), dette nette sur capitaux propres (10 %), autonomie financière (5 %), liquidité générale (5 %). Un PER bas et une dette nette faible sont mieux notés. Les trois derniers éléments ne sont pas mesurés pour une banque. Quand un élément manque, les autres prennent sa part. Après une année de perte, un bénéfice retrouvé compte comme une évolution moyenne et une nouvelle perte comme la pire. Une société en perte n’a pas de PER : elle reçoit la plus mauvaise valeur sur ce critère. Des comptes de plus de 18 mois ne sont pas notés. Les chiffres sont ceux de l’onglet « Fondamentaux » de chaque société, corrections comprises.',
        'Bourse + fondamentaux : moyenne simple des deux notes. Il faut les deux.',
        'Score composite (0 à 100, écran Screener) : fondamental (30 %), technique (25 %), momentum (15 %), liquidité, prix par rapport au secteur et stabilité (10 % chacune). La couverture dit quelle part du score a pu être calculée.',
        `Prix attractif (0 = cher, 100 = bon marché) : moyenne du PER face au passé du titre, du rendement face au passé du titre et du prix face au secteur${valuation?.last_date ? `, d’après le bulletin officiel du ${longDate(valuation.last_date)}` : ''}. Il faut un PER et au moins deux des trois éléments. Un rendement de plus de ${EXCEPTIONAL_YIELD} % est ignoré : il vient d’un dividende exceptionnel.`,
        'Séance, 5 séances, 1 mois, 3 mois, Depuis janvier, Entre deux dates : performance en %, dividendes nets versés compris.',
        `RSI : force récente du titre, de 0 à 100. Sous ${RSI_LOW}, il a beaucoup baissé ; au-dessus de ${RSI_HIGH}, beaucoup monté.`,
        `Temps pour revendre : nombre de séances pour revendre le montant choisi en ne prenant que ${PARTICIPATION_PERCENT} % des échanges d’une séance ordinaire (médiane).`,
        'Limite de ±7,5 % : un cours ne peut pas bouger plus en une séance. Quand il la touche, le mouvement n’est peut-être pas fini.',
        'À égalité sur un critère, la note de Bourse puis l’ordre alphabétique départagent les sociétés.',
        'Un tiret (—) signifie que la donnée manque. Ce n’est jamais un zéro.',
      ]),
      subtitle('Lexique des colonnes'),
      table(['Colonne', 'Signification'], [...terms].map(([label, title]) => [label, title])),
    ],
  }
}

type Rankings = Map<LeaderCriterion, LeaderCompany[]>

function synthesisSection(companies: LeaderCompany[], rankings: Rankings): DossierSection {
  const groups = new Map(CRITERIA.map(({ value }) => [value, new Map(groupBySector(rankings.get(value)!, value).map((g) => [g.name, g]))]))
  const sectors = [...new Set(companies.map(sectorOf))].sort((a, b) => a.localeCompare(b))
  const short = (company: LeaderCompany, criterion: LeaderCriterion) => `${company.symbol} ${isScore(criterion) ? fmt(criterionValue(company, criterion), 1) : display(company, criterion)}`
  const wins = companies
    .map((c) => ({ c, won: CRITERIA.filter(({ value }) => groups.get(value)!.get(sectorOf(c))?.companies[0].company_id === c.company_id) }))
    .filter(({ won }) => won.length > 0)
    .sort((a, b) => sectorOf(a.c).localeCompare(sectorOf(b.c)) || b.won.length - a.won.length)
  return {
    title: 'Synthèse : qui mène, et selon quel critère',
    blocks: [
      subtitle('Première de toute la cote, critère par critère'),
      table(
        ['Critère', 'Société', 'Nom', 'Secteur', 'Valeur', 'Deuxième', 'Troisième'],
        CRITERIA.map(({ value, label }) => {
          const [first, second, third] = rankings.get(value)!
          return [label, first?.symbol ?? '—', first?.name ?? '—', first ? sectorOf(first) : '—', first ? display(first, value) : '—', second ? short(second, value) : '—', third ? short(third, value) : '—'].map(clean)
        }),
      ),
      subtitle('Leader de chaque secteur, critère par critère'),
      paragraph('Notes sur 100 pour les cinq premières colonnes, performances en % ensuite.'),
      dense(['Secteur', ...CRITERIA.map((c) => c.label)], sectors.map((sector) => [sector, ...CRITERIA.map(({ value }) => { const leader = groups.get(value)!.get(sector)?.companies[0]; return leader ? short(leader, value) : '—' })])),
      subtitle('Combien de fois chaque société mène son secteur'),
      paragraph(`Sur ${CRITERIA.length} critères. Les durées se recoupent en partie : dix premières places ne valent pas dix preuves indépendantes.`),
      table(['Secteur', 'Société', 'Critères menés', 'Lesquels', 'Sociétés du secteur'], wins.map(({ c, won }) => [sectorOf(c), c.symbol, String(won.length), won.map((w) => w.label).join(', '), String(companies.filter((x) => sectorOf(x) === sectorOf(c)).length)])),
    ],
  }
}

const FILTER_TEXT: Record<string, Record<string, string>> = {
  signal: { buy: 'signal d’achat', not_sell: 'signal d’achat ou neutre', sell: 'signal de vente' },
  rsi: { low: `RSI sous ${RSI_LOW}`, normal: `RSI entre ${RSI_LOW} et ${RSI_HIGH}`, high: `RSI au-dessus de ${RSI_HIGH}` },
  liquidity: { Faible: 'liquidité au moins faible', Moyenne: 'liquidité au moins moyenne', Élevée: 'liquidité élevée' },
}

function selectionSection(companies: LeaderCompany[], { criterion, filters, amount }: LeadersSelection): DossierSection {
  const kept = applyFilters(companies, filters)
  const ranked = rankCompanies(kept, criterion)
  const active = [
    filters.sector && `secteur ${filters.sector}`,
    FILTER_TEXT.signal[filters.signal],
    FILTER_TEXT.rsi[filters.rsi],
    FILTER_TEXT.liquidity[filters.liquidity],
    filters.exit && `revente du montant en ${filters.exit === '1' ? 'une séance' : `${filters.exit} séances au plus`}`,
  ].filter(Boolean)
  const blocks: DossierBlock[] = [
    list([
      `Critère affiché : ${labelOf(criterion)}.`,
      `Montant à placer : ${num(amount, 0)} FCFA.`,
      active.length === 0 ? 'Filtres : aucun.' : `Filtres : ${active.join(', ')}. ${plural(kept.length, 'société')} sur ${companies.length} ${kept.length > 1 ? 'correspondent' : 'correspond'}.`,
    ]),
  ]
  if (ranked.length === 0) blocks.push(paragraph('Aucune société à classer avec ces réglages.'))
  else
    blocks.push(
      subtitle('Leaders affichés'),
      table(
        ['Secteur', 'Leader', 'Nom', 'Valeur', 'Médiane du secteur', 'Sociétés classées'],
        groupBySector(ranked, criterion).map((g) => [g.name, g.companies[0].symbol, g.companies[0].name, display(g.companies[0], criterion), isScore(criterion) ? num(g.median, 1) : pctText(g.median), String(g.companies.length)].map(clean)),
      ),
    )
  if (active.length > 0 && ranked.length > 0)
    blocks.push(
      subtitle('Toutes les sociétés retenues par les filtres'),
      dense(['Rang', 'Société', 'Nom', 'Secteur', 'Valeur'], ranked.map((c, i) => [String(i + 1), c.symbol, c.name, sectorOf(c), display(c, criterion)])),
    )
  blocks.push(paragraph('Les rubriques suivantes ne tiennent pas compte de ces réglages : elles portent sur toutes les sociétés et tous les critères.'))
  return { title: 'Réglages de l’écran au moment de l’export', blocks }
}

function companiesSection(companies: LeaderCompany[], amount: number): DossierSection {
  const sorted = [...companies].sort((a, b) => sectorOf(a).localeCompare(sectorOf(b)) || a.symbol.localeCompare(b.symbol))
  return {
    title: 'Toutes les sociétés : cours, signal, liquidité et points à vérifier',
    blocks: [
      dense(
        ['Secteur', 'Société', 'Nom', 'Cours (FCFA)', 'Volume', 'Signal', 'RSI', 'Liquidité', `Revente de ${num(amount, 0)} FCFA`, `Séances à la limite (sur ${LIMIT_WINDOW})`],
        sorted.map((c) => [
          sectorOf(c), c.symbol, c.name, num(c.close_price), num(c.volume, 0), c.screening?.signal_label ?? '—', num(c.screening?.rsi, 0), c.liquidity ?? '—', exitText(c), num(c.insights?.limit_sessions, 0),
        ]),
      ),
      subtitle('Points forts et points à surveiller'),
      paragraph('Tirés des chiffres de ce document par des règles fixes. L’absence de remarque ne veut pas dire que tout va bien : une donnée peut manquer.'),
      dense(
        ['Secteur', 'Société', 'Points forts', 'À surveiller'],
        sorted.map((c) => {
          const { strengths, warnings } = checkLeader(c)
          return [sectorOf(c), c.symbol, strengths.join(', ') || '—', warnings.join(', ') || '—']
        }),
      ),
    ],
  }
}

const TONE_TEXT = { vigilance: 'À surveiller', bon: 'Point fort', info: 'À savoir' }

/** Comptes de chaque société : points à retenir, lignes et ratios importants, rapport d'origine. */
function accountsSection(companies: LeaderCompany[]): DossierSection | null {
  const known = companies.filter((c) => c.accounts).sort((a, b) => sectorOf(a).localeCompare(sectorOf(b)) || a.symbol.localeCompare(b.symbol))
  if (known.length === 0) return null
  const blocks: DossierBlock[] = [
    paragraph('Mêmes chiffres, mêmes ratios et mêmes points à retenir que l’onglet « Fondamentaux » de chaque société. Seul l’exercice annuel compte dans la note ; la période publiée depuis est donnée à titre d’information.'),
  ]
  const add = (period: AccountPeriod) => {
    const year = Number(period.end.slice(0, 4))
    blocks.push(paragraph(clean(`Comptes ${period.label}${period.report ? `, d’après « ${period.report.title} »` : ''}`)))
    if (period.highlights.length > 0) blocks.push(list(period.highlights.map((h) => `${TONE_TEXT[h.tone]} : ${h.text}`)))
    blocks.push(dense(['Ligne ou ratio', String(year), String(year - 1), 'Évolution'], period.rows.map((r) => [r.label, formatValue(r.kind, r.current), formatValue(r.kind, r.previous), formatChange(r.kind, r.change)])))
  }
  for (const c of known) {
    blocks.push(subtitle(`${c.symbol} : ${c.name} (${sectorOf(c)})${c.accounts!.norm ? `, comptes ${c.accounts!.norm}` : ''}`))
    add(c.accounts!.annual)
    if (c.accounts!.interim) add(c.accounts!.interim)
  }
  return { title: 'Comptes des sociétés : points à retenir et ratios', blocks }
}

/** Pourquoi une société n'a pas de rang sur ce critère. */
function missingReason(company: LeaderCompany, criterion: LeaderCriterion): string {
  const accounts = () => withoutFundamentals([company])[0]?.reason
  if (criterion === 'fundamentals') return accounts() ?? '—'
  if (criterion === 'combined') return [company.score === null && 'pas de note de Bourse', accounts()].filter(Boolean).join(', ')
  if (criterion === 'composite') return 'score non calculé'
  if (criterion === 'price') return company.insights?.per == null ? 'pas de PER (perte, ou bénéfice inconnu)' : 'pas assez d’historique'
  return criterion === 'custom' ? 'pas de cours sur toute la période' : 'cotée depuis trop peu de temps'
}

function rankingsSection(data: LeadersData, companies: LeaderCompany[], rankings: Rankings): DossierSection {
  const available = (criterion: LeaderCriterion) => (criterion === 'custom' ? data.period : criterion === 'composite' ? data.composite : criterion === 'price' ? data.valuation : true)
  const rankOf = new Map(CRITERIA.map(({ value }) => [value, new Map(rankings.get(value)!.map((c, i) => [c.company_id, i + 1]))]))
  const blocks: DossierBlock[] = [
    subtitle('Rang de chaque société sur toute la cote, critère par critère'),
    paragraph('1 = la mieux placée. La dernière ligne donne le nombre de sociétés classées.'),
    dense(
      ['Société', 'Secteur', ...CRITERIA.map((c) => c.label)],
      [
        ...[...companies].sort((a, b) => a.symbol.localeCompare(b.symbol)).map((c) => [c.symbol, sectorOf(c), ...CRITERIA.map(({ value }) => String(rankOf.get(value)!.get(c.company_id) ?? '—'))]),
        ['Classées', '', ...CRITERIA.map(({ value }) => String(rankings.get(value)!.length))],
      ],
    ),
  ]
  for (const { value, label } of CRITERIA) {
    const ranked = rankings.get(value)!
    blocks.push(subtitle(`Classement : ${label}`))
    if (!available(value)) {
      blocks.push(paragraph('Donnée non chargée au moment de l’export (voir « Limites de ce document »).'))
      continue
    }
    if (value === 'custom' && data.period) blocks.push(paragraph(`Mesuré de la clôture du ${longDate(data.period.start_session)} à celle du ${longDate(data.period.end_session)}, dividendes inclus.`))
    if (value === 'composite') {
      const benchmark = data.composite?.find((r) => r.benchmark_return_percent != null)
      if (benchmark) blocks.push(paragraph(`Indice de référence du momentum : ${benchmark.benchmark_code ?? 'indice de la cote'}, ${pctText(benchmark.benchmark_return_percent)} sur la période.`))
    }
    if (ranked.length === 0) {
      blocks.push(paragraph('Aucune société à classer sur ce critère.'))
      continue
    }
    const groups = groupBySector(ranked, value)
    const inSector = new Map(groups.flatMap((g) => g.companies.map((c, i) => [c.company_id, i + 1] as const)))
    const columns = columnsFor(value)
    blocks.push(
      dense(
        ['Rang', 'Rang secteur', 'Société', 'Secteur', ...columns.map((c) => c.label)],
        ranked.map((c, i) => [String(i + 1), String(inSector.get(c.company_id)), c.symbol, sectorOf(c), ...columns.map((column) => column.value(c))]),
      ),
      dense(
        ['Secteur', 'Leader', 'Deuxième', 'Écart entre les deux', 'Médiane du secteur', 'Sociétés classées'],
        groups.map((g) => {
          const [first, second] = g.companies
          const gap = second ? criterionValue(first, value)! - criterionValue(second, value)! : null
          return [g.name, first.symbol, second?.symbol ?? '—', gap === null ? '—' : `${num(gap, isScore(value) ? 1 : 2)} points`, isScore(value) ? num(g.median, 1) : pctText(g.median), String(g.companies.length)]
        }),
      ),
    )
    const missing = companies.filter((c) => criterionValue(c, value) === null).sort((a, b) => a.symbol.localeCompare(b.symbol))
    if (missing.length > 0) blocks.push(paragraph(`Non classées : ${missing.map((c) => `${c.symbol} (${missingReason(c, value)})`).join(', ')}.`))
  }
  return { title: 'Classements complets, critère par critère', blocks }
}

function valuationSection(valuation: ValuationOverview | undefined): DossierSection | null {
  if (!valuation || valuation.rows.length === 0) return null
  const range = (p: { min: number; max: number } | null) => (p ? `${num(p.min)} à ${num(p.max)}` : '—')
  return {
    title: 'PER et rendement face au passé et au secteur',
    blocks: [
      paragraph(`D’après les bulletins officiels du ${valuation.first_date ?? '—'} au ${valuation.last_date ?? '—'}. Position : part des séances où la valeur était plus basse qu’aujourd’hui. Rdt : rendement du dividende.`),
      dense(
        ['Société', 'Secteur', 'PER', 'PER médian passé', 'PER mini à maxi', 'Position du PER', 'Séances', 'PER du secteur', 'Écart', 'Rendement', 'Rdt médian passé', 'Rdt mini à maxi (%)', 'Position du rdt', 'Rdt du secteur'],
        [...valuation.rows].sort((a, b) => a.symbol.localeCompare(b.symbol)).map((r) => [
          r.symbol, sectorOf(r), num(r.per), num(r.per_history?.median), range(r.per_history), percent(r.per_history?.percentile, 0), num(r.per_history?.sessions, 0), num(r.sector_per), pctText(r.per_vs_sector_percent, 1),
          percent(r.yield_percent), percent(r.yield_history?.median), range(r.yield_history), percent(r.yield_history?.percentile, 0), percent(r.sector_yield),
        ]),
      ),
    ],
  }
}

function limitsMoveSection(limits: LimitStreaks | undefined): DossierSection | null {
  if (!limits) return null
  const summary = (direction: 'up' | 'down', label: string) => {
    const s = limits.summary?.[direction]
    return s && s.count > 0 ? [`${label} : ${plural(s.count, 'suite')}. Séance suivante : ${pctText(s.average_next_percent)} en moyenne, en hausse dans ${percent(s.positive_next_percent, 0)} des cas.`] : []
  }
  return {
    title: `Séances à la limite de ±7,5 % (${limits.sessions} dernières séances)`,
    blocks:
      limits.streaks.length === 0
        ? [paragraph('Aucun titre n’a touché sa limite sur cette fenêtre.')]
        : [
            list([...summary('up', 'Limite de hausse'), ...summary('down', 'Limite de baisse')]),
            dense(
              ['Société', 'Nom', 'Sens', 'Séances', 'Du', 'Au', 'Encore en cours', 'Variation cumulée', 'Volume moyen', 'Volume face à l’habitude', 'Séance suivante'],
              limits.streaks.map((s) => [
                s.symbol, s.name, s.direction === 'up' ? 'Hausse' : 'Baisse', String(s.sessions), s.start_date, s.end_date, s.active ? 'oui' : 'non', pctText(s.cumulative_percent), num(s.average_volume, 0), s.volume_ratio === null ? '—' : `× ${num(s.volume_ratio)}`, pctText(s.next_session_percent),
              ]),
            ),
          ],
  }
}

function exitSection(exit: LiquidityExit | undefined): DossierSection | null {
  if (!exit || exit.rows.length === 0) return null
  return {
    title: `Temps pour revendre ${num(exit.amount, 0)} FCFA`,
    blocks: [
      paragraph(`En ne prenant que ${num(exit.participation_percent, 0)} % des échanges d’une séance ordinaire, pour ne pas faire baisser le cours.`),
      dense(
        ['Société', 'Nom', 'Liquidité', 'Valeur échangée médiane (FCFA)', 'Valeur échangée moyenne (FCFA)', 'Séances sans échange', 'Séances étudiées', 'Séances pour revendre'],
        exit.rows.map((r) => [r.symbol, r.name, r.liquidity, num(r.median_turnover, 0), num(r.avg_turnover, 0), String(r.zero_volume_days), String(r.sessions), r.days_to_exit === null ? 'échanges trop rares' : num(r.days_to_exit, 0)]),
      ),
    ],
  }
}

/** Sociétés passées en tête et sociétés jamais en tête, barres par mois ou semaine, et chaque changement de leader. */
function historySection({ dates }: LeaderHistoryData, sectors: SectorHistory[]): DossierSection {
  const unit = bucketUnit(dates)
  const blocks: DossierBlock[] = [
    paragraph(`À chaque séance, le leader d’un secteur est la société qui a la meilleure note de Bourse. Nombre de séances en tête, par ${unit === 'month' ? 'mois' : 'semaine'}. Le premier et le dernier groupe peuvent être incomplets.`),
  ]
  sectors.forEach((sector, index) => {
    const buckets = toBuckets(dates, sector.spells, unit)
    const leaders = sector.companies.filter((c) => c.led > 0)
    const colored = leaders.slice(0, SHADES)
    const others = leaders.slice(SHADES)
    const led = (bucket: (typeof buckets)[number], id: number) => bucket.led.get(id) ?? 0
    const symbolOf = new Map(sector.companies.map((c) => [c.company_id, c.symbol]))
    const label = (start: string) => clean(new Date(`${start}T00:00:00`).toLocaleDateString('fr-FR', unit === 'month' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }))
    blocks.push(
      { type: 'subtitle', text: sector.name, newPage: index > 0 },
      paragraph(
        sector.companies.length === 1
          ? `Une seule société (${sector.companies[0].symbol}) : rien à comparer.`
          : `${plural(sector.spells.length - 1, 'changement')} de leader sur ${plural(dates.length, 'séance')}.${sector.current ? ` En tête à la fin : ${sector.current.symbol}.` : ''}`,
      ),
      {
        type: 'bars',
        title: `Séances en tête, par ${unit === 'month' ? 'mois' : 'semaine'}`,
        series: [...colored.map((c, rank) => ({ name: c.symbol, ...sectorShadeRgb(sector.name, rank) })), ...(others.length > 0 ? [{ name: 'Autres', ...sectorShadeRgb(sector.name, SHADES) }] : [])],
        bars: buckets.map((b) => ({ label: label(b.start), values: [...colored.map((c) => led(b, c.company_id)), ...(others.length > 0 ? [others.reduce((sum, c) => sum + led(b, c.company_id), 0)] : [])] })),
      },
      dense([unit === 'month' ? 'Mois (première séance)' : 'Semaine (première séance)', 'Séances', ...leaders.map((c) => c.symbol)], buckets.map((b) => [b.start, String(b.sessions), ...leaders.map((c) => String(led(b, c.company_id)))])),
      dense(
        ['Société', 'Nom', 'Séances en tête', 'Part de la période', 'Plus longue série', 'Note moyenne', 'Séances notées'],
        sector.companies.map((c) => [c.symbol, c.name, String(c.led), percent(c.share, 1), String(c.longest), num(c.average, 1), String(c.scores.filter((v) => v !== null).length)]),
      ),
    )
    if (sector.companies.length > 1)
      blocks.push(
        paragraph('Successions en tête, de la plus récente à la plus ancienne :'),
        dense(['Leader', 'Du', 'Au', 'Séances'], [...sector.spells].reverse().map((s) => [s.company_id === null ? 'aucune note' : (symbolOf.get(s.company_id) ?? '—'), dates[s.from], dates[s.to], String(s.to - s.from + 1)])),
      )
  })
  return { title: 'Historique des leaders sur la période', blocks }
}

/** Colonnes de sociétés par tableau : au-delà, la page paysage du PDF ne suffit plus. */
const SCORE_COLUMNS = 16

function scoresSection({ dates, sectors: raw }: LeaderHistoryData, sectors: SectorHistory[]): DossierSection {
  const leadersOf = new Map(raw.map((s) => [s.name, s.leaders]))
  const blocks: DossierBlock[] = [paragraph('Note de Bourse (0 à 100) de chaque société à chaque séance, de la plus récente à la plus ancienne. Le leader est la meilleure note du jour dans le secteur.')]
  sectors.forEach((sector, index) => {
    const symbolOf = new Map(sector.companies.map((c) => [c.company_id, c.symbol]))
    const companies = [...sector.companies].sort((a, b) => a.symbol.localeCompare(b.symbol))
    for (let from = 0; from < companies.length; from += SCORE_COLUMNS) {
      const slice = companies.slice(from, from + SCORE_COLUMNS)
      blocks.push(
        { type: 'subtitle', text: `${sector.name}${companies.length > SCORE_COLUMNS ? ` (${slice[0].symbol} à ${slice.at(-1)!.symbol})` : ''}`, newPage: index > 0 },
        dense(
          ['Séance', 'Leader', ...slice.map((c) => c.symbol)],
          dates.map((date, i) => [date, symbolOf.get(leadersOf.get(sector.name)?.[i] ?? -1) ?? '—', ...slice.map((c) => num(c.scores[i], 1))]).reverse(),
        ),
      )
    }
  })
  return { title: 'Notes de Bourse séance par séance', blocks }
}

function changesSection({ changes }: SectorLeadersOverview): DossierSection {
  return {
    title: 'Derniers changements de leader relevés en direct',
    blocks:
      changes.length === 0
        ? [paragraph('Aucun changement relevé depuis le début du suivi.')]
        : [
            paragraph(`Relevés à chaque synchronisation des cours, donc aussi en cours de séance (les ${RECENT_CHANGES} derniers au plus). Tous les changements d’une séance à l’autre sont dans l’historique ci-dessus.`),
            table(['Quand', 'Secteur', 'Nouveau leader', 'Remplace', 'Note'], changes.map((c) => [dateTime(c.changed_at), c.sector ?? 'Toute la cote', c.symbol, c.previous_symbol, num(c.score, 1)])),
          ],
  }
}

function analysesSection(analyses: SavedAnalysis[] | undefined): DossierSection | null {
  if (!analyses || analyses.length === 0) return null
  const blocks: DossierBlock[] = [paragraph('Analyses rédigées par un modèle d’IA pour les leaders affichés à l’écran. À lire comme un avis, pas comme un fait.')]
  for (const { criterion, filtered, result: a } of analyses) {
    blocks.push(subtitle(`${labelOf(criterion)}${filtered ? ' (avec les filtres)' : ''} — ${a.created_at?.slice(0, 10) ?? 'date inconnue'} — ${a.model}`))
    if (a.rating !== null) blocks.push(paragraph(`Ta note : ${a.rating} / 5`))
    if (a.notes) blocks.push(paragraph(`Tes remarques : ${a.notes}`))
    if (a.summary) blocks.push(paragraph(a.summary))
    if (a.methodology_explained) blocks.push(paragraph(`Méthode : ${a.methodology_explained}`))
    if (a.key_observations?.length) blocks.push(paragraph('Observations :'), list(a.key_observations))
    if (a.notable_points?.length) blocks.push(paragraph('Points à noter :'), list(a.notable_points))
    const t = a.suggested_table
    if (t && t.rows.length > 0) blocks.push(paragraph(`${t.title}. ${t.description}`), table(t.columns.map((c) => c.label), t.rows.map((row) => t.columns.map((c) => String(row[c.key] ?? '—')))))
  }
  return { title: 'Analyses IA enregistrées', blocks }
}

function limitsSection(data: LeadersData, companies: LeaderCompany[], startDate: string, endDate: string, warnings: string[]): DossierSection {
  const { overview, history, valuation, period } = data
  const unrated = withoutFundamentals(companies)
  const small = groupBySector(companies, 'score').filter((g) => g.companies.length <= 2)
  return {
    title: 'Limites de ce document',
    blocks: [
      list([
        ...(overview.session_date && overview.session_date === todayIso() ? ['La dernière séance est celle du jour de l’export : ses chiffres peuvent être provisoires.'] : []),
        'Les classements portent sur la dernière séance connue, même si la période choisie s’arrête avant. Seuls l’historique, la performance entre deux dates et le score composite suivent la période.',
        'Les titres actuellement suspendus ne figurent ni dans les classements, ni dans l’historique.',
        'Le passé est reconstitué avec les cours enregistrés et la règle de calcul d’aujourd’hui.',
        ...(history?.first_available && startDate < history.first_available ? [`L’historique des notes commence le ${longDate(history.first_available)} : rien n’est disponible avant.`] : []),
        ...(history && history.dates.length === 0 ? ['Aucune note de Bourse sur la période choisie : l’historique est absent du document.'] : []),
        ...(period?.not_listed.length ? [`Pas de cours sur toute la période : ${period.not_listed.join(', ')}.`] : []),
        ...(unrated.length > 0 ? [`Sans note fondamentale : ${unrated.map((u) => `${u.symbol} (${u.reason})`).join(', ')}.`] : []),
        ...(valuation?.last_date ? [`Les PER et rendements viennent du bulletin officiel du ${longDate(valuation.last_date)}, pas forcément de la dernière séance.`] : []),
        ...(small.length > 0 ? [`Secteurs d’une ou deux sociétés, où la première place prouve peu de chose : ${small.map((g) => `${g.name} (${g.companies.map((c) => c.symbol).join(', ')})`).join(', ')}.`] : []),
        'Les frais de courtage et l’impôt ne sont comptés nulle part.',
        ...(data.analyses?.length === 0 ? [`Aucune analyse IA enregistrée pour les leaders actuels sur la période du ${startDate} au ${endDate}. L’export n’en lance jamais. Celles faites avec d’autres dates ou d’autres leaders restent dans l’application.`] : []),
        'Une bonne performance passée ne dit pas ce que fera le cours demain.',
        ...warnings.map((w) => `Rubrique non chargée. ${w}`),
      ]),
    ],
  }
}
