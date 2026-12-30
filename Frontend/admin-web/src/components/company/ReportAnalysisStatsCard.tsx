import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { ChartAiAnalysis } from '../ChartAiAnalysis'
import { Card } from '../ui'
import { verdictColor } from './dashboardFormat'
import type { ReportAnalysisStats } from '../../lib/types'

/** Synthèse graphique des analyses IA déjà faites sur les rapports de l'entreprise. */
export function ReportAnalysisStatsCard({
  companyId,
  stats,
  includeDocuments,
  onIncludeDocumentsChange,
}: {
  companyId: number
  stats: ReportAnalysisStats
  includeDocuments: boolean
  onIncludeDocumentsChange: (include: boolean) => void
}) {
  return (
    <Card title="Synthèse des analyses IA">
      <label className="mb-3 flex w-fit cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
        <input
          type="checkbox"
          checked={includeDocuments}
          onChange={(e) => onIncludeDocumentsChange(e.target.checked)}
        />
        Inclure les documents complémentaires (analysés séparément, mêmes graphiques ci-dessous)
      </label>

      <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
        Calculée à partir des <strong>{stats.analyzed_reports}</strong> rapport(s)
        déjà analysé(s) par l'IA sur les <strong>{stats.total_reports}</strong> rapports
        connus de cette entreprise
        {stats.documents_included && (
          <>
            {' '}et des <strong>{stats.analyzed_documents}</strong> document(s)
            complémentaire(s) analysé(s) sur <strong>{stats.total_documents}</strong>
          </>
        )}
        {' '}— se met à jour automatiquement à mesure que d'autres rapports/documents sont analysés, une
        seule analyse (la plus récente) comptant par élément.
      </p>

      {stats.analyzed_reports + stats.analyzed_documents === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Aucun rapport ni document encore analysé par l'IA pour cette entreprise — les graphiques
          apparaîtront ici dès qu'au moins un élément sera analysé (bouton "Analyser" dans les listes
          ci-dessous).
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                Couverture des analyses
              </h4>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={[
                      {
                        name: 'Analysés',
                        value: stats.analyzed_reports + stats.analyzed_documents,
                      },
                      {
                        name: 'En attente',
                        value: stats.pending_reports + stats.pending_documents,
                      },
                    ]}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={2}
                  >
                    <Cell fill="var(--chart-1)" />
                    <Cell fill="var(--chart-muted)" />
                  </Pie>
                  <Legend />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {stats.verdict_distribution.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  Répartition des verdicts de valorisation
                </h4>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={stats.verdict_distribution}
                      dataKey="count"
                      nameKey="verdict"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={2}
                    >
                      {stats.verdict_distribution.map((v) => (
                        <Cell key={v.verdict} fill={verdictColor(v.verdict)} />
                      ))}
                    </Pie>
                    <Legend />
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {stats.risk_category_distribution.length > 0 && (
            <div className="mt-6">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                Catégories de risques les plus citées
              </h4>
              <ResponsiveContainer width="100%" height={Math.max(120, stats.risk_category_distribution.length * 36)}>
                <BarChart data={stats.risk_category_distribution} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="category" tick={{ fontSize: 11 }} width={100} />
                  <Tooltip />
                  <Bar dataKey="count" name="Occurrences" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {stats.financial_trend.filter((f) => f.revenue !== null).length > 1 && (
            <div className="mt-6">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                Chiffre d'affaires par élément analysé (FCFA)
              </h4>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={stats.financial_trend}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                  <XAxis dataKey="publish_date" tick={{ fontSize: 11 }} minTickGap={30} />
                  <YAxis tick={{ fontSize: 11 }} width={70} tickFormatter={(v: number) => `${(v / 1_000_000_000).toLocaleString('fr-FR')} Md`} />
                  <Tooltip formatter={(value) => `${Number(value).toLocaleString('fr-FR')} FCFA`} labelFormatter={(_, items) => items[0]?.payload?.source_title ?? ''} />
                  <Bar dataKey="revenue" name="Chiffre d'affaires" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {stats.financial_trend.filter((f) => f.net_income !== null).length > 1 && (
            <div className="mt-6">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                Résultat net par élément analysé (FCFA)
              </h4>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={stats.financial_trend}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                  <XAxis dataKey="publish_date" tick={{ fontSize: 11 }} minTickGap={30} />
                  <YAxis tick={{ fontSize: 11 }} width={70} tickFormatter={(v: number) => `${(v / 1_000_000_000).toLocaleString('fr-FR')} Md`} />
                  <ReferenceLine y={0} stroke="var(--chart-muted)" />
                  <Tooltip formatter={(value) => `${Number(value).toLocaleString('fr-FR')} FCFA`} labelFormatter={(_, items) => items[0]?.payload?.source_title ?? ''} />
                  <Bar dataKey="net_income" name="Résultat net" radius={[4, 4, 0, 0]}>
                    {stats.financial_trend.map((f) => (
                      <Cell key={`${f.source_type}-${f.source_id}`} fill={f.net_income !== null && f.net_income < 0 ? 'var(--chart-negative)' : 'var(--chart-positive)'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <ChartAiAnalysis
            chartType="report_analysis_stats"
            parameters={{ company_id: companyId, include_documents: includeDocuments }}
            data={stats}
          />
        </>
      )}
    </Card>
  )
}
