/** Ce que l'écran « Analyses BRVM » apporte à « Leaders par secteur » : prix face au passé, limite de ±7,5 %, temps de revente. */
import type { LeaderCompany } from './sectorLeaders'
import type { LimitStreak, LimitStreaks, LiquidityExit, ValuationOverview } from './types'

export interface LeaderInsights {
  per: number | null
  /** Part des séances où le PER de ce titre était plus bas (0 à 100). */
  per_position: number | null
  /** Écart avec le PER médian du secteur, en % ; négatif = moins cher. */
  per_vs_sector: number | null
  yield_percent: number | null
  yield_position: number | null
  /** Suite de séances à la limite, toujours en cours à la dernière séance. */
  limit: LimitStreak | null
  /** Séances à la limite de ±7,5 % sur la fenêtre étudiée. */
  limit_sessions: number
  /** Séances pour revendre le montant choisi ; null = échanges trop rares, undefined = pas encore calculé. */
  days_to_exit: number | null | undefined
}

/** Fenêtre d'étude des séances à la limite : environ un mois de bourse. */
export const LIMIT_WINDOW = 21
/** Part des échanges du jour qu'on peut absorber sans faire bouger le cours (même réglage que « Analyses BRVM »). */
export const PARTICIPATION_PERCENT = 20
/** Au-delà, le rendement vient d'un dividende exceptionnel (même seuil que la note fondamentale). */
export const EXCEPTIONAL_YIELD = 20

export function withInsights(
  companies: LeaderCompany[],
  valuation: ValuationOverview | undefined,
  limits: LimitStreaks | undefined,
  exit: LiquidityExit | undefined,
): LeaderCompany[] {
  const prices = new Map(valuation?.rows.map((r) => [r.company_id, r]))
  const exits = new Map(exit?.rows.map((r) => [r.company_id, r.days_to_exit]))
  return companies.map((company) => {
    const price = prices.get(company.company_id)
    const streaks = limits?.streaks.filter((s) => s.company_id === company.company_id) ?? []
    return {
      ...company,
      insights: {
        per: price?.per ?? null,
        per_position: price?.per_history?.percentile ?? null,
        per_vs_sector: price?.per_vs_sector_percent ?? null,
        yield_percent: price?.yield_percent ?? null,
        yield_position: price?.yield_history?.percentile ?? null,
        limit: streaks.find((s) => s.active) ?? null,
        limit_sessions: streaks.reduce((sum, s) => sum + s.sessions, 0),
        days_to_exit: exits.get(company.company_id),
      },
    }
  })
}

/**
 * Prix attractif, de 0 (cher) à 100 (bon marché) : moyenne du PER face à son
 * passé, du rendement face à son passé et du prix face au secteur. Le passé
 * seul tromperait : un titre à 40 fois ses bénéfices peut être « au plus bas ».
 * Il faut un PER et au moins deux des trois éléments ; une société en perte n'est pas notée.
 */
export function priceScore(company: LeaderCompany): number | null {
  const i = company.insights
  if (!i || i.per_position === null) return null
  const parts = [100 - i.per_position]
  if (i.yield_position !== null && i.yield_percent !== null && i.yield_percent <= EXCEPTIONAL_YIELD) parts.push(i.yield_position)
  const sector = company.screening?.sub_scores.sector
  if (sector !== null && sector !== undefined) parts.push(sector)
  return parts.length < 2 ? null : parts.reduce((a, b) => a + b, 0) / parts.length
}
