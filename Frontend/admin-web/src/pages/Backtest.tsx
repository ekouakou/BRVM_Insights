import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import type { BacktestMarketResult } from '../lib/types'
import { usePeriod } from '../lib/usePeriod'
import { BacktestHelp } from '../components/backtest/BacktestHelp'
import { BacktestSettingsCard } from '../components/backtest/BacktestSettingsCard'
import { useBacktestSettings } from '../components/backtest/useBacktestSettings'
import { pct, toneFor } from '../components/company/dashboardFormat'
import { QueryState } from '../components/QueryState'
import { Card, StatTile } from '../components/ui'

export function Backtest() {
  const settings = useBacktestSettings(usePeriod())

  const marketQuery = useQuery({
    queryKey: ['backtest-market', settings.params],
    queryFn: () =>
      callApi<BacktestMarketResult>('api_backtest.php', 'market', settings.params),
    enabled: settings.valid,
  })

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Backtest marché</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Simule l'application d'une règle de trading simple sur l'historique déjà synchronisé de chaque titre, et
          compare à un simple "acheter et garder". Pour le backtest d'une seule entreprise, voir l'onglet
          "Backtesting" de son Tableau de bord.
        </p>
      </div>

      <BacktestHelp>
        <p>
          Rejoue la même règle sur chaque titre. Une règle qui ne bat « acheter et garder » que sur quelques titres a
          de bonnes chances de devoir son résultat au hasard.
        </p>
      </BacktestHelp>

      <BacktestSettingsCard settings={settings} />

      <QueryState query={marketQuery} loadingLabel="Simulation sur toute la cote…" />
      {marketQuery.data && <MarketResult result={marketQuery.data} />}
    </div>
  )
}

/** Résultat de la règle sur chaque titre, du plus gros gain au plus gros retard sur « acheter et garder ». */
function MarketResult({ result }: { result: BacktestMarketResult }) {
  if (result.companies === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">Aucun titre n'a au moins 60 séances sur cette période.</p>
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatTile label="Titres testés" value={result.companies} />
        <StatTile
          label="Règle meilleure qu'acheter & garder"
          value={`${result.beats_buy_hold} / ${result.companies}`}
        />
        <StatTile label="Stratégie (médiane)" value={pct(result.median_strategy_percent)} tone={toneFor(result.median_strategy_percent)} />
        <StatTile label="Acheter & garder (médiane)" value={pct(result.median_buy_hold_percent)} tone={toneFor(result.median_buy_hold_percent)} />
      </div>
      <Card title="Résultat par titre">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                <th className="pb-2 pr-3">Titre</th>
                <th className="pb-2 pr-3 text-right">Opérations</th>
                <th className="pb-2 pr-3 text-right">Stratégie</th>
                <th className="pb-2 pr-3 text-right">Acheter & garder</th>
                <th className="pb-2 pr-3 text-right">Écart</th>
                <th className="pb-2 text-right">Frais</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.company_id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="py-2 pr-3"><Link to={`/company?symbol=${r.symbol}&tab=backtest`} title="Ouvrir le backtesting de cette entreprise" className="font-medium underline-offset-2 hover:underline">{r.symbol}</Link> <span className="text-gray-500 dark:text-gray-400">{r.name}</span></td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.trades}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{pct(r.strategy_return_percent)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{pct(r.buy_hold_return_percent)}</td>
                  <td className={`py-2 pr-3 text-right font-medium tabular-nums ${r.excess_percent > 0 ? 'text-emerald-600 dark:text-emerald-400' : r.excess_percent < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>
                    {pct(r.excess_percent)}
                  </td>
                  <td className="py-2 text-right tabular-nums">{r.fees_percent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
