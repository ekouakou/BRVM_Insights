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
import { QueryState } from '../../QueryState'
import { Card, ErrorState, InfoPanel, LoadingState, StatTile } from '../../ui'
import { pct, toneFor } from '../dashboardFormat'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Performance & risque ». */
export function RiskTab({ companyId, startDate, endDate, risk }: TabProps & Pick<CompanyDashboardData, 'risk'>) {
  const {
    riskAdjustedQuery,
    relativeStrengthQuery,
    totalVariationQuery,
    riskMetricsQuery,
    riskAdjusted,
    relativeStrength,
    totalVariation,
    riskMetrics,
  } = risk

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          Regroupe les mesures de performance et de risque de la page Comparaison & statistiques, appliquées à cette seule
          entreprise : <strong>variation totale</strong> (agitation intrajournalière cumulée),{' '}
          <strong>ratio rendement-risque</strong> (un ratio élevé signifie un bon rendement pour le niveau de
          risque pris, pas nécessairement un rendement élevé en absolu — le rendement net et la volatilité de
          la période sont déjà dans le bandeau ci-dessus), <strong>force relative</strong> vs BRVM Composite
          (au-dessus de 0 = l'entreprise surperforme l'indice), et des{' '}
          <strong>métriques de risque avancées</strong> (Sharpe, Sortino, Max Drawdown, VaR/CVaR, bêta).
        </p>
      </InfoPanel>

      {(riskAdjustedQuery.isLoading || relativeStrengthQuery.isLoading || totalVariationQuery.isLoading) && <LoadingState />}
      {riskAdjustedQuery.error && <ErrorState message={(riskAdjustedQuery.error as Error).message} />}
      {relativeStrengthQuery.error && <ErrorState message={(relativeStrengthQuery.error as Error).message} />}
      {totalVariationQuery.error && <ErrorState message={(totalVariationQuery.error as Error).message} />}

      {totalVariation.length > 0 && (
        <Card title="Variation totale cumulée par jour (agitation)">
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Somme des variations absolues intrajournalières — mesure combien le titre "bouge" réellement dans
            la journée, indépendamment de là où il termine (voir la page Comparaison & statistiques pour le détail).
          </p>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={totalVariation}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => `${v}%`} />
              <Tooltip formatter={(value) => [`${Number(value).toFixed(2)}%`, 'Variation totale']} />
              <Line
                type="monotone"
                dataKey="total_variation_percent"
                stroke="var(--chart-5)"
                dot={false}
                strokeWidth={2}
              />
            </LineChart>
          </ResponsiveContainer>

          <ChartAiAnalysis
            chartType="total_variation"
            parameters={{ company_ids: [companyId], start_date: startDate, end_date: endDate, display_mode: 'total' }}
            data={totalVariationQuery.data}
          />
        </Card>
      )}

      {riskAdjusted && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <StatTile label="Ratio rendement/risque" value={fmt(riskAdjusted.risk_adjusted_ratio, 3)} />
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Rendement net et volatilité de cette même période : tuiles « Perf. période » et « Volatilité » du
            bandeau en haut de page.
          </p>

          <ChartAiAnalysis
            chartType="risk_adjusted"
            parameters={{ company_ids: [companyId], start_date: startDate, end_date: endDate }}
            data={riskAdjustedQuery.data}
          />
        </>
      )}

      {relativeStrength.length > 1 && (
        <Card title="Force relative vs BRVM Composite">
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Écart entre la variation cumulée de l'entreprise et celle de l'indice sur la période — au-dessus
            de 0 : l'entreprise surperforme l'indice.
          </p>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={relativeStrength}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
              <YAxis tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => `${v}%`} />
              <ReferenceLine y={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />
              <Tooltip formatter={(value) => [`${Number(value).toFixed(2)}%`, 'Force relative']} />
              <Line type="monotone" dataKey="relative_strength" stroke="var(--chart-1)" dot={false} strokeWidth={2} connectNulls />
            </LineChart>
          </ResponsiveContainer>

          <ChartAiAnalysis
            chartType="relative_strength"
            parameters={{ company_ids: [companyId], start_date: startDate, end_date: endDate }}
            data={relativeStrengthQuery.data}
          />
        </Card>
      )}

      <QueryState title="Métriques de risque avancées" loadingLabel="Chargement des métriques de risque…" query={riskMetricsQuery} />

      {riskMetrics && !riskMetrics.insufficient_history && (
        <Card title="Métriques de risque avancées">
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Sharpe/Sortino (rendement par unité de risque, plus haut = mieux), Max Drawdown (pire perte
            cumulée depuis un sommet), VaR/CVaR (perte potentielle sur un jour au seuil de confiance 95%),
            bêta (sensibilité au BRVM Composite — 1 = évolue comme l'indice).
          </p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatTile label="Rendement, dividendes compris" value={pct(riskMetrics.total_return_percent)} tone={toneFor(riskMetrics.total_return_percent)} />
            <StatTile label="CAGR" value={pct(riskMetrics.cagr_percent)} tone={toneFor(riskMetrics.cagr_percent)} />
            <StatTile label="Volatilité annualisée" value={pct(riskMetrics.annualized_volatility_percent)} />
            <StatTile label="Ratio de Sharpe" value={fmt(riskMetrics.sharpe_ratio, 2)} />
            <StatTile label="Ratio de Sortino" value={fmt(riskMetrics.sortino_ratio, 2)} />
            <StatTile label="Max Drawdown" value={pct(riskMetrics.max_drawdown_percent)} />
            <StatTile label="Ratio de Calmar" value={fmt(riskMetrics.calmar_ratio, 2)} />
            <StatTile label="VaR (95%)" value={pct(riskMetrics.var_percent)} />
            <StatTile label="CVaR (95%)" value={pct(riskMetrics.cvar_percent)} />
            <StatTile label="Bêta vs BRVM Composite" value={fmt(riskMetrics.beta, 2)} />
          </div>

          <ChartAiAnalysis
            chartType="risk_metrics_advanced"
            parameters={{ company_ids: [companyId], start_date: startDate, end_date: endDate, selected_company_ids: [companyId] }}
            data={riskMetricsQuery.data}
          />
        </Card>
      )}

      {riskMetrics?.insufficient_history && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Historique encore trop court pour les métriques de risque avancées (besoin d'au moins 20 rendements
          quotidiens).
        </p>
      )}

      <Link to="/comparison" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Comparer avec d'autres entreprises sur la page Comparaison & statistiques →
      </Link>
    </div>
  )
}
