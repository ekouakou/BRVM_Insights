/**
 * Historique des lignes comptables (api_account_lines.php) : les lignes que
 * les rapports publient pour la période N et la même période N-1, comparées
 * d'une année sur l'autre. Fonctions pures, testées dans accountLines.test.ts.
 */

export const ACCOUNT_LINES_ENDPOINT = 'api_account_lines.php'

export type AccountSection = 'resultat' | 'bilan' | 'flux' | 'ratios' | 'autre'
export type AccountValueKind = 'montant' | 'pourcentage' | 'nombre'

export interface AccountValue {
  period_end_date: string
  /** Montants en francs CFA ; pourcentages et nombres tels quels. */
  value: number
  source: 'manuel' | 'rapport'
  source_report_id: number | null
}

export interface AccountLine {
  id: number
  label: string
  section: AccountSection
  value_kind: AccountValueKind
  sort_order: number
  values: AccountValue[]
}

export interface AccountHistory {
  lines: AccountLine[]
  periods: string[]
}

export interface AccountReport {
  id: number
  title: string
  report_type: string
  publish_date: string | null
  /** Lignes déjà enregistrées depuis ce rapport. */
  saved_lines: number
}

/** Une ligne de la grille de saisie : une valeur par période, dans l'unité choisie. */
export interface AccountGridRow {
  label: string
  section: AccountSection
  value_kind: AccountValueKind
  values: (number | null)[]
}

export interface AccountProposal {
  periods: string[]
  unit_multiplier: number | null
  rows: AccountGridRow[]
  /** Lignes que le rapport donne deux fois avec des valeurs différentes. */
  conflicts: number
}

export const ACCOUNT_SECTIONS: { id: AccountSection; label: string }[] = [
  { id: 'resultat', label: 'Compte de résultat' },
  { id: 'bilan', label: 'Bilan' },
  { id: 'flux', label: 'Flux de trésorerie' },
  { id: 'ratios', label: 'Ratios' },
  { id: 'autre', label: 'Autres lignes' },
]

export const ACCOUNT_KINDS: { id: AccountValueKind; label: string }[] = [
  { id: 'montant', label: 'Montant (FCFA)' },
  { id: 'pourcentage', label: 'Pourcentage' },
  { id: 'nombre', label: 'Nombre' },
]

export const ACCOUNT_UNITS: { value: number; label: string }[] = [
  { value: 1, label: 'Francs CFA' },
  { value: 1_000, label: 'Milliers de FCFA' },
  { value: 1_000_000, label: 'Millions de FCFA' },
  { value: 1_000_000_000, label: 'Milliards de FCFA' },
]

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** Une réponse inattendue (panne, ancienne version du serveur) ne doit jamais faire tomber l'écran. */
export function safeHistory(data: unknown): AccountHistory {
  const value = data as Partial<AccountHistory> | null | undefined
  const lines = Array.isArray(value?.lines) ? value.lines.map((line) => ({ ...line, values: Array.isArray(line.values) ? line.values : [] })) : []
  return { lines, periods: Array.isArray(value?.periods) ? value.periods : [] }
}

export interface PeriodGroup {
  /** « 09-30 » : toutes les périodes qui finissent ce jour-là, quelle que soit l'année. */
  monthDay: string
  label: string
  years: number[]
}

/**
 * Les périodes comparables entre elles : septembre 2024, 2025 et 2026 vont
 * ensemble, décembre 2025 à part. Le groupe le plus fourni vient en premier
 * (à égalité, celui dont la dernière année est la plus récente).
 */
export function periodGroups(periods: string[]): PeriodGroup[] {
  const groups = new Map<string, number[]>()
  for (const period of periods) {
    const monthDay = period.slice(5)
    const years = groups.get(monthDay) ?? []
    years.push(Number(period.slice(0, 4)))
    groups.set(monthDay, years)
  }
  return [...groups.entries()]
    .map(([monthDay, years]) => ({ monthDay, label: periodLabel(monthDay), years: [...new Set(years)].sort((a, b) => a - b) }))
    .sort((a, b) => b.years.length - a.years.length || b.years[b.years.length - 1] - a.years[a.years.length - 1] || b.monthDay.localeCompare(a.monthDay))
}

/** « À fin septembre » ; une fin de période qui n'est pas une fin de mois garde son jour. */
export function periodLabel(monthDay: string): string {
  const [month, day] = monthDay.split('-').map(Number)
  const name = MONTHS[month - 1] ?? monthDay
  return day >= 28 ? `À fin ${name}` : `Au ${day} ${name}`
}

export interface YearPoint {
  year: number
  value: number
  source: AccountValue['source']
}

/** Les valeurs d'une ligne pour une même fin de période, année après année. */
export function yearSeries(line: AccountLine, monthDay: string): YearPoint[] {
  return line.values
    .filter((v) => v.period_end_date.slice(5) === monthDay)
    .map((v) => ({ year: Number(v.period_end_date.slice(0, 4)), value: v.value, source: v.source }))
    .sort((a, b) => a.year - b.year)
}

/**
 * Évolution entre deux années : en % pour un montant ou un nombre, en points
 * pour un pourcentage (passer de 29,7 % à 24,9 % = −4,8 points, pas −16 %).
 * null quand elle n'a pas de sens (base nulle, ou années non consécutives).
 */
export function change(kind: AccountValueKind, previous: YearPoint | undefined, current: YearPoint | undefined): number | null {
  if (!previous || !current || current.year - previous.year !== 1) return null
  if (kind === 'pourcentage') return current.value - previous.value
  if (previous.value === 0) return null
  return ((current.value - previous.value) / Math.abs(previous.value)) * 100
}

export function formatChange(kind: AccountValueKind, value: number | null): string {
  if (value === null) return '—'
  const text = Math.abs(value).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return kind === 'pourcentage' ? `${sign}${text} pt` : `${sign}${text} %`
}

/** Une valeur lisible : montants en milliards, millions ou milliers de FCFA selon leur taille. */
export function formatValue(kind: AccountValueKind, value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  if (kind === 'pourcentage') return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`
  if (kind === 'nombre') return value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
  const abs = Math.abs(value)
  const scaled = (divisor: number, unit: string) => `${(value / divisor).toLocaleString('fr-FR', { maximumFractionDigits: abs / divisor >= 100 ? 1 : 2 })} ${unit}`
  if (abs >= 1_000_000_000) return scaled(1_000_000_000, 'Md')
  if (abs >= 1_000_000) return scaled(1_000_000, 'M')
  if (abs >= 1_000) return scaled(1_000, 'k')
  return value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })
}

/**
 * Un nombre tapé ou collé à la française : « 2 026 276 », « -16,3% »,
 * « (4 366) » pour un négatif. null si ce n'est pas un nombre.
 */
export function parseAmount(text: string): number | null {
  let value = text.replace(/[\s\u00a0\u202f\u2009]/g, '').replace(/[−–—]/g, '-').replace(/%$/, '')
  let negative = false
  const parenthesised = /^\((.+)\)$/.exec(value)
  if (parenthesised) {
    negative = true
    value = parenthesised[1]
  }
  if (!/^[+-]?(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$|^[+-]?\d+\.\d+$/.test(value)) return null
  if (value.includes(',') || /^[+-]?\d{1,3}(\.\d{3})+$/.test(value)) value = value.replace(/\./g, '').replace(',', '.')
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return negative ? -number : number
}

/** La même fin de période un an plus tôt (le 29 février devient le 28). */
export function previousYear(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  if (!year || !month || !day) return ''
  const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate()
  return `${String(year - 1).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

/**
 * Un tableau collé depuis un tableur ou un PDF : une ligne par ligne
 * comptable, le libellé puis les valeurs (séparés par des tabulations ou par
 * au moins deux espaces). Les colonnes sont prises dans l'ordre, jusqu'au
 * nombre de périodes de la grille.
 */
export function parsePastedRows(text: string, periodCount: number): AccountGridRow[] {
  const rows: AccountGridRow[] = []
  for (const raw of text.split(/\r?\n/)) {
    const cells = raw.split(/\t| {2,}/).map((cell) => cell.trim()).filter((cell) => cell !== '')
    if (cells.length < 2 || parseAmount(cells[0]) !== null) continue
    const numbers = cells.slice(1).map((cell) => ({ value: parseAmount(cell), percent: cell.endsWith('%') }))
    if (numbers.every((n) => n.value === null)) continue
    const kept = numbers.slice(0, periodCount)
    const percent = kept.some((n) => n.percent)
    rows.push({
      label: cells[0],
      section: percent ? 'ratios' : 'autre',
      value_kind: percent ? 'pourcentage' : 'montant',
      values: Array.from({ length: periodCount }, (_, i) => kept[i]?.value ?? null),
    })
  }
  return rows
}

export const emptyRow = (periodCount: number): AccountGridRow => ({ label: '', section: 'autre', value_kind: 'montant', values: Array.from({ length: periodCount }, () => null) })
