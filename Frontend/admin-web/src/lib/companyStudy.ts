/**
 * Étude guidée d'une société : chaque indicateur que ses guides d'étude
 * demandent de regarder (companyGuides.ts), avec son chiffre réel et ce qu'il
 * faut en penser POUR CE TYPE de société. Un PER bas est une bonne nouvelle
 * pour une valeur de rendement, un signal de prudence pour une cyclique.
 * Fonctions pures, testées dans companyStudy.test.ts ; mêmes lectures dans
 * l'onglet « Étude » et dans le dossier exporté.
 */
import { change, formatChange, formatValue, safeHistory, yearSeries, type AccountHistory, type AccountLine, type YearPoint } from './accountLines'
import { highlightsOf, lineNamed, withRatios } from './accountRatios'
import { STUDY_GUIDES } from './companyGuides'
import { fmt, fmtCompact } from './format'
import { readPeriod, type AccountPeriod } from './leaderAccounts'
import type {
  Company,
  CompanyKeyFigures,
  CompanyMarketFactorsData,
  CompanySectorFactorsData,
  CompanySignal,
  DividendRankingRow,
  FundamentalsRow,
  LiquidityExit,
  LiquidityRankingRow,
  RiskMetricsRow,
  ShareTurnover,
  ValuationOverview,
} from './types'
import type { AssignedTag } from './useCompanyTags'
import type { TabId } from '../components/company/dashboardTabs'

/** Taux des obligations d'État retenu par le modèle de valorisation (ValuationModelService.php). */
const STATE_BOND_YIELD = 6.5
/** Impôt sur les bénéfices retenu par le même modèle. */
const TAX_RATE = 0.25
/** Aller-retour, avec les frais par défaut du backtest (1,2 % par ordre). */
const ROUND_TRIP_FEES = 2.4

/** Réponses des API, telles quelles ; une donnée absente rend seulement ses indicateurs illisibles. */
export interface StudySources {
  company: Company
  accounts?: unknown
  fundamentals?: FundamentalsRow[]
  keyFigures?: CompanyKeyFigures[]
  valuation?: ValuationOverview
  exit?: LiquidityExit
  /** Sur les deux dernières années dans l'onglet Étude ; sur la période choisie dans le dossier. */
  risk?: RiskMetricsRow[]
  riskPeriod?: string
  factors?: CompanyMarketFactorsData
  sectorFactors?: CompanySectorFactorsData
  signal?: CompanySignal
  orderBook?: LiquidityRankingRow[]
  dividends?: DividendRankingRow[]
  turnover?: ShareTurnover[]
}

export type StudyStatus = 'bon' | 'vigilance' | 'neutre'
export interface Verdict {
  status: StudyStatus
  why: string
}
export interface StudyReading {
  /** Fiche du dictionnaire. */
  id: string
  label: string
  /** null : pas de chiffre, `missing` dit pourquoi. */
  value: string | null
  detail: string | null
  missing: string | null
  /** Où trouver le détail. */
  tab: TabId
  vue?: 'comparaison'
  /** Ce qu'en dit chaque guide de la société. */
  guides: { code: string; tag: string; hint: string; verdict: Verdict | null }[]
}
export interface StudyAccounts {
  norm: string
  annual: AccountPeriod
  interim: AccountPeriod | null
  /** Exercices annuels connus. */
  years: number[]
  /** Dernier exercice clos depuis plus de 18 mois. */
  outdated: boolean
}
export interface CompanyStudy {
  readings: StudyReading[]
  accounts: StudyAccounts | null
}

const good = (why: string): Verdict => ({ status: 'bon', why })
const warn = (why: string): Verdict => ({ status: 'vigilance', why })
const flat = (why: string): Verdict => ({ status: 'neutre', why })
const pct = (v: number, digits = 1) => `${fmt(v, digits)} %`
const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), digits)} %`
const money = (v: number) => `${formatValue('montant', v)} FCFA`
const frenchDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

type Series = YearPoint[] & { line?: AccountLine }

function buildFacts(sources: StudySources, today: string) {
  const id = sources.company.company_id
  const history: AccountHistory = withRatios(safeHistory(sources.accounts))
  const highlights = highlightsOf(history, '12-31')
  const norm = highlights?.norm ?? ''
  const own = <T extends { company_id: number }>(rows: T[] | undefined): T | undefined => (Array.isArray(rows) ? rows.find((r) => r.company_id === id) : undefined)
  /** Exercices annuels d'une ligne, sous le premier nom trouvé. */
  const series = (...names: string[]): Series => {
    const line = lineNamed(history, names, norm)
    return Object.assign(line ? yearSeries(line, '12-31') : [], { line })
  }
  const last = (...names: string[]): number | null => series(...names).at(-1)?.value ?? null
  const key = own(sources.keyFigures)
  const price = own(sources.valuation?.rows)
  const per = price?.per ?? key?.per ?? null
  const yieldPercent = price?.yield_percent ?? key?.yield_percent ?? null
  return {
    company: sources.company,
    history,
    norm,
    year: highlights?.year ?? null,
    bank: history.lines.some((line) => /^produit net bancaire/i.test(line.label)),
    series,
    last,
    net: last('Résultat net', "Résultat net de l'exercice"),
    equity: last('Capitaux propres', 'Total capitaux propres'),
    per,
    perHistory: price?.per_history ?? null,
    sectorPer: price?.sector_per ?? key?.sector_per ?? null,
    yieldPercent,
    yieldHistory: price?.yield_history ?? null,
    /** Part du bénéfice versée en dividende net, en %, d'après les chiffres officiels du bulletin (rendement × PER). */
    payout: per !== null && yieldPercent !== null ? yieldPercent * per : null,
    marketCap: key?.market_cap ?? own(sources.turnover)?.market_cap ?? null,
    capRank: key?.market_cap ? 1 + (sources.keyFigures ?? []).filter((r) => (r.market_cap ?? 0) > key.market_cap!).length : null,
    closePrice: key?.close_price ?? null,
    quoteDate: key?.quote_date ?? null,
    exit: own(sources.exit?.rows),
    exitAmount: sources.exit?.amount ?? 1_000_000,
    risk: own(sources.risk),
    riskPeriod: sources.riskPeriod ?? 'sur 2 ans',
    exposures: Array.isArray(sources.factors?.exposures) ? sources.factors.exposures : [],
    sectorFactor: (code: RegExp) => (Array.isArray(sources.sectorFactors?.factors) ? sources.sectorFactors.factors.find((f) => code.test(f.code)) : undefined),
    signal: sources.signal,
    book: own(sources.orderBook),
    dividend: own(sources.dividends),
    turnover: own(sources.turnover),
    /** Dernière analyse d'un rapport annuel qui donne la capacité d'autofinancement. */
    selfFinancing: (Array.isArray(sources.fundamentals) ? sources.fundamentals : []).find((r) => r.cash_flow_before_working_capital != null && !/trimestriel|semestriel/.test(r.source_report_type)),
    today,
  }
}
type Facts = ReturnType<typeof buildFacts>

type Read = { value: string; detail?: string | null; judge?: (code: string) => Verdict | null } | { missing: string }
interface Indicator {
  tab: TabId
  vue?: 'comparaison'
  read: (f: Facts) => Read
}

const NO_ACCOUNT = 'pas dans les comptes enregistrés'
const NOT_FOR_BANK = 'sans objet pour une banque : prêter et emprunter est son métier'

const yearSpan = (points: YearPoint[]) => `${points[0].year}–${points[points.length - 1].year}`
const yearChange = (points: Series) => (points.line ? change(points.line.value_kind, points.at(-2), points.at(-1)) : null)
const versusPrevious = (points: Series) => {
  const delta = yearChange(points)
  const end = points.at(-1)
  return end ? `${end.year}${delta === null ? '' : `, ${formatChange(points.line!.value_kind, delta)} sur un an`}` : null
}

/** Un montant des comptes, avec son évolution. */
function amount(points: Series, judge?: (delta: number | null, value: number) => Verdict | null): Read {
  const end = points.at(-1)
  if (!end) return { missing: NO_ACCOUNT }
  return { value: money(end.value), detail: versusPrevious(points), judge: judge && (() => judge(yearChange(points), end.value)) }
}

function margin(points: Series, steadyIsGood: string[]): Read {
  const end = points.at(-1)
  if (!end) return { missing: NO_ACCOUNT }
  const delta = yearChange(points)
  const others = points.slice(0, -1)
  return {
    value: pct(end.value),
    detail: [versusPrevious(points), others.length >= 2 ? `${pct(average(others.map((p) => p.value)))} en moyenne avant` : null].filter(Boolean).join(' · '),
    judge: (code) => {
      if (end.value < 0) return warn('Négative : la société perd de l’argent sur ses ventes.')
      if (delta === null) return flat('Une seule année connue : impossible de dire si elle tient.')
      if (delta <= -2) return warn(`Elle recule de ${fmt(-delta, 1)} points en un an.`)
      if (delta >= 2) return good(`Elle gagne ${fmt(delta, 1)} points en un an.`)
      return steadyIsGood.includes(code) ? good('Stable, comme attendu.') : flat('Stable sur un an.')
    },
  }
}

/** Croissance annuelle moyenne entre le premier et le dernier exercice connus (cinq ans au plus). */
export function annualGrowth(points: YearPoint[]): { percent: number; from: number; to: number } | null {
  const kept = points.slice(-6)
  const first = kept[0]
  const end = kept[kept.length - 1]
  if (!first || first.year === end.year || first.value <= 0 || end.value <= 0) return null
  return { percent: ((end.value / first.value) ** (1 / (end.year - first.year)) - 1) * 100, from: first.year, to: end.year }
}

const revenueNames = ["Chiffre d'affaires", "Chiffre d'affaires net", 'Produit net bancaire', 'CA', 'PNB']
const netNames = ['Résultat net', "Résultat net de l'exercice"]

const equityReading = (f: Facts): Read =>
  amount(f.series('Capitaux propres', 'Total capitaux propres'), (delta, value) =>
    value <= 0 ? warn('Négatifs : les pertes ont tout absorbé, une recapitalisation est probable.') : delta !== null && delta <= -15 ? warn(`Ils fondent : ${signed(delta)} en un an.`) : f.net !== null && f.net < -0.2 * value ? warn(`Positifs, mais la perte de l’année en représente ${pct((-f.net / value) * 100, 0)}.`) : good('Positifs.'),
  )

/** Un indicateur du dictionnaire : son chiffre pour la société, et la règle de lecture selon le guide. */
const INDICATORS: Record<string, Indicator> = {
  per: {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.per === null) return { missing: f.net !== null && f.net < 0 ? 'pas de PER : la société est en perte' : 'non publié par le bulletin officiel' }
      const position = f.perHistory?.percentile
      return {
        value: `${fmt(f.per, 1)} fois le bénéfice`,
        detail: [f.perHistory && `médiane du titre : ${fmt(f.perHistory.median, 1)}`, f.sectorPer !== null && `secteur : ${fmt(f.sectorPer, 1)}`].filter(Boolean).join(' · '),
        judge: (code) => {
          if (position === undefined) return null
          if (code === 'cyclique') {
            if (position <= 25) return warn('Bas face à son passé : sur une cyclique, c’est souvent le haut du cycle.')
            return position >= 75 ? flat('Élevé face à son passé : le bénéfice est peut-être en creux de cycle.') : flat('Dans sa fourchette habituelle.')
          }
          if (position <= 35) return good(`Moins cher que d’habitude : il a été plus élevé ${100 - position} % du temps.`)
          return position >= 80 ? warn(`Plus cher que d’habitude : il a été plus bas ${position} % du temps.`) : flat('Dans sa fourchette habituelle.')
        },
      }
    },
  },
  'benefice-normalise': {
    tab: 'fondamentaux',
    vue: 'comparaison',
    read: (f) => {
      const points = f.series(...netNames).slice(-7)
      if (points.length < 3) return { missing: `il faut au moins 3 exercices, ${points.length} connu${points.length > 1 ? 's' : ''} : ajoute les années manquantes dans Fondamentaux` }
      const mean = average(points.map((p) => p.value))
      const end = points[points.length - 1].value
      const gap = mean > 0 ? (end / mean - 1) * 100 : null
      const normalizedPer = mean > 0 && f.marketCap ? `, soit ${fmt(f.marketCap / mean, 1)} fois ce bénéfice moyen au cours actuel` : ''
      return {
        value: money(mean),
        detail: `moyenne ${yearSpan(points)}${normalizedPer} · dernier : ${money(end)}`,
        judge: () => {
          if (gap === null) return warn('En perte en moyenne sur la période.')
          if (gap >= 30) return warn(`Le dernier bénéfice dépasse la moyenne de ${pct(gap, 0)} : ne le prends pas pour la norme.`)
          return gap <= -30 ? flat(`Le dernier bénéfice est ${pct(-gap, 0)} sous la moyenne : creux de cycle possible.`) : flat('Le dernier bénéfice est proche de la moyenne.')
        },
      }
    },
  },
  pb: {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.equity === null) return { missing: 'capitaux propres ' + NO_ACCOUNT }
      if (f.equity <= 0) return { missing: 'capitaux propres négatifs : le ratio n’a pas de sens' }
      if (f.marketCap === null) return { missing: 'capitalisation inconnue' }
      const pb = f.marketCap / f.equity
      const roe = f.last('ROE (%)')
      return {
        value: `${fmt(pb, 2)} fois l’actif net`,
        detail: roe !== null ? `pour un ROE de ${pct(roe)}` : null,
        judge: (code) => {
          if (code === 'banque') {
            if (roe === null || roe <= 0) return null
            // Repère du guide : 1,5 fois l'actif net se justifie avec un ROE de 20 %.
            const fair = (roe / 20) * 1.5
            const text = `Un ROE de ${pct(roe, 0)} justifie environ ${fmt(fair, 1)} fois l’actif net`
            return pb <= fair ? good(`${text} : le cours est en dessous.`) : pb > fair * 1.3 ? warn(`${text} : le cours est nettement au-dessus.`) : flat(`${text} : le cours en est proche.`)
          }
          if (pb < 1) return good('Sous 1 : la Bourse paie moins que l’actif net comptable.')
          if (code === 'valeur_actifs') return warn('Au-dessus de 1 : pas de décote à acheter.')
          return flat('Au-dessus de 1 : pas de décote.')
        },
      }
    },
  },
  endettement: {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.bank) return { missing: NOT_FOR_BANK }
      const debt = f.last('Dette financière nette')
      if (debt === null) return { missing: 'dette ou trésorerie ' + NO_ACCOUNT }
      if (debt <= 0) return { value: 'Aucune dette nette', detail: `trésorerie supérieure aux dettes financières de ${money(-debt)}`, judge: () => good('La société a plus de trésorerie que de dettes financières connues.') }
      const weight = f.last('Dette nette / capitaux propres (%)')
      if (weight === null) return { value: money(debt), judge: () => warn('Capitaux propres négatifs ou inconnus en face de la dette.') }
      return {
        value: `${pct(weight, 0)} des capitaux propres`,
        detail: `dette nette : ${money(debt)}`,
        judge: () => (weight > 100 ? warn('La dette nette dépasse les capitaux propres.') : weight <= 50 ? good('Dette modérée.') : flat('Dette moyenne : à suivre.')),
      }
    },
  },
  'matieres-premieres': {
    tab: 'facteurs',
    read: (f) => {
      if (f.exposures.length === 0) return { missing: 'aucune matière première suivie pour cette société' }
      return {
        value: f.exposures.map((e) => `${e.factor_name} ${e.change_3m_percent === null ? '—' : signed(e.change_3m_percent)}`).join(' · '),
        detail: 'sur 3 mois, en FCFA',
        judge: () => pressure(f),
      }
    },
  },
  vent: {
    tab: 'facteurs',
    read: (f) => {
      if (f.exposures.length === 0) return { missing: 'aucun facteur suivi pour cette société' }
      const names = (p: string) => f.exposures.filter((e) => e.pressure === p).map((e) => e.factor_name).join(', ')
      return {
        value: [names('favorable') && `Porteur : ${names('favorable')}`, names('defavorable') && `Contraire : ${names('defavorable')}`].filter(Boolean).join(' · ') || 'Neutre',
        judge: () => pressure(f),
      }
    },
  },
  dollar: { tab: 'facteurs', read: (f) => sectorFactorReading(f, /^USD/, 'dollar non suivi pour ce secteur') },
  'taux-directeur': { tab: 'facteurs', read: (f) => sectorFactorReading(f, /^BCEAO/, 'taux non suivi pour ce secteur') },
  correlation: {
    tab: 'facteurs',
    read: (f) => {
      const best = f.exposures
        .flatMap((e) => (e.best_correlation ?? e.correlation ? [{ e, c: (e.best_correlation ?? e.correlation)! }] : []))
        .sort((a, b) => Math.abs(b.c.r) - Math.abs(a.c.r))[0]
      if (!best) return { missing: 'pas assez de mois communs' }
      return {
        value: `${fmt(best.c.r, 2)} avec ${best.e.factor_name}`,
        detail: `${best.c.n} mois${best.e.best_correlation && best.e.best_lag ? `, décalage de ${best.e.best_lag} mois` : ''}`,
        judge: () => (best.c.significant ? flat(best.c.r > 0 ? 'Lien net : le cours de l’action suit la matière.' : 'Lien net, mais inverse : l’action baisse quand la matière monte.') : flat('Lien trop faible ou trop peu de recul pour conclure.')),
      }
    },
  },
  drawdown: {
    tab: 'risque',
    read: (f) => (f.risk?.max_drawdown_percent == null ? { missing: 'historique de cours trop court' } : { value: signed(f.risk.max_drawdown_percent), detail: `pire chute depuis un sommet, ${f.riskPeriod}`, judge: () => flat('Demande-toi si tu supporterais la même chute.') }),
  },
  volatilite: {
    tab: 'risque',
    read: (f) => (f.risk?.annualized_volatility_percent == null ? { missing: 'historique de cours trop court' } : { value: pct(f.risk.annualized_volatility_percent), detail: `par an, ${f.riskPeriod}` }),
  },
  beta: {
    tab: 'risque',
    read: (f) =>
      f.risk?.beta == null
        ? { missing: 'historique de cours trop court' }
        : { value: fmt(f.risk.beta, 2), detail: `face à la BRVM Composite, ${f.riskPeriod}`, judge: () => (f.risk!.beta! < 1 ? good('Le titre amortit les mouvements du marché.') : warn('Le titre amplifie les mouvements du marché : ce n’est pas le comportement d’une défensive.')) },
  },
  'rendement-total': {
    tab: 'risque',
    read: (f) => {
      const total = f.risk?.total_return_percent
      const market = f.risk?.benchmark_total_return_percent ?? f.risk?.benchmark_return_percent
      if (total == null) return { missing: 'historique de cours trop court' }
      return {
        value: signed(total),
        detail: `dividendes compris, ${f.riskPeriod}${market == null ? '' : ` · marché : ${signed(market)}`}`,
        judge: () => (market == null ? null : total >= market ? good('Mieux que le marché.') : total < 0 ? warn('Tu aurais perdu de l’argent.') : flat('Moins bien que le marché.')),
      }
    },
  },
  rendement: {
    tab: 'operations',
    read: (f) => {
      if (f.yieldPercent === null) return { missing: 'aucun dividende versé depuis 15 mois' }
      const y = f.yieldPercent
      return {
        value: `${pct(y, 2)} net`,
        detail: f.yieldHistory && `médiane du titre : ${pct(f.yieldHistory.median, 2)}`,
        judge: () => {
          if (y > 12) return warn('Très élevé : dividende exceptionnel, ou cours qui a chuté ? Cherche la raison.')
          if (y < STATE_BOND_YIELD) return flat(`Sous les ${pct(STATE_BOND_YIELD)} retenus pour une obligation d’État : il doit être compensé par de la croissance.`)
          return good(`Au-dessus des ${pct(STATE_BOND_YIELD)} retenus pour une obligation d’État.`)
        },
      }
    },
  },
  'obligation-etat': {
    tab: 'operations',
    read: (f) => ({
      value: pct(STATE_BOND_YIELD),
      detail: 'hypothèse du modèle de valorisation de l’application',
      judge: () => (f.yieldPercent === null ? null : f.yieldPercent >= STATE_BOND_YIELD ? good(`Le dividende rapporte ${pct(f.yieldPercent, 2)} : au moins autant.`) : flat(`Le dividende rapporte ${pct(f.yieldPercent, 2)} : moins, avec plus de risque.`)),
    }),
  },
  'taux-distribution': {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.payout === null) return { missing: f.yieldPercent === null ? 'aucun dividende récent' : 'pas de PER, donc pas de bénéfice à comparer' }
      const p = f.payout
      return {
        value: `${pct(p, 0)} du bénéfice`,
        detail: 'dividende net, d’après le rendement et le PER du bulletin officiel',
        judge: () => {
          if (p > 100) return warn('La société verse plus que son bénéfice : ce n’est pas tenable.')
          if (p > 80) return flat('Presque tout est distribué : peu de marge si le bénéfice baisse.')
          return p >= 40 ? good('Entre 40 et 80 % : le dividende garde une marge de sécurité.') : flat('Moins de 40 % : le dividende a de la marge, mais n’est pas la priorité.')
        },
      }
    },
  },
  'couverture-dividende': {
    tab: 'fondamentaux',
    read: (f) => {
      if (!f.payout) return { missing: 'aucun dividende récent, ou pas de bénéfice' }
      const cover = 100 / f.payout
      return { value: `${fmt(cover, 2)} fois`, detail: 'bénéfice ÷ dividende net versé', judge: () => (cover >= 1.5 ? good('Au-dessus du repère de 1,5.') : cover < 1 ? warn('Le bénéfice ne couvre pas le dividende.') : flat('Couvert, mais sous le repère de 1,5.')) }
    },
  },
  'flux-tresorerie-disponible': {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.bank) return { missing: NOT_FOR_BANK }
      const points = f.series('Flux de trésorerie disponible')
      const end = points.at(-1)
      if (!end) return { missing: NO_ACCOUNT }
      const paid = f.yieldPercent !== null && f.marketCap ? (f.yieldPercent * f.marketCap) / 100 : null
      return {
        value: money(end.value),
        detail: [versusPrevious(points), paid && `dividendes versés : environ ${money(paid)}`].filter(Boolean).join(' · '),
        judge: () => (end.value < 0 ? warn('Négatif : l’activité et les investissements consomment plus d’argent qu’ils n’en rapportent.') : paid === null ? good('Positif.') : end.value >= paid ? good('Il couvre le dividende versé.') : warn('Il ne couvre pas le dividende versé.')),
      }
    },
  },
  'marge-exploitation': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => margin(f.series('Marge opérationnelle (%)'), ['defensive']) },
  'marge-nette': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => margin(f.series('Marge nette (%)'), ['concession']) },
  cagr: {
    tab: 'fondamentaux',
    vue: 'comparaison',
    read: (f) => {
      const sales = annualGrowth(f.series(...revenueNames))
      const income = annualGrowth(f.series(...netNames))
      const known = income ?? sales
      if (!known) return { missing: 'il faut au moins deux exercices bénéficiaires' }
      return {
        value: [sales && `${f.bank ? 'PNB' : 'Ventes'} ${signed(sales.percent)}`, income && `bénéfice ${signed(income.percent)}`].filter(Boolean).join(' · '),
        detail: `par an, ${known.from}–${known.to}`,
        judge: () => {
          if (!sales || !income) return null
          if (sales.percent < 0 || income.percent < 0) return warn('Au moins l’un des deux recule.')
          return sales.percent >= 10 && income.percent >= 10 ? good('Les deux avancent ensemble, au-dessus de 10 % par an.') : flat('La croissance est là, mais sous le repère de 10 % par an.')
        },
      }
    },
  },
  peg: {
    tab: 'fondamentaux',
    read: (f) => {
      const income = annualGrowth(f.series(...netNames))
      if (f.per === null || !income || income.percent <= 0) return { missing: 'il faut un PER et un bénéfice en croissance' }
      const peg = f.per / income.percent
      return { value: fmt(peg, 2), detail: `PER ÷ croissance du bénéfice (${signed(income.percent)} par an, ${income.from}–${income.to})`, judge: () => (peg < 1 ? good('Sous 1 : la croissance est bon marché, si elle continue.') : peg > 2 ? warn('Au-dessus de 2 : la croissance est déjà payée.') : flat('Entre 1 et 2 : prix raisonnable.')) }
    },
  },
  roe: {
    tab: 'fondamentaux',
    read: (f) => {
      const points = f.series('ROE (%)')
      const end = points.at(-1)
      if (!end) return { missing: 'résultat ou capitaux propres ' + NO_ACCOUNT }
      return {
        value: pct(end.value),
        detail: versusPrevious(points),
        judge: (code) => {
          if (end.value < 0) return warn('Négatif : la société est en perte.')
          if (code === 'valeur_actifs') return flat('Plus il est faible, plus la décote s’explique.')
          const target = code === 'fond_portefeuille' ? 12 : 15
          return end.value >= target ? good(`Au-dessus du repère de ${target} %.`) : end.value < target / 2 ? warn(`Loin du repère de ${target} %.`) : flat(`Sous le repère de ${target} %.`)
        },
      }
    },
  },
  roa: {
    tab: 'fondamentaux',
    read: (f) => {
      const end = f.series('ROA (%)').at(-1)
      return end ? { value: pct(end.value, 2), detail: String(end.year), judge: () => (end.value >= 1 ? good('Au-dessus de 1 % : déjà bien pour une banque.') : end.value < 0.5 ? warn('Faible, même pour une banque.') : flat('Un peu sous le repère de 1 %.')) } : { missing: NO_ACCOUNT }
    },
  },
  roic: {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.bank) return { missing: NOT_FOR_BANK }
      const operating = f.last('Résultat opérationnel', "Résultat d'exploitation")
      const debt = f.last('Dette financière nette')
      if (operating === null || f.equity === null || debt === null) return { missing: 'résultat d’exploitation, dette ou capitaux propres ' + NO_ACCOUNT }
      const invested = f.equity + debt
      if (invested <= 0) return { missing: 'capitaux investis négatifs' }
      const roic = ((operating * (1 - TAX_RATE)) / invested) * 100
      return { value: pct(roic), detail: 'résultat d’exploitation après 25 % d’impôt ÷ (capitaux propres + dette nette)', judge: () => (roic >= 10 ? good('La croissance crée de la valeur.') : roic < STATE_BOND_YIELD ? warn('Moins qu’une obligation d’État : la croissance ne crée pas de valeur.') : flat('Correct, sans plus.')) }
    },
  },
  capitalisation: {
    tab: 'classement',
    read: (f) => (f.marketCap === null ? { missing: 'nombre de titres inconnu' } : { value: money(f.marketCap), detail: f.capRank ? `${f.capRank === 1 ? '1re' : `${f.capRank}e`} de la cote` : null, judge: () => (f.capRank === null ? null : f.capRank <= 10 ? good('Parmi les dix plus grosses de la cote.') : flat('Hors des dix plus grosses de la cote.')) }),
  },
  liquidite: {
    tab: 'carnet',
    read: (f) => {
      if (!f.exit) return { missing: 'échanges récents inconnus' }
      const days = f.exit.days_to_exit
      return {
        value: f.exit.liquidity,
        detail: days === null ? 'échanges trop rares pour estimer un délai de revente' : `environ ${days} séance${days > 1 ? 's' : ''} pour revendre ${fmtCompact(f.exitAmount)} FCFA`,
        judge: () => (f.exit!.liquidity === 'Élevée' ? good('Tu peux en sortir quand tu le décides.') : f.exit!.liquidity === 'Moyenne' ? flat('Correcte pour un petit montant.') : warn('Vends par petites quantités, sans attendre d’y être obligé.')),
      }
    },
  },
  volume: {
    tab: 'carnet',
    read: (f) => {
      if (!f.exit) return { missing: 'échanges récents inconnus' }
      const { median_turnover, zero_volume_days, sessions } = f.exit
      return {
        value: `${money(median_turnover)} par séance`,
        detail: `séance ordinaire · ${zero_volume_days} séance${zero_volume_days > 1 ? 's' : ''} sans échange sur ${sessions}`,
        judge: () => (zero_volume_days / Math.max(1, sessions) >= 0.2 ? warn('Souvent aucun échange.') : median_turnover >= 20_000_000 ? good('Échanges réguliers et suffisants.') : flat('Échanges réguliers mais modestes.')),
      }
    },
  },
  fourchette: {
    tab: 'carnet',
    read: (f) => (f.book?.avg_spread_percent == null ? { missing: 'carnet d’ordres non relevé' } : { value: pct(f.book.avg_spread_percent, 2), detail: 'écart moyen entre l’achat et la vente', judge: () => (f.book!.avg_spread_percent! > 2 ? warn('Large : tu perds cet écart dès l’achat.') : flat('Raisonnable.')) }),
  },
  'carnet-ordres': {
    tab: 'carnet',
    read: (f) => (f.book?.last_book_date ? { value: `${fmt(f.book.last_bid_qty, 0)} demandés · ${fmt(f.book.last_ask_qty, 0)} offerts`, detail: `titres au carnet du ${frenchDate(f.book.last_book_date)}` } : { missing: 'carnet d’ordres non relevé' }),
  },
  flottant: {
    tab: 'etude',
    read: (f) => (f.turnover?.floating_percent == null ? { missing: 'part du capital en Bourse inconnue' } : { value: pct(f.turnover.floating_percent, 0), detail: 'du capital circule en Bourse', judge: () => (f.turnover!.floating_percent! < 20 ? warn('Faible : peu de titres à acheter ou à vendre.') : flat('Suffisant pour la cote.')) }),
  },
  rotation: {
    tab: 'carnet',
    read: (f) => (f.turnover?.turnover_percent == null ? { missing: 'nombre de titres inconnu' } : { value: pct(f.turnover.turnover_percent, 2), detail: `du capital échangé, ${f.riskPeriod}` }),
  },
  'resultat-exploitation': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series('Résultat opérationnel', "Résultat d'exploitation"), (delta, value) => (value < 0 ? warn('Encore négatif : le métier perd de l’argent.') : good(delta !== null && delta > 0 ? 'Positif et en hausse.' : 'Positif : le métier gagne de l’argent.'))) },
  'resultat-net': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series(...netNames), (_, value) => (value < 0 ? warn('La société est en perte.') : good('Bénéficiaire aux derniers comptes connus.'))) },
  'resultat-financier': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series('Résultat financier'), (_, value) => (f.net !== null && f.net > 0 && value > f.net / 2 ? warn('Il fait plus de la moitié du bénéfice : le métier compte moins que les participations.') : flat('Le bénéfice ne repose pas sur lui.'))) },
  'capitaux-propres': { tab: 'fondamentaux', vue: 'comparaison', read: equityReading },
  'situation-nette': { tab: 'fondamentaux', vue: 'comparaison', read: equityReading },
  'liquidite-generale': {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.bank) return { missing: NOT_FOR_BANK }
      const ratio = f.last('Liquidité générale (fois)')
      return ratio === null ? { missing: 'actifs ou dettes à court terme ' + NO_ACCOUNT } : { value: `${fmt(ratio, 2)} fois`, detail: 'actifs à court terme ÷ dettes à court terme', judge: () => (ratio >= 1 ? good('Elle peut payer ses échéances de l’année.') : warn('Les échéances de l’année dépassent ce qu’elle a à court terme.')) }
    },
  },
  'dettes-exploitation': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series('Dettes fournisseurs', "Fournisseurs d'exploitation"), (delta) => (delta !== null && delta >= 20 ? warn(`Elles gonflent de ${pct(delta, 0)} en un an : la société paie-t-elle ses fournisseurs plus tard ?`) : null)) },
  creances: {
    tab: 'fondamentaux',
    vue: 'comparaison',
    read: (f) => {
      const days = f.series('Délai de paiement des clients (jours)')
      const now = days.at(-1)
      const before = days.at(-2)
      if (!now) return amount(f.series('Créances clients', 'Clients', 'Créances et emplois assimilés'), (delta) => (delta !== null && delta >= 20 ? warn(`Elles gonflent de ${pct(delta, 0)} en un an.`) : null))
      return {
        value: `${fmt(now.value, 0)} jours de ventes`,
        detail: before ? `${fmt(before.value, 0)} jours en ${before.year}` : String(now.year),
        judge: () => (before && now.value - before.value >= 10 ? warn('Les clients paient de plus en plus tard.') : now.value > 90 ? warn('Plus de trois mois pour être payée : l’argent rentre lentement.') : flat('Pas de dérive visible.')),
      }
    },
  },
  caf: {
    tab: 'fondamentaux',
    read: (f) => {
      const value = f.selfFinancing?.cash_flow_before_working_capital
      if (value == null) return { missing: NO_ACCOUNT }
      return { value: money(value), detail: f.selfFinancing!.source_report_title, judge: () => (value > 0 ? good('Positive : le métier fait rentrer de l’argent.') : warn('Négative : le métier consomme de l’argent.')) }
    },
  },
  'valeur-comptable': {
    tab: 'fondamentaux',
    read: (f) => {
      if (f.equity === null || !f.marketCap || !f.closePrice) return { missing: 'capitaux propres ou nombre de titres inconnus' }
      return { value: `${fmt(f.equity / (f.marketCap / f.closePrice), 0)} FCFA par action`, detail: `cours : ${fmt(f.closePrice, 0)} FCFA` }
    },
  },
  tresorerie: {
    tab: 'fondamentaux',
    read: (f) => {
      const read = amount(f.series('Trésorerie', 'Total trésorerie-actif'))
      const cash = f.last('Trésorerie', 'Total trésorerie-actif')
      return 'missing' in read || cash === null || !f.marketCap ? read : { ...read, detail: `${read.detail} · ${pct((cash / f.marketCap) * 100, 0)} de la capitalisation` }
    },
  },
  immobilisations: { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series('Immobilisations corporelles', 'Total actif immobilisé', 'Actif immobilisé')) },
  stocks: { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series('Stocks', 'Stocks et encours')) },
  bfr: {
    tab: 'fondamentaux',
    vue: 'comparaison',
    read: (f) => {
      const stocks = f.last('Stocks', 'Stocks et encours')
      const clients = f.last('Créances clients', 'Clients')
      const suppliers = f.last('Dettes fournisseurs', "Fournisseurs d'exploitation")
      return stocks === null || clients === null || suppliers === null ? { missing: 'stocks, clients ou fournisseurs ' + NO_ACCOUNT } : { value: money(stocks + clients - suppliers), detail: 'stocks + clients − fournisseurs, en fin d’année' }
    },
  },
  pnb: { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series('Produit net bancaire', 'PNB'), (delta) => (delta === null ? null : delta < 0 ? warn('Il recule sur un an.') : delta >= 3 ? good('Il progresse sur un an.') : flat('Presque stable sur un an.'))) },
  'cout-risque': {
    tab: 'fondamentaux',
    vue: 'comparaison',
    read: (f) => {
      const costs = f.series('Coût du risque')
      const revenue = new Map(f.series('Produit net bancaire', 'PNB').map((p) => [p.year, p.value]))
      const shares = costs.flatMap((p) => (revenue.get(p.year) ? [{ year: p.year, percent: (Math.abs(p.value) / revenue.get(p.year)!) * 100 }] : []))
      const now = shares.at(-1)
      const before = shares.at(-2)
      if (!now) return { missing: NO_ACCOUNT }
      return {
        value: `${pct(now.percent)} du PNB`,
        detail: before ? `${pct(before.percent)} en ${before.year}` : String(now.year),
        judge: () => (!before ? null : now.percent - before.percent >= 5 ? warn('En nette hausse : les crédits se dégradent.') : now.percent < before.percent ? good('En baisse sur un an.') : flat('Stable.')),
      }
    },
  },
  'chiffre-affaires': { tab: 'fondamentaux', vue: 'comparaison', read: (f) => amount(f.series(...revenueNames), (delta) => (delta === null ? null : delta < 0 ? warn('Il recule sur un an.') : good('Il progresse sur un an.'))) },
  saisonnalite: {
    tab: 'etude',
    read: (f) => (f.company.is_seasonal ? { value: { oui: 'Activité saisonnière', partiellement: 'En partie saisonnière', non: 'Peu saisonnière' }[f.company.is_seasonal], detail: f.company.seasonal_detail || 'calendrier mois par mois plus bas dans cet onglet' } : { missing: 'à renseigner dans la fiche, plus bas dans cet onglet' }),
  },
  detachement: {
    tab: 'operations',
    read: (f) => (f.dividend?.last_date ? { value: `Dernier dividende le ${frenchDate(f.dividend.last_date)}`, detail: f.dividend.last_amount === null ? null : `${fmt(f.dividend.last_amount)} FCFA par action` } : { missing: 'aucun dividende récent' }),
  },
  'nature-donnee': { tab: 'cours', read: (f) => (f.quoteDate ? { value: `Cours du ${frenchDate(f.quoteDate)}`, detail: 'PER, rendement et capitalisation en dépendent' } : { missing: 'aucun cours connu' }) },
  frais: { tab: 'backtest', read: () => ({ value: `Environ ${pct(ROUND_TRIP_FEES)} l’aller-retour`, detail: '1,2 % par ordre, le réglage par défaut du backtest' }) },
  atr: {
    tab: 'cours',
    read: (f) => (f.signal?.atr_relative_percent == null ? { missing: 'pas assez de séances' } : { value: `${pct(f.signal.atr_relative_percent)} du cours par séance`, judge: () => (f.signal!.atr_relative_percent! < 1 ? warn('Trop peu de mouvement pour couvrir les frais.') : flat(`À comparer aux ${pct(ROUND_TRIP_FEES)} de frais d’un aller-retour.`)) }),
  },
  rsi: {
    tab: 'cours',
    read: (f) => {
      const rsi = f.signal?.details?.rsi?.value
      return rsi == null ? { missing: 'pas assez de séances' } : { value: fmt(rsi, 0), judge: () => (rsi >= 70 ? warn('Au-dessus de 70 : le titre a beaucoup monté.') : rsi <= 30 ? good('Sous 30 : le titre a beaucoup baissé.') : flat('Entre 30 et 70 : pas d’excès.')) }
    },
  },
  'support-resistance': { tab: 'cours', read: () => ({ missing: 'à repérer toi-même sur le graphique des cours' }) },
  speculation: { tab: 'cours', read: () => ({ missing: 'ton objectif et ton seuil de sortie, à décider avant d’acheter' }) },
}

function pressure(f: Facts): Verdict | null {
  const up = f.exposures.filter((e) => e.pressure === 'favorable').length
  const down = f.exposures.filter((e) => e.pressure === 'defavorable').length
  if (up > 0 && down > 0) return flat('Mouvements contraires : regarde lequel pèse le plus.')
  return up > 0 ? good('Vent porteur sur 3 mois.') : down > 0 ? warn('Vent contraire sur 3 mois.') : flat('Pas de mouvement marqué sur 3 mois.')
}

function sectorFactorReading(f: Facts, code: RegExp, missing: string): Read {
  const factor = f.sectorFactor(code)
  if (!factor || factor.last_value === null) return { missing }
  const isRate = factor.change_3m_points !== null
  return {
    value: `${fmt(factor.last_value)}${isRate ? ' %' : ''}`,
    detail: `${factor.name} · ${isRate ? (factor.change_3m_points === 0 ? 'inchangé depuis 3 mois' : `${fmt(factor.change_3m_points)} point en 3 mois`) : factor.change_3m_percent === null ? '' : `${signed(factor.change_3m_percent)} en 3 mois`}`,
    judge: () => (factor.pressure === 'favorable' ? good('Favorable à ce secteur.') : factor.pressure === 'defavorable' ? warn('Défavorable à ce secteur.') : null),
  }
}

export const hasIndicator = (id: string): boolean => id in INDICATORS

function studyAccounts(f: Facts): StudyAccounts | null {
  if (f.year === null) return null
  const annualEnd = `${f.year}-12-31`
  const report = (end: string) => {
    const counts = new Map<number, number>()
    for (const line of f.history.lines) for (const v of line.values) if (v.period_end_date === end && v.source_report_id !== null) counts.set(v.source_report_id, (counts.get(v.source_report_id) ?? 0) + 1)
    const id = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
    return f.history.reports.find((r) => r.id === id) ?? null
  }
  const hasNet = (end: string) => lineNamed(f.history, netNames, f.norm)?.values.some((v) => v.period_end_date === end)
  const interimEnd = f.history.periods.filter((end) => end > annualEnd && hasNet(end)).sort().at(-1)
  const months = (Date.parse(f.today) - Date.parse(annualEnd)) / 86_400_000 / 30.4
  return {
    norm: f.norm,
    annual: readPeriod(f.history, annualEnd, report(annualEnd)),
    interim: interimEnd ? readPeriod(f.history, interimEnd, report(interimEnd)) : null,
    years: f.series(...netNames).map((p) => p.year),
    outdated: months > 18,
  }
}

/** Points de vigilance d'abord, puis les bons, puis le reste ; sans chiffre en dernier. */
const rank = (r: StudyReading) => (r.value === null ? 3 : r.guides.some((g) => g.verdict?.status === 'vigilance') ? 0 : r.guides.some((g) => g.verdict?.status === 'bon') ? 1 : 2)

export function studyCompany(sources: StudySources, tags: AssignedTag[], today: string): CompanyStudy {
  const facts = buildFacts(sources, today)
  const readings = new Map<string, StudyReading & { judge?: (code: string) => Verdict | null }>()
  for (const { tag } of tags) {
    for (const wanted of STUDY_GUIDES[tag.code]?.indicators ?? []) {
      const id = wanted.glossaryId
      const indicator = id ? INDICATORS[id] : undefined
      if (!id || !indicator) continue
      let reading = readings.get(id)
      if (!reading) {
        const read = indicator.read(facts)
        const found = 'missing' in read ? null : read
        reading = { id, label: wanted.label, value: found?.value ?? null, detail: found?.detail || null, missing: 'missing' in read ? read.missing : null, tab: indicator.tab, vue: indicator.vue, guides: [], judge: found?.judge }
        readings.set(id, reading)
      }
      reading.guides.push({ code: tag.code, tag: tag.label, hint: wanted.hint, verdict: reading.judge?.(tag.code) ?? null })
    }
  }
  return {
    readings: [...readings.values()].map(({ judge: _judge, ...reading }) => reading).sort((a, b) => rank(a) - rank(b)),
    accounts: studyAccounts(facts),
  }
}

/** Combien d'indicateurs favorables, à surveiller, neutres ou sans chiffre : même ordre que l'affichage. */
export function studyCounts(readings: StudyReading[]): { vigilance: number; bon: number; neutre: number; missing: number } {
  const counts = [0, 0, 0, 0]
  for (const reading of readings) counts[rank(reading)]++
  return { vigilance: counts[0], bon: counts[1], neutre: counts[2], missing: counts[3] }
}
