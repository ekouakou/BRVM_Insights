import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from './apiClient'
import type { Company, CompanyKeyFigures, PerformanceRankingRow } from './types'
import { latestQuote } from './useCompanyKeyFigures'
import { usePeriod } from './usePeriod'

export type CompanySortId = 'variation' | 'dividende' | 'per' | 'per_secteur' | 'performance' | 'capitalisation'

/** Au-delà, le rendement vient d'un dividende exceptionnel (Filtisac 2025 : 128 %) et ne dit rien des prochains. */
export const EXCEPTIONAL_YIELD = 20

export const COMPANY_SORTS: { id: CompanySortId; label: string; note: string; lowestFirst?: boolean }[] = [
  { id: 'variation', label: 'Variation du jour', note: 'par variation du jour, de la plus forte hausse à la plus forte baisse' },
  { id: 'dividende', label: 'Meilleur dividende', note: `par rendement net du dividende, du plus élevé au plus faible (au-delà de ${EXCEPTIONAL_YIELD} % : dividende exceptionnel, en fin de liste)` },
  { id: 'performance', label: 'Meilleure performance', note: 'par évolution du cours' },
  { id: 'per', label: 'PER le plus bas', note: 'par PER, du moins cher au plus cher (sociétés en perte en fin de liste)', lowestFirst: true },
  { id: 'per_secteur', label: 'Moins chères que leur secteur', note: 'par écart entre le PER et le PER médian du secteur, de la décote à la surcote', lowestFirst: true },
  { id: 'capitalisation', label: 'Plus grande capitalisation', note: 'par capitalisation boursière, de la plus grande à la plus petite' },
]

export const isExceptionalYield = (f: CompanyKeyFigures | undefined) => (f?.yield_percent ?? 0) > EXCEPTIONAL_YIELD

/** Écart du PER à la médiane du secteur, en % (négatif = moins chère). */
export function perVsSector(f: CompanyKeyFigures | undefined): number | null {
  return f && f.per !== null && f.per > 0 && f.sector_per ? (f.per / f.sector_per - 1) * 100 : null
}

export interface CompanySortContext {
  sort: CompanySortId
  figures: Map<number, CompanyKeyFigures>
  /** Évolution du cours sur la période de l'application, en % (chargée seulement pour ce classement). */
  performance: Map<number, number | null>
}

function sortValue(id: number, { sort, figures, performance }: CompanySortContext, session: string | undefined): number | null {
  const f = figures.get(id)
  switch (sort) {
    case 'variation':
      // Un cours d'une autre séance n'est pas comparable aux variations du jour.
      return f && f.quote_date === session ? f.variation_percent : null
    case 'dividende':
      return isExceptionalYield(f) || !f?.yield_percent ? null : f.yield_percent
    case 'per':
      return f?.per && f.per > 0 ? f.per : null
    case 'per_secteur':
      return perVsSector(f)
    case 'performance':
      return performance.get(id) ?? null
    case 'capitalisation':
      return f?.market_cap ?? null
  }
}

/** Meilleure valeur en premier, puis ordre alphabétique ; sans donnée comparable, en fin de liste. */
export function sortCompanies(companies: Company[], context: CompanySortContext): Company[] {
  if (context.sort === 'performance' ? context.performance.size === 0 : context.figures.size === 0) return companies
  const session = latestQuote(context.figures)?.date
  const direction = COMPANY_SORTS.find((s) => s.id === context.sort)?.lowestFirst ? 1 : -1
  const values = new Map(companies.map((c) => [c.company_id, sortValue(c.company_id, context, session) ?? null]))
  return [...companies].sort((a, b) => {
    const x = values.get(a.company_id) ?? null
    const y = values.get(b.company_id) ?? null
    if (x !== y) {
      if (x === null) return 1
      if (y === null) return -1
      return (x - y) * direction
    }
    return a.symbol.localeCompare(b.symbol)
  })
}

export const COMPANY_SORT_STORAGE_KEY = 'brvm_company_sort'

/** Classement choisi dans les carrousels d'entreprises, mémorisé d'un écran et d'une visite à l'autre. */
export function useCompanySort(figures: Map<number, CompanyKeyFigures>) {
  const [sort, setSortState] = useState<CompanySortId>(() => {
    const stored = localStorage.getItem(COMPANY_SORT_STORAGE_KEY)
    return COMPANY_SORTS.find((s) => s.id === stored)?.id ?? 'variation'
  })
  const setSort = useCallback((id: CompanySortId) => {
    localStorage.setItem(COMPANY_SORT_STORAGE_KEY, id)
    setSortState(id)
  }, [])

  const { startDate, endDate } = usePeriod()
  const performanceQuery = useQuery({
    queryKey: ['performance-ranking', startDate, endDate],
    queryFn: () => callApi<PerformanceRankingRow[]>('api_quotes.php', 'performance_ranking', { start_date: startDate, end_date: endDate }),
    enabled: sort === 'performance' && !!startDate && !!endDate && startDate <= endDate,
  })
  const performance = useMemo(
    () => new Map((performanceQuery.data ?? []).map((r) => [r.company_id, r.variation_percent])),
    [performanceQuery.data],
  )
  const context = useMemo<CompanySortContext>(() => ({ sort, figures, performance }), [sort, figures, performance])
  // Les performances arrivent après le clic : leur arrivée change aussi l'ordre.
  const orderKey = sort === 'performance' ? `${sort}:${startDate}:${endDate}:${performance.size}` : sort
  return { context, orderKey, setSort, startDate, endDate, performanceFailed: sort === 'performance' && performanceQuery.isError }
}
