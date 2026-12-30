/** Historique des leaders par secteur (action `history` de api_sector_leaders.php). */

export interface HistoryCompany {
  company_id: number
  symbol: string
  name: string
  sector: string
  /** Une note par séance de `dates` ; null = pas de note ce jour-là. */
  scores: (number | null)[]
}

export interface LeaderHistoryData {
  dates: string[]
  /** Première séance notée, toutes périodes confondues. */
  first_available: string | null
  sectors: { name: string; leaders: (number | null)[] }[]
  companies: HistoryCompany[]
}

export interface CompanyReign extends HistoryCompany {
  /** Séances passées en tête du secteur. */
  led: number
  /** Part des séances de la période, en %. */
  share: number
  /** Plus longue suite de séances en tête. */
  longest: number
  average: number
}

/** Séances consécutives avec le même leader ; `from` et `to` sont des indices de `dates`. */
export interface Spell {
  company_id: number | null
  from: number
  to: number
}

export interface SectorHistory {
  name: string
  /** De la plus souvent en tête à la moins souvent. */
  companies: CompanyReign[]
  spells: Spell[]
  /** Leader de la dernière séance de la période. */
  current: HistoryCompany | undefined
}

export function toSpells(leaders: (number | null)[]): Spell[] {
  const spells: Spell[] = []
  leaders.forEach((company_id, i) => {
    const last = spells.at(-1)
    if (last && last.company_id === company_id) last.to = i
    else spells.push({ company_id, from: i, to: i })
  })
  return spells
}

/** Séances d'une même semaine ou d'un même mois, avec le nombre de séances en tête par société. */
export interface Bucket {
  /** Première séance du groupe. */
  start: string
  end: string
  sessions: number
  led: Map<number, number>
}

export type BucketUnit = 'week' | 'month'

/** Au-delà de deux mois de bourse, une barre par semaine ferait trop de barres. */
export function bucketUnit(dates: string[]): BucketUnit {
  return dates.length > 45 ? 'month' : 'week'
}

function bucketKey(iso: string, unit: BucketUnit): string {
  if (unit === 'month') return iso.slice(0, 7)
  const day = new Date(`${iso}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7)) // lundi de la semaine
  return day.toISOString().slice(0, 10)
}

export function toBuckets(dates: string[], spells: Spell[], unit: BucketUnit): Bucket[] {
  const buckets = new Map<string, Bucket>()
  for (const { company_id, from, to } of spells) {
    for (let i = from; i <= to; i++) {
      const key = bucketKey(dates[i], unit)
      const bucket = buckets.get(key) ?? { start: dates[i], end: dates[i], sessions: 0, led: new Map<number, number>() }
      bucket.end = dates[i]
      bucket.sessions++
      if (company_id !== null) bucket.led.set(company_id, (bucket.led.get(company_id) ?? 0) + 1)
      buckets.set(key, bucket)
    }
  }
  return [...buckets.values()]
}

/** Résumé par secteur ; les plus grands secteurs d'abord. */
export function summarize(data: LeaderHistoryData): SectorHistory[] {
  return data.sectors
    .map(({ name, leaders }) => {
      const spells = toSpells(leaders)
      const companies = data.companies
        .filter((c) => c.sector === name)
        .map((c) => {
          const known = c.scores.filter((v): v is number => v !== null)
          const own = spells.filter((s) => s.company_id === c.company_id).map((s) => s.to - s.from + 1)
          const led = own.reduce((a, b) => a + b, 0)
          return {
            ...c,
            led,
            share: (led / data.dates.length) * 100,
            longest: Math.max(0, ...own),
            average: known.reduce((a, b) => a + b, 0) / known.length,
          }
        })
        .sort((a, b) => b.led - a.led || b.average - a.average)
      return { name, companies, spells, current: companies.find((c) => c.company_id === leaders.at(-1)) }
    })
    .sort((a, b) => b.companies.length - a.companies.length || a.name.localeCompare(b.name))
}
