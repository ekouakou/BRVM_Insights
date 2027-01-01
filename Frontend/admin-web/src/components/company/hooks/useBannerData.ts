import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { CompanySignal, DividendRankingResult, LiquidityRankingResult, RiskAdjustedResult } from '../../../lib/types'
import { rankOnRows } from '../dashboardFormat'
import type { DashboardContext } from './useCompanyDashboard'

/** Chiffres du bandeau résumé : toujours chargés, quel que soit l'onglet actif. */
export function useBannerData({ companyId, companies, startDate, endDate }: DashboardContext) {
  const signalQuery = useQuery({
    queryKey: ['dashboard-signal', companyId, startDate, endDate],
    queryFn: () =>
      callApi<CompanySignal>('api_signals.php', 'get', {
        company_id: companyId,
        start_date: startDate,
        date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate,
    meta: { silentError: true },
  })

  // Rendement du dividende et rang sur le marché, affichés dans le bandeau
  // résumé. Même clé de cache que CompanyDividends (Opérations sur titres) :
  // le classement complet du marché n'est donc chargé qu'une seule fois.
  const dividendRankingQuery = useQuery({
    queryKey: ['dividend-ranking', 24],
    queryFn: () => callApi<DividendRankingResult>('api_dividends.php', 'ranking', { months: 24 }),
  })

  const dividendStanding = useMemo(() => {
    const rows = (dividendRankingQuery.data?.rows ?? []).filter((r) => r.yield_percent !== null)
    const index = rows.findIndex((r) => r.company_id === companyId)
    if (index < 0) return null
    return { row: rows[index], rank: index + 1, total: rows.length }
  }, [dividendRankingQuery.data, companyId])

  // Carnet & liquidité du marché entier, pour situer l'entreprise dans le
  // bandeau. Période volontairement indépendante du sélecteur de dates de la
  // page : le bandeau doit rester stable quand on change la fenêtre des
  // graphes (le score de liquidité est de toute façon calculé sur 45-90 j,
  // et les titres en vente viennent du dernier carnet publié).
  const liquidityRankingQuery = useQuery({
    queryKey: ['ob-ranking-banner'],
    queryFn: () => callApi<LiquidityRankingResult>('api_order_book.php', 'ranking', {}),
  })

  /** Rang de l'entreprise sur un critère, en ignorant les non-classables. */
  const liquidityStanding = useMemo(
    () => rankOnRows(liquidityRankingQuery.data?.rows ?? [], companyId, (r) => r.liquidity_score),
    [liquidityRankingQuery.data, companyId],
  )
  const forSaleStanding = useMemo(
    () => rankOnRows(liquidityRankingQuery.data?.rows ?? [], companyId, (r) => r.last_ask_qty),
    [liquidityRankingQuery.data, companyId],
  )
  const tradedStanding = useMemo(
    () => rankOnRows(liquidityRankingQuery.data?.rows ?? [], companyId, (r) => r.last_session_volume),
    [liquidityRankingQuery.data, companyId],
  )
  const myLiquidityRow = useMemo(
    () => (liquidityRankingQuery.data?.rows ?? []).find((r) => r.company_id === companyId) ?? null,
    [liquidityRankingQuery.data, companyId],
  )

  // Performance et volatilité de TOUTES les entreprises sur la période
  // choisie, pour afficher la valeur de l'entreprise ET son rang dans le
  // bandeau. Contrairement au rendement et à la liquidité (fenêtres fixes),
  // ces deux chiffres SUIVENT le sélecteur de dates de la page — c'est le
  // sens même de « sur la période ».
  // Note : `net_return_percent` est exactement le même calcul que la
  // « performance » de l'écran Classements — (dernier cours − premier
  // cours) / premier cours — d'où une seule tuile et non deux.
  const marketPerfQuery = useQuery({
    queryKey: ['dashboard-perf-market', startDate, endDate, companies.length],
    queryFn: () =>
      callApi<RiskAdjustedResult[]>('api_quotes.php', 'risk_adjusted', {
        company_ids: companies.map((c) => c.company_id),
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: companies.length > 0 && startDate <= endDate,
    meta: { silentError: true },
  })

  const perfStanding = useMemo(
    () => rankOnRows(marketPerfQuery.data ?? [], companyId, (r) => r.net_return_percent),
    [marketPerfQuery.data, companyId],
  )

  const volatilityStanding = useMemo(
    () => rankOnRows(marketPerfQuery.data ?? [], companyId, (r) => r.total_volatility_percent),
    [marketPerfQuery.data, companyId],
  )

  return {
    signalQuery,
    dividendRankingQuery,
    dividendStanding,
    liquidityRankingQuery,
    liquidityStanding,
    forSaleStanding,
    tradedStanding,
    myLiquidityRow,
    marketPerfQuery,
    perfStanding,
    volatilityStanding,
  }
}
