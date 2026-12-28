import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { LiquidityHistorySeries, MarketBreadthPoint, MissingDaysIssue, PriceJumpIssue, ReconciliationIssue, ScreenerRow, SectorPerformanceSeries } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'

/** Onglet « Classement & secteur » : données du marché entier, filtrées sur l'entreprise. */
export function useMarketData({ companyId, selectedCompany, startDate, endDate, activeTab }: DashboardContext) {
  // Screener, historique de liquidité, performance sectorielle, largeur de
  // marché et contrôles qualité — pas de filtre company_id côté backend pour
  // le screener/la largeur/la qualité (voir Screener.tsx, MarketHealth.tsx) :
  // on récupère les données du marché entier et on filtre côté front sur
  // cette seule entreprise, plutôt que de dupliquer la logique côté client.
  // L'onglet « Bulletin » réutilise aussi screenerRow (rang secteur) et
  // companySectorSeries, même calcul serveur que partout ailleurs.
  const showsClassement = activeTab === 'classement' || activeTab === 'globale' || activeTab === 'bulletin'
  // Largeur de marché et contrôles qualité : pas réutilisés par le
  // Bulletin, mais l'analyse IA globale les inclut dans son contexte (voir
  // useGlobalAnalysisData.ts) — flag séparé pour ne pas les déclencher en
  // plus sur les autres onglets.
  const showsMarketContext = activeTab === 'classement' || activeTab === 'globale'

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

  const sectorPerformanceQuery = useQuery({
    queryKey: ['dashboard-sector-performance', startDate, endDate],
    queryFn: () =>
      callApi<SectorPerformanceSeries[]>('api_quotes.php', 'sector_performance', { start_date: startDate, end_date: endDate }),
    enabled: !!companyId && startDate <= endDate && showsClassement,
  })

  const marketBreadthQuery = useQuery({
    queryKey: ['dashboard-market-breadth', endDate],
    queryFn: () => callApi<MarketBreadthPoint[]>('api_quotes.php', 'market_breadth', { end_date: endDate, days: 30 }),
    enabled: !!companyId && showsMarketContext,
  })

  const reconciliationQuery = useQuery({
    queryKey: ['dashboard-data-quality-reconciliation'],
    queryFn: () => callApi<ReconciliationIssue[]>('api_data_quality.php', 'reconciliation', { days: 30 }),
    enabled: !!companyId && showsMarketContext,
  })

  const priceJumpsQuery = useQuery({
    queryKey: ['dashboard-data-quality-price-jumps'],
    queryFn: () => callApi<PriceJumpIssue[]>('api_data_quality.php', 'price_jumps', { days: 7 }),
    enabled: !!companyId && showsMarketContext,
  })

  const missingDaysQuery = useQuery({
    queryKey: ['dashboard-data-quality-missing-days'],
    queryFn: () => callApi<MissingDaysIssue[]>('api_data_quality.php', 'missing_days', { days: 30 }),
    enabled: !!companyId && showsMarketContext,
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
