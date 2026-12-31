/**
 * Saisonnalité des cours (Backend/brvm-api/api_price_seasonality.php) :
 * types et lectures communes à l'écran et à l'onglet Étude. Le calcul est côté
 * serveur (class/PriceSeasonality.php).
 */
import { fmt } from './format'

export const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export type MonthLabel = 'fort' | 'faible' | 'mixte' | 'insuffisant'
export interface SeasonMonth {
  month: number
  years: number
  up: number
  median: number | null
  mean: number | null
  best: number | null
  worst: number | null
  label: MonthLabel
}
export interface SeasonProfile {
  /** Variation moyenne d'un mois, toutes saisons confondues : la tendance de fond. */
  drift: number
  /** Écart de chaque mois à cette tendance. */
  seasonal: Record<string, number>
  /** Ce même écart cumulé depuis le début de l'année. */
  path: Record<string, number>
  /** Fin du mois où l'année type est au plus bas, au plus haut. */
  buy: number
  sell: number
  gain: number
}
export interface SeasonTest {
  fort: { tests: number; up: number }
  faible: { tests: number; down: number }
  all: { tests: number; up: number }
  window?: { years: number; repeated: number; difference: number | null }
}
export interface WindowTest {
  years: number
  repeated: number
  difference: number | null
}
export interface YearExtreme {
  year: number
  low: number
  low_date: string
  high: number
  high_date: string
  rise_percent: number
  low_first: boolean
  change_percent: number
}
export type AdviceAction = 'acheter' | 'vendre' | 'attendre'
export interface SeasonAdvice {
  year: number
  month: number
  action: AdviceAction
  label: MonthLabel
  /** Années où ce mois a monté, sur combien. */
  up: number
  years: number
  median: number | null
}
/** Le conseil rejoué sur le passé, toutes sociétés ensemble. `right` : hausses après « acheter », baisses après « vendre », hausses pour « tous ». */
export interface AdviceTest {
  acheter: { tests: number; right: number; percent: number | null; mean: number | null }
  vendre: { tests: number; right: number; percent: number | null; mean: number | null }
  tous: { tests: number; right: number; percent: number | null; mean: number | null }
}
export interface SeasonCompany {
  company_id: number
  symbol: string
  name: string
  sector_name: string | null
  history_start: string | null
  years_covered: number
  months: SeasonMonth[]
  strong: number[]
  weak: number[]
  profile: SeasonProfile | null
  window_test: WindowTest | null
  window_test_excess: WindowTest | null
  dividend_months: number[]
  test: SeasonTest | null
  test_excess: SeasonTest | null
  advice: SeasonAdvice | null
  missing: string | null
  /** Seulement dans le détail : variation de chaque mois, 'AAAA-MM' => %. */
  returns?: Record<string, number>
  extremes?: YearExtreme[]
}
export interface SeasonMarket {
  returns: Record<string, number>
  months: SeasonMonth[]
  profile: SeasonProfile | null
}
export interface SeasonRules {
  min_years: number
  agreement_percent: number
  min_months_in_year: number
  min_years_in_profile: number
}
export interface SeasonOverview {
  session_date: string | null
  rules: SeasonRules
  market: SeasonMarket
  target: { year: number; month: number }
  advice_test: AdviceTest
  test: SeasonTest
  test_excess: SeasonTest
  companies: SeasonCompany[]
}
export interface SeasonDetail {
  session_date: string | null
  rules: SeasonRules
  market: SeasonMarket
  target: { year: number; month: number }
  advice_test: AdviceTest
  company: SeasonCompany
}

const share = (part: number, total: number) => (total > 0 ? (part / total) * 100 : null)
export const signed = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${fmt(Math.abs(value), digits)} %`

export const monthList = (months: number[]): string => (months.length === 0 ? '—' : months.map((m) => MONTHS_SHORT[m - 1]).join(', '))

export const LABELS: Record<MonthLabel, { text: string; className: string }> = {
  fort: { text: 'Fort', className: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  faible: { text: 'Faible', className: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300' },
  mixte: { text: 'Mixte', className: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
  insuffisant: { text: 'Trop peu d’années', className: 'text-ink-3' },
}

/** Couleur d'une case de l'historique : vert pour une hausse, rouge pour une baisse, plus soutenu quand le mouvement est grand. Le chiffre est toujours écrit dans la case. */
export function cellClass(value: number | undefined): string {
  if (value === undefined) return 'text-ink-3'
  const size = Math.abs(value)
  const step = size < 2 ? 0 : size < 5 ? 1 : size < 10 ? 2 : 3
  if (value > 0)
    return [
      'bg-emerald-50 dark:bg-emerald-950/40',
      'bg-emerald-100 dark:bg-emerald-900/50',
      'bg-emerald-200 dark:bg-emerald-800/60',
      'bg-emerald-300 dark:bg-emerald-700/70',
    ][step]
  if (value < 0)
    return ['bg-red-50 dark:bg-red-950/40', 'bg-red-100 dark:bg-red-900/50', 'bg-red-200 dark:bg-red-800/60', 'bg-red-300 dark:bg-red-700/70'][step]
  return ''
}

/** Les années de l'historique, de la plus récente à la plus ancienne, avec la variation de chaque mois. */
export function yearRows(returns: Record<string, number>): { year: number; months: (number | undefined)[]; total: number | null }[] {
  const years = [...new Set(Object.keys(returns).map((k) => Number(k.slice(0, 4))))].sort((a, b) => b - a)
  return years.map((year) => {
    const months = Array.from({ length: 12 }, (_, i) => returns[`${year}-${String(i + 1).padStart(2, '0')}`])
    const known = months.filter((v): v is number => v !== undefined)
    // Variation composée des mois connus : la variation de l'année quand les douze sont là.
    const total = known.length > 0 ? (known.reduce((acc, v) => acc * (1 + v / 100), 1) - 1) * 100 : null
    return { year, months, total }
  })
}

/** Les tests mis en phrases : ce qui s'est répété, et ce qui ne s'est pas répété. */
export function testReading(test: SeasonTest, excess: SeasonTest) {
  const strong = share(test.fort.up, test.fort.tests)
  const base = share(test.all.up, test.all.tests)
  const weak = share(test.faible.down, test.faible.tests)
  const strongExcess = share(excess.fort.up, excess.fort.tests)
  const baseExcess = share(excess.all.up, excess.all.tests)
  const weakExcess = share(excess.faible.down, excess.faible.tests)
  const baseDownExcess = baseExcess === null ? null : 100 - baseExcess
  // Trois points d'avance : en dessous, l'écart tient au hasard avec si peu d'années.
  const own = strongExcess !== null && baseExcess !== null && strongExcess >= baseExcess + 3 && weakExcess !== null && baseDownExcess !== null && weakExcess >= baseDownExcess + 3
  const market = strong !== null && base !== null && strong >= base + 3
  const window = excess.window
  return { strong, base, weak, strongExcess, baseExcess, weakExcess, baseDownExcess, own, market, window, rawWindow: test.window }
}

export const pct = (value: number | null) => (value === null ? '—' : `${fmt(value, 0)} %`)

export const ADVICE: Record<AdviceAction, { label: string; className: string }> = {
  acheter: { label: 'Acheter', className: 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-gray-950' },
  vendre: { label: 'Vendre', className: 'bg-red-600 text-white dark:bg-red-500 dark:text-gray-950' },
  attendre: { label: 'Attendre', className: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-100' },
}

export const targetLabel = (target: { year: number; month: number }) => `${MONTHS[target.month - 1].toLowerCase()} ${target.year}`

/** Pourquoi ce conseil, en une phrase. */
export function adviceReason(advice: SeasonAdvice | null, symbol: string): string {
  if (!advice) return 'Pas de cours : pas de conseil.'
  const month = MONTHS[advice.month - 1]
  if (advice.years < 3) return `${month} n’est connu que sur ${advice.years} année${advice.years > 1 ? 's' : ''} pour ${symbol} : trop peu pour conseiller.`
  const history = `${month} a monté ${advice.up} année${advice.up > 1 ? 's' : ''} sur ${advice.years} pour ${symbol} (médiane ${signed(advice.median)})`
  if (advice.action === 'acheter') return `${history} : un mois généralement fort.`
  if (advice.action === 'vendre') return `${history} : un mois généralement faible.`
  return `${history} : ni fort ni faible d’une année sur l’autre.`
}

/** Ce que le conseil a valu dans le passé, en une phrase. */
export function adviceTrack(action: AdviceAction, test: AdviceTest): string | null {
  const base = test.tous
  if (action === 'attendre' || base.percent === null) return null
  const t = test[action]
  if (t.percent === null) return null
  return action === 'acheter'
    ? `Rejoué sur le passé, ce conseil a été suivi d’une hausse ${fmt(t.percent, 0)} % du temps (${t.tests} cas), contre ${fmt(base.percent, 0)} % pour un mois pris au hasard ; variation moyenne ${signed(t.mean)} contre ${signed(base.mean)}.`
    : `Rejoué sur le passé, ce conseil a été suivi d’une baisse ${fmt(t.percent, 0)} % du temps (${t.tests} cas), contre ${fmt(100 - base.percent, 0)} % pour un mois pris au hasard ; variation moyenne ${signed(t.mean)} contre ${signed(base.mean)}.`
}
