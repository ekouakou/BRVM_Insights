import { Link } from 'react-router-dom'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { Card, ErrorState, InfoPanel, LoadingState, Select, StatTile } from '../../ui'
import { pct, toneFor } from '../dashboardFormat'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Backtest rapide ». */
export function BacktestTab({ companyId, startDate, endDate, backtest }: TabProps & Pick<CompanyDashboardData, 'backtest'>) {
  const {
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
  } = backtest

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          Simule l'application mécanique d'une règle de trading simple sur l'historique déjà synchronisé,
          comparée à un simple « acheter et garder ». L'ordre passe à la séance suivant le signal, avec 1,2 % de
          frais par ordre, dans la limite de 20 % du volume du jour, dividendes nets compris.{' '}
          <strong>Ce n'est pas un conseil en investissement</strong> : une performance passée ne garantit jamais une
          performance future. Le détail des opérations et les réglages sont sur la page Backtesting complète.
        </p>
      </InfoPanel>

      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <label className="w-44">
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Règle</span>
            <Select value={backtestRule} onChange={(e) => setBacktestRule(e.target.value as 'signal_score' | 'golden_cross')}>
              <option value="signal_score">Signal composite</option>
              <option value="golden_cross">Golden/death cross</option>
            </Select>
          </label>

          {backtestRule === 'signal_score' ? (
            <>
              <label className="w-36">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Seuil d'achat (≥)</span>
                <Select value={backtestBuyThreshold} onChange={(e) => setBacktestBuyThreshold(Number(e.target.value))}>
                  {[2, 1, 0, -1].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
                </Select>
              </label>
              <label className="w-36">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Seuil de vente (≤)</span>
                <Select value={backtestSellThreshold} onChange={(e) => setBacktestSellThreshold(Number(e.target.value))}>
                  {[1, 0, -1, -2].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
                </Select>
              </label>
            </>
          ) : (
            <>
              <label className="w-36">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">SMA rapide</span>
                <Select value={backtestFastSma} onChange={(e) => setBacktestFastSma(e.target.value)}>
                  {['10', '20', '50', '200'].map((p) => <option key={p} value={p}>SMA {p}</option>)}
                </Select>
              </label>
              <label className="w-36">
                <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">SMA lente</span>
                <Select value={backtestSlowSma} onChange={(e) => setBacktestSlowSma(e.target.value)}>
                  {['10', '20', '50', '200'].map((p) => <option key={p} value={p}>SMA {p}</option>)}
                </Select>
              </label>
              {backtestFastSma === backtestSlowSma && (
                <p className="pb-2 text-xs text-red-600 dark:text-red-400">Les deux moyennes doivent être différentes.</p>
              )}
            </>
          )}
        </div>
      </Card>

      {backtestQuery.isLoading && <LoadingState label="Simulation en cours…" />}
      {backtestQuery.error && <ErrorState message={(backtestQuery.error as Error).message} />}

      {backtestQuery.data && (
        <>
          {backtestQuery.data.insufficient_history && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              ⚠️ Historique encore trop court ({backtestQuery.data.trading_days} jour(s) de bourse simulés) pour un résultat
              statistiquement exploitable.
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <StatTile label="Opérations" value={backtestQuery.data.total_trades} />
            <StatTile
              label="Taux de réussite"
              value={backtestQuery.data.win_rate_percent !== null ? `${backtestQuery.data.win_rate_percent}%` : '—'}
            />
            <StatTile
              label="Stratégie"
              value={pct(backtestQuery.data.strategy_return_percent)}
              tone={toneFor(backtestQuery.data.strategy_return_percent)}
            />
            <StatTile
              label="Acheter & garder"
              value={pct(backtestQuery.data.buy_hold_return_percent)}
              tone={toneFor(backtestQuery.data.buy_hold_return_percent)}
            />
            <StatTile label="Frais payés" value={`${backtestQuery.data.fees_percent}%`} />
          </div>

          <Card title="Courbe d'équity (base 100)">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={backtestQuery.data.equity_curve}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} />
                <ReferenceLine y={100} stroke="var(--chart-muted)" strokeDasharray="3 3" />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="strategy_equity_base100" name="Stratégie" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
                <Line
                  type="monotone"
                  dataKey="buy_hold_equity_base100"
                  name="Acheter & garder"
                  stroke="var(--chart-muted)"
                  dot={false}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
              </LineChart>
            </ResponsiveContainer>
          </Card>

          <ChartAiAnalysis
            chartType="backtest"
            parameters={{
              company_id: companyId,
              rule: backtestRule,
              ...backtestParams,
              start_date: startDate,
              end_date: endDate,
            }}
            data={backtestQuery.data}
          />
        </>
      )}

      <Link to="/backtest" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Régler la règle/les seuils sur la page Backtesting complète →
      </Link>
    </div>
  )
}
