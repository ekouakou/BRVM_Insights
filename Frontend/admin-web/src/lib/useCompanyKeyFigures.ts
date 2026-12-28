import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from './apiClient'
import type { CompanyKeyFigures } from './types'

/** Chiffres clés par entreprise, relus chaque minute. Vide si l'API échoue : les cartes restent utilisables. */
export function useCompanyKeyFigures(): Map<number, CompanyKeyFigures> {
  const { data } = useQuery({
    queryKey: ['company-key-figures'],
    queryFn: () => callApi<CompanyKeyFigures[]>('api_market_insights.php', 'key_figures', {}),
    staleTime: 30_000,
    refetchInterval: 60_000,
  })
  return useMemo(() => new Map((data ?? []).map((f) => [f.company_id, f])), [data])
}

/** Date de la dernière séance et heure du relevé le plus récent. */
export function latestQuote(figures: Map<number, CompanyKeyFigures>): { date: string; updatedAt: string | null } | null {
  let date = ''
  let updatedAt = ''
  for (const f of figures.values()) {
    if (f.quote_date && f.quote_date > date) {
      date = f.quote_date
      updatedAt = ''
    }
    if (f.quote_date === date && f.quote_updated_at && f.quote_updated_at > updatedAt) updatedAt = f.quote_updated_at
  }
  return date ? { date, updatedAt: updatedAt || null } : null
}

/**
 * Rang d'une société sur un chiffre clé (1 = la valeur la plus haute si `highestFirst`, sinon la plus basse),
 * parmi les sociétés qui ont ce chiffre. Null si la société ne l'a pas.
 */
export function keyFigureRank(
  figures: Map<number, CompanyKeyFigures>,
  companyId: number,
  pick: (f: CompanyKeyFigures) => number | null,
  highestFirst = true,
): { rank: number; total: number } | null {
  const own = figures.get(companyId)
  const value = own ? pick(own) : null
  if (value === null) return null
  const values = [...figures.values()].map(pick).filter((v): v is number => v !== null)
  return { rank: 1 + values.filter((v) => (highestFirst ? v > value : v < value)).length, total: values.length }
}
