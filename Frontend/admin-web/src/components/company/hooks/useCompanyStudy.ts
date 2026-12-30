import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ACCOUNT_LINES_ENDPOINT, type AccountHistory } from '../../../lib/accountLines'
import { callApi } from '../../../lib/apiClient'
import { studyCompany } from '../../../lib/companyStudy'
import { daysAgoIso, todayIso } from '../../../lib/format'
import { PARTICIPATION_PERCENT } from '../../../lib/leaderInsights'
import type {
  Company,
  CompanyKeyFigures,
  CompanyMarketFactorsData,
  CompanySectorFactorsData,
  CompanySignal,
  DividendRankingResult,
  FundamentalsRow,
  LiquidityExit,
  LiquidityRankingResult,
  RiskMetricsRow,
  ShareTurnover,
  ValuationOverview,
} from '../../../lib/types'
import { assignedTags, useCompanyTags } from '../../../lib/useCompanyTags'

const EXIT = { amount: 1_000_000, participation_percent: PARTICIPATION_PERCENT }

/**
 * Tout ce que l'étude guidée lit. Mêmes clés de cache que les écrans d'où
 * viennent les chiffres : ils ne sont chargés qu'une fois. Une source en panne
 * laisse ses indicateurs sans chiffre, le reste de l'étude s'affiche.
 */
export function useCompanyStudy(company: Company) {
  const id = company.company_id
  // Deux ans, quelle que soit la période de la page : bêta et baisse maximale n'ont pas de sens sur un mois.
  const period = { company_ids: [id], start_date: daysAgoIso(730), end_date: todayIso() }
  const meta = { silentError: true }

  const { overview, isLoading: tagsLoading, error: tagsError } = useCompanyTags()
  const accounts = useQuery({ queryKey: ['account-lines', id], queryFn: () => callApi<AccountHistory>(ACCOUNT_LINES_ENDPOINT, 'history', { company_id: id }) })
  const fundamentals = useQuery({ queryKey: ['fundamentals-history', id], queryFn: () => callApi<FundamentalsRow[]>('api_fundamentals.php', 'history', { company_id: id }), meta })
  const keyFigures = useQuery({ queryKey: ['company-key-figures'], queryFn: () => callApi<CompanyKeyFigures[]>('api_market_insights.php', 'key_figures', {}), staleTime: 30_000, meta })
  const valuation = useQuery({ queryKey: ['valuation-overview'], queryFn: () => callApi<ValuationOverview>('api_market_insights.php', 'valuation_overview', {}), meta })
  const exit = useQuery({ queryKey: ['liquidity-exit', EXIT.amount, EXIT.participation_percent], queryFn: () => callApi<LiquidityExit>('api_market_insights.php', 'liquidity_exit', EXIT), meta })
  const risk = useQuery({ queryKey: ['dashboard-risk-metrics', id, period.start_date, period.end_date], queryFn: () => callApi<RiskMetricsRow[]>('api_risk_metrics.php', 'compute', period), meta })
  const factors = useQuery({ queryKey: ['company-market-factors', id], queryFn: () => callApi<CompanyMarketFactorsData>('api_market_factors.php', 'company', { company_id: id }), meta })
  const sectorFactors = useQuery({ queryKey: ['company-sector-factors', id], queryFn: () => callApi<CompanySectorFactorsData>('api_market_factors.php', 'sector', { company_id: id }), meta })
  const signal = useQuery({ queryKey: ['dashboard-signal', id], queryFn: () => callApi<CompanySignal>('api_signals.php', 'get', { company_id: id }), meta })
  const orderBook = useQuery({ queryKey: ['ob-ranking-banner'], queryFn: () => callApi<LiquidityRankingResult>('api_order_book.php', 'ranking', {}), meta })
  const dividends = useQuery({ queryKey: ['dividend-ranking', 24], queryFn: () => callApi<DividendRankingResult>('api_dividends.php', 'ranking', { months: 24 }), meta })
  const turnover = useQuery({ queryKey: ['study-share-turnover', id, period.start_date, period.end_date], queryFn: () => callApi<ShareTurnover[]>('api_quotes.php', 'share_turnover', period), meta })

  const tags = useMemo(() => assignedTags(overview, id), [overview, id])
  const study = useMemo(
    () =>
      studyCompany(
        {
          company,
          accounts: accounts.data,
          fundamentals: fundamentals.data,
          keyFigures: keyFigures.data,
          valuation: valuation.data,
          exit: exit.data,
          risk: risk.data,
          factors: factors.data,
          sectorFactors: sectorFactors.data,
          signal: signal.data,
          orderBook: orderBook.data?.rows,
          dividends: dividends.data?.rows,
          turnover: turnover.data,
        },
        tags,
        todayIso(),
      ),
    [company, tags, accounts.data, fundamentals.data, keyFigures.data, valuation.data, exit.data, risk.data, factors.data, sectorFactors.data, signal.data, orderBook.data, dividends.data, turnover.data],
  )
  const others = [fundamentals, keyFigures, valuation, exit, risk, factors, sectorFactors, signal, orderBook, dividends, turnover]
  return {
    tags,
    tagsLoading,
    tagsError,
    study,
    accountsQuery: accounts,
    /** Un indicateur sans chiffre l'est peut-être seulement parce qu'il n'est pas encore arrivé. */
    loading: accounts.isLoading || others.some((q) => q.isLoading),
    failed: others.filter((q) => q.error).length,
    retry: () => others.filter((q) => q.error).forEach((q) => void q.refetch()),
  }
}
