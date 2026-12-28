import { Link } from 'react-router-dom'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { fmt } from '../../../lib/format'
import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { Card, ErrorState, InfoPanel, LoadingState, StatTile } from '../../ui'
import { signalBadgeClass, liquidityBadgeClass, pct, toneFor } from '../dashboardFormat'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Classement » : position dans le screener et historique de liquidité. */
export function RankingTab({ companyId, startDate, endDate, market }: TabProps & Pick<CompanyDashboardData, 'market'>) {
  const { screenerQuery, liquidityHistoryQuery, screenerRow, liquidityHistory } = market

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          Position de cette entreprise dans le classement complet du marché (screener), sur la période
          choisie en haut de page — mêmes critères que la page Screener (signal composite, liquidité, RSI,
          performance et rang au sein du secteur), sans filtre appliqué ici.
        </p>
      </InfoPanel>

      {screenerQuery.isLoading && <LoadingState />}
      {screenerQuery.error && <ErrorState message={(screenerQuery.error as Error).message} />}

      {screenerQuery.data && !screenerRow && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Aucune donnée de classement pour cette entreprise sur la période choisie.
        </p>
      )}

      {screenerRow && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatTile
              label="Rang secteur"
              value={screenerRow.sector_rank !== null ? `${screenerRow.sector_rank}/${screenerRow.sector_size}` : '—'}
            />
            <StatTile
              label="Performance période"
              value={screenerRow.period_performance_percent !== null ? pct(screenerRow.period_performance_percent) : '—'}
              tone={toneFor(screenerRow.period_performance_percent)}
            />
            <StatTile label="RSI (14j)" value={screenerRow.rsi_14 !== null ? fmt(screenerRow.rsi_14, 1) : '—'} />
            <StatTile label="Volume" value={fmt(screenerRow.volume, 0)} />
          </div>

          <div className="flex items-center gap-3">
            <span className={`rounded-full px-3 py-1 text-sm font-semibold ${liquidityBadgeClass(screenerRow.liquidity)}`}>
              Liquidité : {screenerRow.liquidity ?? '—'}
            </span>
            <span className={`rounded-full px-3 py-1 text-sm font-semibold ${signalBadgeClass(screenerRow.score)}`}>
              {screenerRow.label}
            </span>
          </div>

          <ChartAiAnalysis
            chartType="screener"
            parameters={{ start_date: startDate, end_date: endDate, selected_company_ids: [companyId] }}
            data={[screenerRow]}
            companyIdsForReports={[companyId]}
          />
        </>
      )}

      {liquidityHistoryQuery.isLoading && <LoadingState label="Chargement de l'historique de liquidité…" />}
      {liquidityHistoryQuery.error && <ErrorState message={(liquidityHistoryQuery.error as Error).message} />}

      {liquidityHistory.length > 1 && (
        <Card title="Historique de la liquidité">
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Même calcul que le badge ci-dessus (volume moyen sur une fenêtre glissante de 30 jours
            calendaires, illiquide si plus de 30% de jours sans transaction dans la fenêtre), mais un point
            par jour de bourse au lieu d'un seul chiffre pour toute la période — utile pour repérer une
            liquidité qui se dégrade ou s'améliore dans le temps. Repères : sous 200 = <strong>Faible</strong>,
            200 à 2 000 = <strong>Moyenne</strong>, au-dessus = <strong>Élevée</strong> (sauf si plus de 30%
            de jours sans transaction, alors <strong>Illiquide</strong> quel que soit le volume).
          </p>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={liquidityHistory}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 11 }} width={60} />
              <ReferenceLine y={200} stroke="var(--chart-warning)" strokeDasharray="3 3" />
              <ReferenceLine y={2000} stroke="var(--chart-positive)" strokeDasharray="3 3" />
              <Tooltip
                formatter={(value, _name, item) => {
                  const point = item.payload as (typeof liquidityHistory)[number]
                  return [`${Number(value).toLocaleString('fr-FR')} (${point.liquidity})`, 'Volume moyen (fenêtre 30j)']
                }}
              />
              <Line type="monotone" dataKey="avg_volume" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>

          <ChartAiAnalysis
            chartType="liquidity_history"
            parameters={{ company_ids: [companyId], start_date: startDate, end_date: endDate }}
            data={liquidityHistoryQuery.data}
          />
        </Card>
      )}

      <Link to="/screener" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Filtrer tout le marché sur plusieurs critères à la fois (screener complet) →
      </Link>
    </div>
  )
}
