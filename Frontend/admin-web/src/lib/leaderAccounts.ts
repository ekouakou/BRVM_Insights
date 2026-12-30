/**
 * Les comptes de l'onglet « Fondamentaux » dans « Leaders par secteur »
 * (api_sector_leaders.php, action `accounts`) : mêmes lignes, mêmes ratios et
 * mêmes points à retenir que dans le tableau de bord de la société.
 */
import { change, periodLabel, periodReports, safeHistory, yearSeries, type AccountHistory, type AccountLine, type AccountValueKind, type SourceReport } from './accountLines'
import { exceptionalGain, highlightsOf, isImportant, lineNamed, normOf, trendOf, withRatios, type Highlight } from './accountRatios'
import type { LeaderCompany } from './sectorLeaders'

export interface AccountsOverview {
  companies: {
    company_id: number
    /** « SYSCOHADA » quand la société publie aussi en IFRS et que ces comptes-ci sont lus. */
    norm: string
    /** Fin du dernier exercice annuel : celui de la note. */
    annual: string
    /** Fin de la dernière période publiée depuis (trimestre, semestre, neuf mois). */
    interim: string | null
    annual_report_id: number | null
    interim_report_id: number | null
    periods: string[]
    lines: AccountLine[]
  }[]
  reports: SourceReport[]
}

export interface AccountRow {
  label: string
  kind: AccountValueKind
  current: number | null
  previous: number | null
  change: number | null
  trend: 'bon' | 'vigilance' | null
}

export interface AccountPeriod {
  end: string
  /** « 2025 » pour un exercice, « fin juin 2026 » pour une période plus courte. */
  label: string
  report: SourceReport | null
  highlights: Highlight[]
  /** Lignes et ratios qui comptent pour décider, avec la même période un an plus tôt. */
  rows: AccountRow[]
}

export interface LeaderAccounts {
  norm: string
  /** Gain exceptionnel qui pèse dans le résultat de l’exercice noté ; null sinon. */
  exceptional: { share: number; loss: boolean } | null
  annual: AccountPeriod
  interim: AccountPeriod | null
}

/** Emprunter et prêter est le métier d'une banque : sa dette et sa trésorerie ne se lisent pas ainsi. */
const NOT_FOR_BANKS = /^(dette|ebitda|marge ebitda|couverture des intérêts|trésorerie$|fonds de roulement|liquidité|flux)/i

/** Une période d'une société : points à retenir, lignes et ratios qui comptent. `history` vient de withRatios. */
export function readPeriod(history: AccountHistory, end: string, report: SourceReport | null): AccountPeriod {
  const monthDay = end.slice(5)
  const year = Number(end.slice(0, 4))
  const found = highlightsOf(history, monthDay)
  const bank = history.lines.some((line) => /^produit net bancaire/i.test(line.label))
  return {
    end,
    label: monthDay === '12-31' ? String(year) : `${periodLabel(monthDay).replace('À fin', 'fin').replace('Au', 'au')} ${year}`,
    report,
    highlights: found?.year === year ? found.items : [],
    rows: history.lines.filter((line) => isImportant(line) && !(bank && NOT_FOR_BANKS.test(line.label))).flatMap((line) => {
      const series = yearSeries(line, monthDay)
      const current = series.find((p) => p.year === year)
      if (!current) return []
      const previous = series.find((p) => p.year === year - 1)
      const delta = change(line.value_kind, previous, current)
      const label = normOf(line.label) ? line.label.replace(/\s\([^()]+\)$/, '') : line.label
      return [{ label, kind: line.value_kind, current: current.value, previous: previous?.value ?? null, change: delta, trend: trendOf(line, delta) }]
    }),
  }
}

/** Rattache à chaque société ses comptes ; absents tant que le serveur n'a pas répondu, ou s'ils sont trop anciens. */
export function withAccounts(companies: LeaderCompany[], overview: AccountsOverview | undefined): LeaderCompany[] {
  if (!Array.isArray(overview?.companies)) return companies
  const reports = new Map(overview.reports.map((r) => [r.id, r]))
  const byId = new Map(overview.companies.map((c) => [c.company_id, c]))
  return companies.map((company) => {
    const found = byId.get(company.company_id)
    if (!found) return company
    const history = withRatios(safeHistory({ lines: found.lines, periods: found.periods, reports: overview.reports }))
    const report = (id: number | null) => (id === null ? null : (reports.get(id) ?? null))
    return {
      ...company,
      accounts: {
        norm: found.norm,
        exceptional: exceptionalGain(history, found.norm, found.annual),
        annual: readPeriod(history, found.annual, report(found.annual_report_id)),
        interim: found.interim === null ? null : readPeriod(history, found.interim, report(found.interim_report_id)),
      },
    }
  })
}

/** L'alerte à afficher quand un gain exceptionnel flatte le résultat de l'exercice noté. */
export function exceptionalText(company: LeaderCompany): string | null {
  const found = company.accounts?.exceptional
  if (!found) return null
  const year = company.accounts!.annual.label
  return found.loss
    ? `perte ${year} réduite par un gain exceptionnel`
    : `bénéfice ${year} en partie exceptionnel (gain avant impôt égal à ${Math.round(found.share * 100)} % du bénéfice net)`
}

const rowOf = (period: AccountPeriod | null | undefined, label: string): AccountRow | undefined => period?.rows.find((r) => r.label.toLowerCase() === label.toLowerCase())

/**
 * Bénéfice de la dernière période publiée depuis l'exercice, face à la même période un an plus tôt.
 * `growth` est null quand un pourcentage ne dirait rien : en perte, après une perte, ou sans période comparable.
 */
export function interimIncome(company: LeaderCompany): { label: string; loss: boolean; growth: number | null } | null {
  const interim = company.accounts?.interim
  const row = rowOf(interim, 'Résultat net')
  if (!interim || !row || row.current === null) return null
  const loss = row.current < 0
  return { label: interim.label, loss, growth: !loss && row.previous !== null && row.previous > 0 ? row.change : null }
}

export interface InterimAccounts {
  /** Dernier exercice annuel connu, « 2025 ». */
  annual: string
  norm: string
  /** Trimestres, semestre ou neuf mois publiés depuis, du plus ancien au plus récent. */
  periods: AccountPeriod[]
}

/**
 * Tout ce que la société a publié depuis son dernier exercice annuel. Une
 * société qui publie en deux normes est lue dans celle dont les chiffres sont
 * les plus récents, jamais dans les deux. `history` vient de withRatios.
 */
export function interimAccounts(history: AccountHistory): InterimAccounts | null {
  const best = [...new Set(history.lines.map((line) => normOf(line.label)))]
    .sort()
    .map((norm) => {
      const known = [['Résultat net', "Résultat net de l'exercice"], ["Chiffre d'affaires", 'CA', 'Produit net bancaire', 'PNB']].map((names) => lineNamed(history, names, norm))
      return { norm, ends: [...new Set(known.flatMap((line) => line?.values.map((v) => v.period_end_date) ?? []))].sort() }
    })
    .filter(({ ends }) => ends.length > 0)
    .sort((a, b) => b.ends[b.ends.length - 1].localeCompare(a.ends[a.ends.length - 1]))[0]
  const annual = best?.ends.filter((end) => end.endsWith('-12-31')).pop()
  if (!best || !annual) return null
  const ofNorm = { ...history, lines: history.lines.filter((line) => normOf(line.label) === best.norm) }
  return {
    annual: annual.slice(0, 4),
    norm: best.norm,
    periods: best.ends.filter((end) => end > annual).map((end) => readPeriod(ofNorm, end, periodReports(ofNorm, end)[0]?.report ?? null)),
  }
}
