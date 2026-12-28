import { Link } from 'react-router-dom'
import { BacktestHelp } from '../../backtest/BacktestHelp'
import { BacktestResultView } from '../../backtest/BacktestResultView'
import { BacktestSettingsCard } from '../../backtest/BacktestSettingsCard'
import { QueryState } from '../../QueryState'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Backtesting » : simulation complète sur l'entreprise affichée. */
export function BacktestTab({ companyId, backtest }: TabProps & Pick<CompanyDashboardData, 'backtest'>) {
  const { settings, backtestQuery } = backtest
  return (
    <div className="flex flex-col gap-4">
      <BacktestHelp />
      <BacktestSettingsCard settings={settings} showDatePickers={false} />
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Simulation sur la période choisie en haut de page (boutons 6 mois/1 an/2 ans ci-dessus pour l'élargir) —
        en dessous d'environ 60 jours de bourse, le résultat n'est pas statistiquement exploitable.
      </p>
      <QueryState query={backtestQuery} loadingLabel="Simulation en cours…" />
      {backtestQuery.data && <BacktestResultView companyId={companyId} settings={settings} result={backtestQuery.data} />}
      <Link to="/backtest" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Tester une règle sur toute la cote →
      </Link>
    </div>
  )
}
