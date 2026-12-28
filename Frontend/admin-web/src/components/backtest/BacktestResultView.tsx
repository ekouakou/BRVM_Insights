import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid, ReferenceLine } from 'recharts'
import type { BacktestResult } from '../../lib/types'
import { ChartAiAnalysis } from '../ChartAiAnalysis'
import { Card, StatTile } from '../ui'
import type { BacktestSettings } from './useBacktestSettings'

/** Résultat d'une simulation sur un titre : chiffres clés, courbe et liste des opérations. */
export function BacktestResultView({ companyId, settings, result }: { companyId: number; settings: BacktestSettings; result: BacktestResult }) {
  return (
    <>
      {result.insufficient_history && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
          ⚠️ Seulement {result.trading_days} jour(s) de bourse simulé(s) sur les {result.min_trading_days_for_reliability} recommandés
          pour un résultat statistiquement exploitable — {result.total_trades} opération(s) détectée(s) sur toute la période. À
          interpréter avec beaucoup de prudence, ou à revoir sur une période plus longue.
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatTile label="Opérations" value={result.total_trades} />
        <StatTile label="Taux de réussite" value={result.win_rate_percent !== null ? `${result.win_rate_percent}%` : '—'} />
        <StatTile
          label="Stratégie"
          value={result.strategy_return_percent !== null ? `${result.strategy_return_percent > 0 ? '+' : ''}${result.strategy_return_percent}%` : '—'}
          tone={result.strategy_return_percent === null ? 'default' : result.strategy_return_percent > 0 ? 'positive' : result.strategy_return_percent < 0 ? 'negative' : 'default'}
        />
        <StatTile
          label="Acheter & garder"
          value={result.buy_hold_return_percent !== null ? `${result.buy_hold_return_percent > 0 ? '+' : ''}${result.buy_hold_return_percent}%` : '—'}
          tone={result.buy_hold_return_percent === null ? 'default' : result.buy_hold_return_percent > 0 ? 'positive' : result.buy_hold_return_percent < 0 ? 'negative' : 'default'}
        />
        <StatTile label="Frais payés" value={`${result.fees_percent}%`} tooltip="Frais d'achat et de vente de la stratégie, en % du capital de départ" />
        <StatTile label="Dividendes reçus" value={`${result.dividends_percent}%`} tooltip="Dividendes nets encaissés par la stratégie, en % du capital de départ" />
        <StatTile
          label="Séances d'attente"
          value={result.delayed_sessions}
          tooltip="Séances où un ordre n'a pas pu passer : aucun échange, ou titre bloqué à sa limite de ±7,5 %"
        />
      </div>

      {result.open_position && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Position encore ouverte à la fin de la période (entrée le {result.open_position.entry_date} à {result.open_position.entry_price}) — comptabilisée en valeur de marché dans la courbe et les statistiques ci-dessus, mais pas dans le tableau des opérations (pas encore clôturée).
        </p>
      )}

      <Card title={`${result.symbol} — courbe d'équity (base 100)`}>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={result.equity_curve}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
            <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} />
            <ReferenceLine y={100} stroke="var(--chart-muted)" strokeDasharray="3 3" />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="strategy_equity_base100" name="Stratégie" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
            <Line type="monotone" dataKey="buy_hold_equity_base100" name="Acheter & garder" stroke="var(--chart-muted)" dot={false} strokeWidth={2} strokeDasharray="4 2" />
          </LineChart>
        </ResponsiveContainer>

        <ChartAiAnalysis
          chartType="backtest"
          parameters={{ company_id: companyId, ...settings.params }}
          data={result}
        />
      </Card>

      {result.trades.length > 0 && (
        <Card title="Opérations">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <th className="pb-2 pr-3">Entrée</th>
                  <th className="pb-2 pr-3 text-right">Prix entrée</th>
                  <th className="pb-2 pr-3">Sortie</th>
                  <th className="pb-2 pr-3 text-right">Prix sortie</th>
                  <th className="pb-2 text-right">Rendement</th>
                </tr>
              </thead>
              <tbody>
                {result.trades.map((t, i) => (
                  <tr key={i} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="py-2 pr-3">{t.entry_date}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{t.entry_price}</td>
                    <td className="py-2 pr-3">{t.exit_date}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{t.exit_price}</td>
                    <td
                      className={`py-2 text-right tabular-nums font-medium ${
                        t.return_percent > 0 ? 'text-emerald-600 dark:text-emerald-400' : t.return_percent < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'
                      }`}
                    >
                      {t.return_percent > 0 ? '+' : ''}{t.return_percent}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  )
}
