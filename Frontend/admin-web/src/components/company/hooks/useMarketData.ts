import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { LiquidityHistorySeries, MarketBreadthPoint, MissingDaysIssue, PriceJumpIssue, ReconciliationIssue, ScreenerRow, SectorPerformanceSeries } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'

/** Onglets « Classement » et « Marché & secteur » : données du marché entier, filtrées sur l'entreprise. */
export function useMarketData({ companyId, selectedCompany, startDate, endDate, activeTab }: DashboardContext) {
  // Onglet « Classement » — screener et historique de liquidité, pas de
  // filtre company_id côté backend (voir Screener.tsx) : on récupère le
  // classement complet du marché et on retrouve la ligne de l'entreprise
  // sélectionnée, plutôt que de dupliquer la logique de scoring côté front.
  // L'onglet « Bulletin » réutilise aussi screenerRow (rang secteur), même
  // calcul serveur que partout ailleurs plutôt qu'un recalcul côté client.
  const showsClassement = activeTab === 'classement' || activeTab === 'globale' || activeTab === 'bulletin'

  const screenerQuery = useQuery({
    queryKey: ['dashboard-screener', startDate, endDate],
    queryFn: () => callApi<ScreenerRow[]>('api_screener.php', 'screen', { start_date: startDate, end_date: endDate }),
    enabled: !!companyId && startDate <= endDate && showsClassement,
  })

  const liquidityHistoryQuery = useQuery({
    queryKey: ['dashboard-liquidity-history', companyId, startDate, endDate],
    queryFn: () =>
      callApi<LiquidityHistorySeries[]>('api_quotes.php', 'liquidity_history', {
        company_ids: [companyId],
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsClassement,
  })

  // Onglet « Marché & secteur » — performance sectorielle, largeur de
  // marché et contrôles qualité (marché entier, pas de filtre company_id
  // côté backend, voir MarketHealth.tsx ; on filtre côté front sur cette
  // seule entreprise).
  const showsSecteur = activeTab === 'secteur' || activeTab === 'globale'
  // L'onglet « Bulletin » ne réutilise que companySectorSeries (comparaison
  // entreprise/secteur), pas la largeur de marché ni les contrôles qualité
  // — flag séparé pour ne pas déclencher ces requêtes en plus sans besoin.
  const showsSectorSeries = showsSecteur || activeTab === 'bulletin'

  const sectorPerformanceQuery = useQuery({
    queryKey: ['dashboard-sector-performance', startDate, endDate],
    queryFn: () =>
      callApi<SectorPerformanceSeries[]>('api_quotes.php', 'sector_performance', { start_date: startDate, end_date: endDate }),
    enabled: !!companyId && startDate <= endDate && showsSectorSeries,
  })

  const marketBreadthQuery = useQuery({
    queryKey: ['dashboard-market-breadth', endDate],
    queryFn: () => callApi<MarketBreadthPoint[]>('api_quotes.php', 'market_breadth', { end_date: endDate, days: 30 }),
    enabled: !!companyId && showsSecteur,
  })

  const reconciliationQuery = useQuery({
    queryKey: ['dashboard-data-quality-reconciliation'],
    queryFn: () => callApi<ReconciliationIssue[]>('api_data_quality.php', 'reconciliation', { days: 30 }),
    enabled: !!companyId && showsSecteur,
  })

  const priceJumpsQuery = useQuery({
    queryKey: ['dashboard-data-quality-price-jumps'],
    queryFn: () => callApi<PriceJumpIssue[]>('api_data_quality.php', 'price_jumps', { days: 7 }),
    enabled: !!companyId && showsSecteur,
  })

  const missingDaysQuery = useQuery({
    queryKey: ['dashboard-data-quality-missing-days'],
    queryFn: () => callApi<MissingDaysIssue[]>('api_data_quality.php', 'missing_days', { days: 30 }),
    enabled: !!companyId && showsSecteur,
  })

  return {
    screenerQuery,
    liquidityHistoryQuery,
    sectorPerformanceQuery,
    marketBreadthQuery,
    reconciliationQuery,
    priceJumpsQuery,
    missingDaysQuery,
    screenerRow: screenerQuery.data?.find((r) => r.company_id === companyId) ?? null,
    liquidityHistory: liquidityHistoryQuery.data?.[0]?.data ?? [],
    companySectorSeries: sectorPerformanceQuery.data?.find((s) => s.sector_id === selectedCompany?.sector_id) ?? null,
    companyReconciliation: (reconciliationQuery.data ?? []).filter((r) => r.symbol === selectedCompany?.symbol),
    companyPriceJumps: (priceJumpsQuery.data ?? []).filter((p) => p.symbol === selectedCompany?.symbol),
    companyMissingDays: (missingDaysQuery.data ?? []).find((m) => m.company_id === companyId) ?? null,
  }
}
