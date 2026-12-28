import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { RelativeStrengthSeries, RiskAdjustedResult, RiskMetricsRow, TotalVariationSeries } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'

/** Onglet « Performance & risque ». */
export function useRiskData({ companyId, startDate, endDate, activeTab }: DashboardContext) {
  // Onglet « Performance & risque » — les 4 requêtes suivantes alimentent
  // aussi globalAnalysisData, donc restent actives sur l'onglet « Analyse IA
  // globale » en plus de leur propre onglet.
  const showsRisque = activeTab === 'risque' || activeTab === 'globale'

  const riskAdjustedQuery = useQuery({
    queryKey: ['dashboard-risk-adjusted', companyId, startDate, endDate],
    queryFn: () =>
      callApi<RiskAdjustedResult[]>('api_quotes.php', 'risk_adjusted', {
        company_ids: [companyId],
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsRisque,
  })

  const relativeStrengthQuery = useQuery({
    queryKey: ['dashboard-relative-strength', companyId, startDate, endDate],
    queryFn: () =>
      callApi<RelativeStrengthSeries[]>('api_quotes.php', 'relative_strength', {
        company_ids: [companyId],
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsRisque,
  })

  const totalVariationQuery = useQuery({
    queryKey: ['dashboard-total-variation', companyId, startDate, endDate],
    queryFn: () =>
      callApi<TotalVariationSeries[]>('api_quotes.php', 'total_variation', {
        company_ids: [companyId],
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsRisque,
  })

  const riskMetricsQuery = useQuery({
    queryKey: ['dashboard-risk-metrics', companyId, startDate, endDate],
    queryFn: () =>
      callApi<RiskMetricsRow[]>('api_risk_metrics.php', 'compute', {
        company_ids: [companyId],
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: !!companyId && startDate <= endDate && showsRisque,
    meta: { silentError: true },
  })

  return {
    riskAdjustedQuery,
    relativeStrengthQuery,
    totalVariationQuery,
    riskMetricsQuery,
    riskAdjusted: riskAdjustedQuery.data?.[0] ?? null,
    relativeStrength: relativeStrengthQuery.data?.[0]?.data ?? [],
    totalVariation: totalVariationQuery.data?.[0]?.data ?? [],
    riskMetrics: riskMetricsQuery.data?.[0] ?? null,
  }
}
