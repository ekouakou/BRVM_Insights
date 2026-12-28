import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../../../lib/apiClient'
import type { BacktestResult } from '../../../lib/types'
import type { DashboardContext } from './useCompanyDashboard'

/** Onglet « Backtest rapide » : réglages de la règle et résultat de la simulation. */
export function useBacktestData({ companyId, startDate, endDate, activeTab }: DashboardContext) {
  const [backtestRule, setBacktestRule] = useState<'signal_score' | 'golden_cross'>('signal_score')
  const [backtestBuyThreshold, setBacktestBuyThreshold] = useState(1)
  const [backtestSellThreshold, setBacktestSellThreshold] = useState(-1)
  const [backtestFastSma, setBacktestFastSma] = useState('10')
  const [backtestSlowSma, setBacktestSlowSma] = useState('20')

  // Réglages par défaut (Signal composite, seuils standards) modifiables
  // directement dans l'onglet — voir la page Backtesting complète pour la
  // règle golden_cross avec d'autres périodes de SMA si besoin.
  const backtestParams =
    backtestRule === 'signal_score'
      ? { buy_threshold: backtestBuyThreshold, sell_threshold: backtestSellThreshold }
      : { fast_sma: backtestFastSma, slow_sma: backtestSlowSma }

  const backtestQuery = useQuery({
    queryKey: ['dashboard-backtest', companyId, startDate, endDate, backtestRule, backtestParams],
    queryFn: () =>
      callApi<BacktestResult>('api_backtest.php', 'run', {
        company_id: companyId,
        rule: backtestRule,
        start_date: startDate,
        end_date: endDate,
        ...backtestParams,
      }),
    enabled: !!companyId && startDate <= endDate && (backtestRule !== 'golden_cross' || backtestFastSma !== backtestSlowSma) && (activeTab === 'backtest' || activeTab === 'globale'),
  })

  return {
    backtestRule,
    setBacktestRule,
    backtestBuyThreshold,
    setBacktestBuyThreshold,
    backtestSellThreshold,
    setBacktestSellThreshold,
    backtestFastSma,
    setBacktestFastSma,
    backtestSlowSma,
    setBacktestSlowSma,
    backtestParams,
    backtestQuery,
  }
}
