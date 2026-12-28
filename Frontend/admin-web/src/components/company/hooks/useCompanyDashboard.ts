import type { Company } from '../../../lib/types'
import type { TabId } from '../dashboardTabs'
import { useBacktestData } from './useBacktestData'
import { useBannerData } from './useBannerData'
import { useBulletinData } from './useBulletinData'
import { useCombinedAnalysisData } from './useCombinedAnalysisData'
import { useDashboardPeriod } from './useDashboardPeriod'
import { useDashboardSelection } from './useDashboardSelection'
import { useGlobalAnalysisData } from './useGlobalAnalysisData'
import { useMarketData } from './useMarketData'
import { useQuotesData } from './useQuotesData'
import { useReportsData } from './useReportsData'
import { useRiskData } from './useRiskData'

export interface DashboardContext {
  companyId: number | null
  selectedCompany: Company | null
  companies: Company[]
  startDate: string
  setStartDate: (v: string) => void
  endDate: string
  setEndDate: (v: string) => void
  activeTab: TabId
}

/**
 * Données et réglages de la fiche entreprise. Appelé par la page et non par
 * chaque onglet, pour deux raisons : les réglages (seuils, cases cochées…)
 * survivent au changement d'onglet, et l'analyse globale réutilise les
 * données des autres onglets. Chaque requête reste conditionnée à activeTab.
 */
export function useCompanyDashboard() {
  const selection = useDashboardSelection()
  const period = useDashboardPeriod()
  const context: DashboardContext = {
    companyId: selection.companyId,
    selectedCompany: selection.selectedCompany,
    companies: selection.companies,
    startDate: period.startDate,
    setStartDate: period.setStartDate,
    endDate: period.endDate,
    setEndDate: period.setEndDate,
    activeTab: selection.activeTab,
  }

  const banner = useBannerData(context)
  const quotes = useQuotesData(context)
  const reports = useReportsData(context)
  const backtest = useBacktestData(context)
  const risk = useRiskData(context)
  const market = useMarketData(context)
  const global = useGlobalAnalysisData(context, { banner, quotes, reports, backtest, risk, market })
  const bulletin = useBulletinData(context)
  const combinedAnalysis = useCombinedAnalysisData(context, reports.allReports)

  return { selection, period, banner, quotes, reports, backtest, risk, market, global, bulletin, combinedAnalysis }
}

export type CompanyDashboardData = ReturnType<typeof useCompanyDashboard>

/** Props communes des onglets : affichés seulement une fois l'entreprise connue. */
export interface TabProps {
  companyId: number
  selectedCompany: Company
  startDate: string
  endDate: string
}
