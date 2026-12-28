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
import { fmt } from '../../../lib/format'
import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { Card, ErrorState, InfoPanel, LoadingState, StatTile } from '../../ui'
import { signalBadgeClass, liquidityBadgeClass, pct, toneFor } from '../dashboardFormat'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Classement & secteur » : position dans le screener, secteur, largeur de marché et qualité des données. */
export function RankingTab({
  companyId,
  startDate,
  endDate,
  banner,
  market,
}: TabProps & Pick<CompanyDashboardData, 'banner' | 'market'>) {
  const { perfStanding } = banner
  const {
    screenerQuery,
    liquidityHistoryQuery,
    screenerRow,
    liquidityHistory,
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
          Position de cette entreprise dans le classement complet du marché (screener) et dans son secteur, sur
          la période choisie en haut de page — mêmes critères que la page Screener (signal composite,
          liquidité, RSI, rang au sein du secteur), sans filtre appliqué ici.
        </p>
        <p>
          <strong>Largeur de marché</strong> : contexte général (hausses/baisses/inchangés sur toute la cote,
          30 derniers jours), pas spécifique à cette entreprise. <strong>Qualité des données</strong> :
          anomalies détectées spécifiquement sur cette entreprise (écarts de variation, sauts de prix
          intrajournaliers, jours de clôture manquants).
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
              value={perfStanding ? pct(perfStanding.value) : '—'}
              tone={toneFor(perfStanding?.value)}
              tooltip="Même chiffre que la tuile « Perf. période » du bandeau en haut de page."
            />
            <StatTile label="RSI (14j)" value={screenerRow.rsi_14 !== null ? fmt(screenerRow.rsi_14, 1) : '—'} />
            <StatTile label="Volume" value={fmt(screenerRow.volume, 0)} />
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`rounded-full px-3 py-1 text-sm font-semibold ${liquidityBadgeClass(screenerRow.liquidity)}`}
              title="Catégorie de liquidité du screener (volume moyen + part de jours sans transaction) — peut différer légèrement du score 0-100 affiché dans le bandeau, calculé sur une fenêtre et un endpoint différents."
            >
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

      {sectorPerformanceQuery.isLoading && <LoadingState label="Chargement de la performance sectorielle…" />}
      {sectorPerformanceQuery.error && <ErrorState message={(sectorPerformanceQuery.error as Error).message} />}

      {sectorPerformanceQuery.data && !companySectorSeries && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Cette entreprise n'est rattachée à aucun secteur, ou aucune donnée pour la période choisie.
        </p>
      )}

      {companySectorSeries && (
        <Card title={`Secteur ${companySectorSeries.sector_name} — indice base 100`}>
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Pour comparer avec d'autres secteurs, voir la page Santé & secteurs.
          </p>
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

      <div className="flex flex-col gap-1">
        <Link to="/screener" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
          Filtrer tout le marché sur plusieurs critères à la fois (screener complet) →
        </Link>
        <Link to="/market-health" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
          Voir la performance de tous les secteurs et le détail qualité des données →
        </Link>
      </div>
    </div>
  )
}
