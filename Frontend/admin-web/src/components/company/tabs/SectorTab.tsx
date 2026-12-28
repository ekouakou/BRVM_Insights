import { Link } from 'react-router-dom'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { Card, ErrorState, InfoPanel, LoadingState } from '../../ui'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Marché & secteur » : secteur, largeur de marché et qualité des données. */
export function SectorTab({ startDate, endDate, market }: TabProps & Pick<CompanyDashboardData, 'market'>) {
  const {
    sectorPerformanceQuery,
    marketBreadthQuery,
    reconciliationQuery,
    priceJumpsQuery,
    missingDaysQuery,
    companySectorSeries,
    companyReconciliation,
    companyPriceJumps,
    companyMissingDays,
  } = market

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>Performance du secteur</strong> de cette entreprise (base 100 au début de la période) —
          pour comparer avec d'autres secteurs, voir la page Santé & secteurs.{' '}
          <strong>Largeur de marché</strong> : contexte général (hausses/baisses/inchangés sur toute la cote,
          30 derniers jours), pas spécifique à cette entreprise. <strong>Qualité des données</strong> :
          anomalies détectées spécifiquement sur cette entreprise (écarts de variation, sauts de prix
          intrajournaliers, jours de clôture manquants).
        </p>
      </InfoPanel>

      {sectorPerformanceQuery.isLoading && <LoadingState label="Chargement de la performance sectorielle…" />}
      {sectorPerformanceQuery.error && <ErrorState message={(sectorPerformanceQuery.error as Error).message} />}

      {sectorPerformanceQuery.data && !companySectorSeries && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Cette entreprise n'est rattachée à aucun secteur, ou aucune donnée pour la période choisie.
        </p>
      )}

      {companySectorSeries && (
        <Card title={`Secteur ${companySectorSeries.sector_name} — indice base 100`}>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={companySectorSeries.data}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
              <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} />
              <ReferenceLine y={100} stroke="var(--chart-muted)" strokeDasharray="3 3" />
              <Tooltip />
              <Line type="monotone" dataKey="index_value" stroke="var(--chart-2)" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>

          <ChartAiAnalysis
            chartType="sector_performance"
            parameters={{ start_date: startDate, end_date: endDate }}
            data={[companySectorSeries]}
          />
        </Card>
      )}

      {marketBreadthQuery.data && marketBreadthQuery.data.length > 0 && (
        <Card title="Largeur de marché (contexte général, 30 derniers jours)">
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={marketBreadthQuery.data}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 11 }} width={40} />
              <Tooltip />
              <Legend />
              <Bar dataKey="gainers" name="Hausses" stackId="breadth" fill="var(--chart-4)" />
              <Bar dataKey="unchanged" name="Inchangées" stackId="breadth" fill="var(--chart-muted)" />
              <Bar dataKey="losers" name="Baisses" stackId="breadth" fill="var(--chart-negative)" />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}

      {(reconciliationQuery.data || priceJumpsQuery.data || missingDaysQuery.data) && (
        <Card title="Qualité des données pour cette entreprise">
          {companyReconciliation.length === 0 && companyPriceJumps.length === 0 && !companyMissingDays?.missing_days && (
            <p className="text-sm text-gray-500 dark:text-gray-400">Aucune anomalie détectée pour cette entreprise.</p>
          )}
          {companyReconciliation.length > 0 && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              {companyReconciliation.length} écart(s) de variation stockée vs recalculée détecté(s) (30 derniers jours).
            </p>
          )}
          {companyPriceJumps.length > 0 && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              {companyPriceJumps.length} saut(s) de prix intrajournalier anormal(aux) détecté(s) (7 derniers jours).
            </p>
          )}
          {!!companyMissingDays?.missing_days && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              {companyMissingDays.missing_days} jour(s) de clôture manquant(s) sur {companyMissingDays.expected_days} attendus (30 derniers jours).
            </p>
          )}
        </Card>
      )}

      <Link to="/market-health" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Voir la performance de tous les secteurs et le détail qualité des données →
      </Link>
    </div>
  )
}
