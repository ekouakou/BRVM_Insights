import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { ChartAnalysisResult, CorporateActionsListResult, FundamentalsRow } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'
import { useResetOnChange } from './useResetOnChange'
import type { useBacktestData } from './useBacktestData'
import type { useBannerData } from './useBannerData'
import type { useMarketData } from './useMarketData'
import type { useQuotesData } from './useQuotesData'
import type { useReportsData } from './useReportsData'
import type { useRiskData } from './useRiskData'

interface Sources {
  banner: ReturnType<typeof useBannerData>
  quotes: ReturnType<typeof useQuotesData>
  reports: ReturnType<typeof useReportsData>
  backtest: ReturnType<typeof useBacktestData>
  risk: ReturnType<typeof useRiskData>
  market: ReturnType<typeof useMarketData>
}

/** Analyse IA globale et assistant : agrège les données des autres onglets, sans les recalculer. */
export function useGlobalAnalysisData(
  { companyId, selectedCompany, startDate, endDate, activeTab }: DashboardContext,
  { banner, quotes, reports, backtest, risk, market }: Sources,
) {
  const [globalAnalysisReportIds, setGlobalAnalysisReportIds] = useState<number[]>([])
  const [globalAnalysisDocumentIds, setGlobalAnalysisDocumentIds] = useState<number[]>([])
  const [compareAnalysisIds, setCompareAnalysisIds] = useState<number[]>([])

  // Les cases cochées désignent des éléments de l'entreprise affichée.
  useResetOnChange(companyId, () => {
    setGlobalAnalysisReportIds([])
    setGlobalAnalysisDocumentIds([])
    setCompareAnalysisIds([])
  })

  // Pas de filtre company_id côté backend pour cet endpoint (voir
  // Fundamentals.tsx) — on récupère la liste complète une seule fois
  // (partagée entre toutes les entreprises visitées grâce au cache
  // react-query) et on cherche la ligne de l'entreprise sélectionnée.
  // Fondamentaux : lus directement ici par « Analyse IA globale » et par
  // « Bulletin » (globalAnalysisData.fundamentals / ratios du bulletin) —
  // l'onglet « Fondamentaux » affiche CompanyFundamentals, qui a son propre
  // chargement indépendant (détail complet, pas juste les ratios clés).
  const fundamentalsQuery = useQuery({
    queryKey: ['fundamentals-list'],
    queryFn: () => callApi<FundamentalsRow[]>('api_fundamentals.php', 'list', {}),
    enabled: activeTab === 'globale' || activeTab === 'bulletin',
  })
  const fundamentals = fundamentalsQuery.data?.find((r) => r.company_id === companyId) ?? null

  const corporateActionsQuery = useQuery({
    queryKey: ['dashboard-corporate-actions', companyId],
    queryFn: () => callApi<CorporateActionsListResult>('api_bulletin_corporate_actions.php', 'list', { company_id: companyId }),
    enabled: !!companyId && (activeTab === 'operations' || activeTab === 'globale' || activeTab === 'bulletin'),
  })

  // Historique complet des analyses IA globales de cette entreprise, TOUTES
  // sélections confondues (dates, rapports/documents cochés) — contrairement
  // à l'historique interne de ChartAiAnalysis (scopé à la sélection EXACTE
  // courante, donc quasi toujours vide dès que la période ou les rapports
  // cochés changent), nécessaire ici pour comparer des analyses faites à des
  // moments différents (voir api_chart_analysis.php, action
  // 'list_by_company').
  const globalHistoryQuery = useQuery({
    queryKey: ['dashboard-global-analysis-history', companyId],
    queryFn: () => callApi<ChartAnalysisResult[]>('api_chart_analysis.php', 'list_by_company', { chart_type: 'company_dashboard', company_id: companyId }),
    enabled: !!companyId && activeTab === 'globale',
  })

  const corporateActions = corporateActionsQuery.data?.actions ?? []

  const { signalQuery } = banner
  const { priceWithSma, crossoversQuery } = quotes
  const { allReports, companyDocumentsQuery } = reports
  const { backtestQuery } = backtest
  const { totalVariation, riskAdjusted, relativeStrength, riskMetrics } = risk
  const { screenerRow, liquidityHistory, companySectorSeries, marketBreadthQuery, companyReconciliation, companyPriceJumps, companyMissingDays } = market

  // Agrégat de toutes les données déjà chargées par les onglets du tableau
  // de bord pour cette entreprise — envoyé tel quel à l'analyse IA globale
  // (voir ChartAnalysisService, chart_type 'company_dashboard') plutôt que
  // de recalculer quoi que ce soit côté backend. Bornée à un sous-ensemble
  // récent de l'historique de cours (60 derniers points) pour ne pas
  // gonfler inutilement le prompt même sur une période très longue.
  const globalAnalysisData = {
    company: selectedCompany ? { symbol: selectedCompany.symbol, name: selectedCompany.name, sector: selectedCompany.sector_name ?? null } : null,
    period: { start_date: startDate, end_date: endDate },
    signal: signalQuery.data ?? null,
    recent_price_history: priceWithSma.slice(-60),
    ma_crossovers: crossoversQuery.data ?? [],
    fundamentals: fundamentals,
    corporate_actions: corporateActions,
    backtest_default_rule: backtestQuery.data
      ? {
          rule: backtestQuery.data.rule,
          start_date: backtest.settings.startDate,
          end_date: backtest.settings.endDate,
          total_trades: backtestQuery.data.total_trades,
          win_rate_percent: backtestQuery.data.win_rate_percent,
          strategy_return_percent: backtestQuery.data.strategy_return_percent,
          buy_hold_return_percent: backtestQuery.data.buy_hold_return_percent,
          fees_percent: backtestQuery.data.fees_percent,
          dividends_percent: backtestQuery.data.dividends_percent,
          insufficient_history: backtestQuery.data.insufficient_history,
        }
      : null,
    total_variation: totalVariation.slice(-60),
    risk_adjusted: riskAdjusted,
    relative_strength_recent: relativeStrength.slice(-60),
    risk_metrics_advanced: riskMetrics,
    screener_ranking: screenerRow,
    liquidity_history_recent: liquidityHistory.slice(-60),
    sector_performance: companySectorSeries ? { sector_name: companySectorSeries.sector_name, recent_data: companySectorSeries.data.slice(-60) } : null,
    market_breadth_recent: (marketBreadthQuery.data ?? []).slice(-30),
    data_quality_flags: {
      reconciliation_issues: companyReconciliation,
      price_jump_issues: companyPriceJumps,
      missing_days: companyMissingDays,
    },
    reports_available_count: allReports.length,
    documents_available_count: companyDocumentsQuery.data?.length ?? 0,
  }

  return {
    globalAnalysisReportIds,
    setGlobalAnalysisReportIds,
    globalAnalysisDocumentIds,
    setGlobalAnalysisDocumentIds,
    compareAnalysisIds,
    setCompareAnalysisIds,
    fundamentalsQuery,
    fundamentals,
    corporateActionsQuery,
    corporateActions,
    globalHistoryQuery,
    globalAnalysisData,
  }
}
