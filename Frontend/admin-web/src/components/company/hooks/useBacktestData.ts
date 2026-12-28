import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { BacktestResult } from '../../../lib/types'
import { useBacktestSettings } from '../../backtest/useBacktestSettings'
import type { DashboardContext } from './useCompanyDashboard'

/**
 * Onglet « Backtesting ». Suit l'unique filtre de dates du tableau de bord
 * (voir useBacktestSettings) — si la période choisie en haut de page est
 * trop courte pour une simulation exploitable, BacktestTab l'indique plutôt
 * que d'avoir une seconde période cachée. Les autres réglages (seuils,
 * capital…) sont conservés quand on change d'entreprise.
 */
export function useBacktestData({ companyId, activeTab, startDate, setStartDate, endDate, setEndDate }: DashboardContext) {
  const settings = useBacktestSettings({ startDate, setStartDate, endDate, setEndDate })
  const backtestQuery = useQuery({
    queryKey: ['backtest', companyId, settings.params],
    queryFn: () => callApi<BacktestResult>('api_backtest.php', 'run', { company_id: companyId, ...settings.params }),
    enabled: !!companyId && settings.valid && (activeTab === 'backtest' || activeTab === 'globale'),
  })
  return { settings, backtestQuery }
}
