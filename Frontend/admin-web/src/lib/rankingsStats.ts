/** Calculs de l'export des classements : tout part des lignes quotidiennes de api_rankings_daily.php. */

export interface RankingsDaily {
  quotes: { company_id: number; date: string; open: number; close: number; variation_percent: number | null; volume: number | null; turnover: number | null }[]
  flow: (FlowSums & { company_id: number; date: string; low_seen: number | null; high_seen: number | null })[]
  /** hour null : fixing de clôture. */
  hourly: (FlowSums & { company_id: number; hour: number | null; days: number })[]
  book: { company_id: number; date: string; bid_qty: number | null; ask_qty: number | null; spread_percent: number | null }[]
  indices: { date: string; value: number; variation_percent: number | null }[]
  dividends: { company_id: number; date: string; net_amount: number }[]
  splits: { company_id: number; date: string; ratio: number }[]
  meetings: { company_id: number; date: string }[]
  /** Jours de fermeture de la bourse. */
  holidays: { date: string }[]
  companies: { company_id: number; symbol: string; name: string; sector_id: number | null; sector: string | null }[]
  /** Tous les indices de la BRVM, séance par séance. */
  index_series: { code: string; name: string; date: string; value: number; variation_percent: number | null }[]
  factors: { factor_id: number; code: string; name: string; category: 'matiere_premiere' | 'change' | 'taux'; unit: string; frequency: 'quotidien' | 'mensuel' | 'decision'; source_name: string }[]
  /** Depuis treize mois avant le début de la période. */
  factor_values: FactorValue[]
  /** Taux en vigueur avant cette fenêtre. */
  rate_before: FactorValue[]
  company_factors: (Exposure & { company_id: number })[]
  sector_factors: (Exposure & { sector_id: number })[]
  /** Premier et dernier relevé officiel de la période, par entreprise. */
  valuation: { company_id: number; date: string; per: number | null; yield_net_percent: number | null }[]
  /** company_ids : identifiants séparés par des virgules ; null = article général. */
  news: { id: number; date: string; source: string; title: string; url: string; company_ids: string | null }[]
}

/** Échanges relevés, en titres et en valeur (FCFA), avec la part dont le sens a pu être estimé. */
export interface FlowSums {
  executed_volume: number
  buy_volume: number
  sell_volume: number
  executed_value: number
  buy_value: number
  sell_value: number
}
export interface FactorValue {
  factor_id: number
  date: string
  value: number
}
export interface Exposure {
  factor_id: number
  role: 'revenu' | 'cout' | 'economie'
  /** +1 : la hausse du facteur est favorable ; -1 : défavorable ; 0 : sens incertain. */
  direction: number
  rationale: string
}

export interface SeriesDay {
  date: string
  open: number
  close: number
  variation: number | null
  /** Évolution de la clôture depuis la première séance de la période, en %. */
  sinceStart: number | null
  volume: number
  turnover: number
  buyShare: number | null
  lowSeen: number | null
  highSeen: number | null
  bidQty: number | null
  askQty: number | null
  spread: number | null
}

export interface CompanySeries {
  companyId: number
  /** Séances dans l'ordre chronologique. */
  days: SeriesDay[]
  medianTurnover: number
  /** Séances sans aucun échange. */
  idle: number
  volatility: number | null
  /** Moyenne des variations quotidiennes, sans leur signe. */
  averageMove: number | null
  up: number
  down: number
  flat: number
  limitUp: number
  limitDown: number
  best: { date: string; variation: number } | null
  worst: { date: string; variation: number } | null
  /** Hausses (positif) ou baisses (négatif) d'affilée à la dernière séance. */
  streak: number
}

/** La BRVM plafonne la variation d'une séance à 7,5 % : à 7 %, le titre est au plafond ou presque. */
export const LIMIT_MOVE = 7
export const VOLUME_SPIKE = 3
export const VOLUME_SPIKE_BASE = 20
export const VOLUME_SPIKE_LATER = 5

export const average = (values: number[]): number | null => (values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length)

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Part des éléments qui vérifient la condition, en %. */
export const share = <T>(items: T[], test: (item: T) => boolean): number | null => (items.length === 0 ? null : (items.filter(test).length / items.length) * 100)

const buyShareOf = (buy: number, sell: number): number | null => (buy + sell > 0 ? (buy / (buy + sell)) * 100 : null)

export function buildSeries(daily: RankingsDaily): CompanySeries[] {
  const key = (r: { company_id: number; date: string }): string => `${r.company_id}|${r.date}`
  const flow = new Map(daily.flow.map((f) => [key(f), f]))
  const book = new Map(daily.book.map((b) => [key(b), b]))
  const byCompany = new Map<number, RankingsDaily['quotes']>()
  for (const q of daily.quotes) {
    const list = byCompany.get(q.company_id)
    if (list) list.push(q)
    else byCompany.set(q.company_id, [q])
  }
  return [...byCompany].map(([companyId, quotes]) => {
    quotes.sort((a, b) => a.date.localeCompare(b.date))
    const first = quotes[0].close
    const days = quotes.map((q): SeriesDay => {
      const f = flow.get(key(q))
      const b = book.get(key(q))
      return {
        date: q.date,
        open: q.open,
        close: q.close,
        variation: q.variation_percent,
        sinceStart: first > 0 ? (q.close / first - 1) * 100 : null,
        volume: q.volume ?? 0,
        turnover: q.turnover ?? 0,
        buyShare: f ? buyShareOf(f.buy_value, f.sell_value) : null,
        lowSeen: f?.low_seen ?? null,
        highSeen: f?.high_seen ?? null,
        bidQty: b?.bid_qty ?? null,
        askQty: b?.ask_qty ?? null,
        spread: b?.spread_percent ?? null,
      }
    })
    const moves = days.flatMap((d) => (d.variation === null ? [] : [{ date: d.date, variation: d.variation }]))
    const values = moves.map((m) => m.variation)
    const mean = average(values)
    const last = Math.sign(values[values.length - 1] ?? 0)
    let streak = 0
    for (let i = values.length - 1; last !== 0 && i >= 0 && Math.sign(values[i]) === last; i--) streak += last
    return {
      companyId,
      days,
      medianTurnover: median(days.map((d) => d.turnover)),
      idle: days.filter((d) => d.volume <= 0).length,
      volatility: mean === null || values.length < 2 ? null : Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1)),
      averageMove: average(values.map(Math.abs)),
      up: values.filter((v) => v > 0).length,
      down: values.filter((v) => v < 0).length,
      flat: values.filter((v) => v === 0).length,
      limitUp: values.filter((v) => v >= LIMIT_MOVE).length,
      limitDown: values.filter((v) => v <= -LIMIT_MOVE).length,
      best: moves.length === 0 ? null : moves.reduce((a, b) => (b.variation > a.variation ? b : a)),
      worst: moves.length === 0 ? null : moves.reduce((a, b) => (b.variation < a.variation ? b : a)),
      streak,
    }
  })
}

export interface MoveStats {
  count: number
  average: number | null
  upShare: number | null
}
const moveStats = (values: number[]): MoveStats => ({ count: values.length, average: average(values), upShare: share(values, (v) => v > 0) })

/** Écart-type (n - 1) ; null en dessous de deux valeurs. */
export function deviation(values: number[]): number | null {
  const mean = average(values)
  return mean === null || values.length < 2 ? null : Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1))
}

/**
 * La moyenne s'écarte-t-elle de la référence de plus de deux erreurs-types ?
 * En dessous, l'écart est de l'ordre de ce que le hasard produit seul.
 */
export function beyondChance(values: number[], reference: number): boolean {
  const sd = deviation(values)
  const mean = average(values)
  return sd !== null && sd > 0 && mean !== null && Math.abs(mean - reference) / (sd / Math.sqrt(values.length)) >= 2
}

/** Du lundi au vendredi, pour une entreprise ; notable : s'écarte de sa moyenne de toutes les séances au-delà du hasard. */
export function weekdayStats(days: SeriesDay[], weekdayOf: (date: string) => number): (MoveStats & { notable: boolean })[] {
  const overall = average(days.flatMap((d) => (d.variation === null ? [] : [d.variation]))) ?? 0
  return [0, 1, 2, 3, 4].map((weekday) => {
    const values = days.filter((d) => d.variation !== null && weekdayOf(d.date) === weekday).map((d) => d.variation!)
    return { ...moveStats(values), notable: beyondChance(values, overall) }
  })
}

export interface SessionMean {
  date: string
  /** Moyenne des variations des entreprises ce jour-là. */
  mean: number
  upShare: number
}

/** Une valeur par séance : les entreprises montent et baissent ensemble, elles ne font pas autant d'observations indépendantes. */
export function sessionMeans(series: CompanySeries[]): SessionMean[] {
  const byDate = new Map<string, number[]>()
  for (const s of series) for (const d of s.days) if (d.variation !== null) byDate.set(d.date, [...(byDate.get(d.date) ?? []), d.variation])
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, mean: average(values)!, upShare: share(values, (v) => v > 0)! }))
}

/** Date qui coupe la période en deux moitiés de même nombre de séances. */
export const middleDate = (sessions: string[]): string => sessions[Math.floor(sessions.length / 2)]

export interface WeekdayRow {
  count: number
  average: number | null
  upShare: number | null
  firstHalf: number | null
  secondHalf: number | null
  notable: boolean
}

/** Effet du jour de la semaine sur le marché, compté en séances, avec les deux moitiés de la période. */
export function marketWeekdays(means: SessionMean[], weekdayOf: (date: string) => number): WeekdayRow[] {
  const overall = average(means.map((m) => m.mean)) ?? 0
  const middle = middleDate(means.map((m) => m.date))
  return [0, 1, 2, 3, 4].map((weekday) => {
    const at = means.filter((m) => weekdayOf(m.date) === weekday)
    const values = at.map((m) => m.mean)
    return {
      count: at.length,
      average: average(values),
      upShare: average(at.map((m) => m.upShare)),
      firstHalf: average(at.filter((m) => m.date < middle).map((m) => m.mean)),
      secondHalf: average(at.filter((m) => m.date >= middle).map((m) => m.mean)),
      notable: beyondChance(values, overall),
    }
  })
}

export const FOLLOW_UP_CASES: { label: string; test: (v: number) => boolean }[] = [
  { label: 'Après une hausse', test: (v) => v > 0 },
  { label: 'Après une baisse', test: (v) => v < 0 },
  { label: `Après une séance à +${7} % ou plus`, test: (v) => v >= 7 },
  { label: `Après une séance à -${7} % ou moins`, test: (v) => v <= -7 },
]

/** Lendemains, toutes entreprises confondues : moyenne, moitiés de période et référence (toutes les séances). */
export function pooledFollowUps(series: CompanySeries[], middle: string): { rows: (MoveStats & { notable: boolean; firstHalf: number | null; secondHalf: number | null })[]; reference: number | null } {
  const pairs = series.flatMap((s) =>
    s.days.slice(1).flatMap((next, i) => {
      const day = s.days[i]
      return day.variation === null || next.variation === null ? [] : [{ day: day.variation, next: next.variation, date: next.date }]
    }),
  )
  const reference = average(pairs.map((p) => p.next))
  return {
    reference,
    rows: FOLLOW_UP_CASES.map(({ test }) => {
      const selected = pairs.filter((p) => test(p.day))
      return {
        ...moveStats(selected.map((p) => p.next)),
        notable: beyondChance(selected.map((p) => p.next), reference ?? 0),
        firstHalf: average(selected.filter((p) => p.date < middle).map((p) => p.next)),
        secondHalf: average(selected.filter((p) => p.date >= middle).map((p) => p.next)),
      }
    }),
  }
}

/** Variation du lendemain : après une hausse, une baisse, une forte hausse, une forte baisse. */
export function followUps(series: CompanySeries): MoveStats[] {
  const pairs = series.days.slice(1).flatMap((next, i) => {
    const day = series.days[i]
    return day.variation === null || next.variation === null ? [] : [{ day: day.variation, next: next.variation }]
  })
  return FOLLOW_UP_CASES.map(({ test }) => moveStats(pairs.filter((p) => test(p.day)).map((p) => p.next)))
}

export interface VolumeSpike {
  companyId: number
  date: string
  volume: number
  multiple: number
  variation: number | null
  next: number | null
  later: number | null
}

/** La référence s'arrête à la veille : le volume du jour ne se compare pas à lui-même. */
export function volumeSpikes(series: CompanySeries): VolumeSpike[] {
  const { days, companyId } = series
  return days.flatMap((day, i) => {
    if (i < VOLUME_SPIKE_BASE) return []
    const base = median(days.slice(i - VOLUME_SPIKE_BASE, i).map((d) => d.volume))
    if (base <= 0 || day.volume < base * VOLUME_SPIKE) return []
    const later = days[i + VOLUME_SPIKE_LATER]
    return [{ companyId, date: day.date, volume: day.volume, multiple: day.volume / base, variation: day.variation, next: days[i + 1]?.variation ?? null, later: later && day.close > 0 ? (later.close / day.close - 1) * 100 : null }]
  })
}

interface HourCell {
  hour: number | null
  /** Valeur échangée, en FCFA. */
  value: number
  share: number | null
  buyShare: number | null
}

/**
 * Répartition des échanges dans la journée, le fixing de clôture en dernier.
 * En valeur : en nombre de titres, le total de la cote ne décrirait que les actions à quelques dizaines de francs.
 */
export function hourShares(rows: RankingsDaily['hourly']): { market: HourCell[]; byCompany: Map<number, HourCell[]> } {
  const cells = (list: RankingsDaily['hourly']): HourCell[] => {
    const total = list.reduce((sum, r) => sum + r.executed_value, 0)
    const hours = [...new Set(list.map((r) => r.hour))].sort((a, b) => (a ?? 99) - (b ?? 99))
    return hours.map((hour) => {
      const at = list.filter((r) => r.hour === hour)
      const sum = (pick: (r: RankingsDaily['hourly'][number]) => number): number => at.reduce((acc, r) => acc + pick(r), 0)
      const value = sum((r) => r.executed_value)
      return { hour, value, share: total > 0 ? (value / total) * 100 : null, buyShare: buyShareOf(sum((r) => r.buy_value), sum((r) => r.sell_value)) }
    })
  }
  const byCompany = new Map<number, RankingsDaily['hourly']>()
  for (const row of rows) byCompany.set(row.company_id, [...(byCompany.get(row.company_id) ?? []), row])
  return { market: cells(rows), byCompany: new Map([...byCompany].map(([id, list]) => [id, cells(list)])) }
}

/** Rang de chaque entreprise sur un critère ; celles sans valeur n'ont pas de rang. */
export function ranksBy<T extends { company_id: number }>(rows: T[], value: (row: T) => number | null, ascending = false): Map<number, number> {
  const ranked = rows.flatMap((row) => {
    const v = value(row)
    return v === null ? [] : [{ id: row.company_id, v }]
  })
  ranked.sort((a, b) => (ascending ? a.v - b.v : b.v - a.v))
  return new Map(ranked.map((r, i) => [r.id, i + 1]))
}

/** Jours ouvrés entre la première et la dernière séance qui n'ont ni cotation ni fermeture connue. */
export function missingSessions(sessions: string[], holidays: { date: string }[]): string[] {
  const known = new Set([...sessions, ...holidays.map((h) => h.date)])
  const missing: string[] = []
  const last = sessions[sessions.length - 1]
  for (const day = new Date(`${sessions[0]}T12:00:00Z`); ; day.setUTCDate(day.getUTCDate() + 1)) {
    const iso = day.toISOString().slice(0, 10)
    if (iso >= last) return missing
    if (day.getUTCDay() % 6 !== 0 && !known.has(iso)) missing.push(iso)
  }
}

/** Évolution moyenne de la clôture sur `sessions` séances, toutes dates de départ confondues : la référence d'un « après N séances ». */
export function driftOver(series: CompanySeries[], sessions: number): number | null {
  return average(series.flatMap((s) => s.days.flatMap((d, i) => (s.days[i + sessions] && d.close > 0 ? [(s.days[i + sessions].close / d.close - 1) * 100] : []))))
}

export interface Amplitude {
  /** Mouvement médian de la clôture, sans son signe, sur 1, 5 et 20 séances (%). */
  one: number | null
  five: number | null
  twenty: number | null
  /** Part des fenêtres de 5 et de 20 séances où le mouvement dépasse le coût d'un aller-retour (%). */
  fiveBeyondCost: number | null
  twentyBeyondCost: number | null
}

/** Ce que le cours parcourt, face à ce que coûte un aller-retour (frais d'achat + frais de vente + spread). */
export function amplitude(series: CompanySeries, roundTripCost: number): Amplitude {
  const moves = (sessions: number): number[] => series.days.flatMap((d, i) => (series.days[i + sessions] && d.close > 0 ? [Math.abs(series.days[i + sessions].close / d.close - 1) * 100] : []))
  const [one, five, twenty] = [moves(1), moves(5), moves(20)]
  const middle = (values: number[]): number | null => (values.length === 0 ? null : median(values))
  return { one: middle(one), five: middle(five), twenty: middle(twenty), fiveBeyondCost: share(five, (v) => v > roundTripCost), twentyBeyondCost: share(twenty, (v) => v > roundTripCost) }
}

/** Lien entre les variations quotidiennes d'un titre et celles de l'indice : bêta, corrélation, nombre de séances. */
export function marketLink(series: CompanySeries, indexMoves: Map<string, number>): { beta: number | null; correlation: number | null; count: number } {
  const pairs = series.days.flatMap((d) => {
    const market = indexMoves.get(d.date)
    return d.variation === null || market === undefined ? [] : [[d.variation, market]]
  })
  const n = pairs.length
  if (n < 20) return { beta: null, correlation: null, count: n }
  const meanX = average(pairs.map((p) => p[1]))!
  const meanY = average(pairs.map((p) => p[0]))!
  let covariance = 0
  let varianceX = 0
  let varianceY = 0
  for (const [y, x] of pairs) {
    covariance += (x - meanX) * (y - meanY)
    varianceX += (x - meanX) ** 2
    varianceY += (y - meanY) ** 2
  }
  return { beta: varianceX > 0 ? covariance / varianceX : null, correlation: varianceX > 0 && varianceY > 0 ? covariance / Math.sqrt(varianceX * varianceY) : null, count: n }
}

/** En dessous, l'évolution d'un facteur est tenue pour stable (même seuil que l'écran Facteurs de marché). */
export const FACTOR_NEUTRAL_BAND = 5

export interface FactorTrend {
  factorId: number
  /** Dernière valeur connue à la fin de la période, et sa date. */
  last: FactorValue | null
  /** Valeur en vigueur au début de la période. */
  atStart: FactorValue | null
  /** Évolutions en %, dans l'unité du facteur. */
  overPeriod: number | null
  over3Months: number | null
  over12Months: number | null
}

const shiftMonths = (iso: string, months: number): string => {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + months)
  return date.toISOString().slice(0, 10)
}

/** Évolution de chaque facteur : sur la période, sur 3 mois et sur 12 mois avant la dernière valeur connue. */
export function factorTrends(daily: RankingsDaily, startDate: string): Map<number, FactorTrend> {
  const byFactor = new Map<number, FactorValue[]>()
  for (const v of [...daily.rate_before, ...daily.factor_values]) byFactor.set(v.factor_id, [...(byFactor.get(v.factor_id) ?? []), v])
  return new Map(
    daily.factors.map((f) => {
      const values = (byFactor.get(f.factor_id) ?? []).sort((a, b) => a.date.localeCompare(b.date))
      const at = (date: string): FactorValue | null => values.filter((v) => v.date <= date).pop() ?? null
      const last = values[values.length - 1] ?? null
      // Une série mensuelle est datée du 1er du mois : le mois du début de période est celui qui contient sa date.
      const atStart = at(f.frequency === 'mensuel' ? `${startDate.slice(0, 7)}-01` : startDate)
      const change = (from: FactorValue | null): number | null => (last && from && from.value !== 0 && from.date < last.date ? (last.value / from.value - 1) * 100 : null)
      return [f.factor_id, { factorId: f.factor_id, last, atStart, overPeriod: change(atStart), over3Months: last ? change(at(shiftMonths(last.date, -3))) : null, over12Months: last ? change(at(shiftMonths(last.date, -12))) : null }]
    }),
  )
}

/** Lecture d'une exposition : l'évolution récente du facteur aide-t-elle ou gêne-t-elle ? */
export function exposureReading(change: number | null, direction: number): string {
  if (change === null) return 'Inconnu'
  if (Math.abs(change) < FACTOR_NEUTRAL_BAND) return 'Stable'
  if (direction === 0) return 'À surveiller'
  return change * direction > 0 ? 'Vent porteur' : 'Vent contraire'
}
