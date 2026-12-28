import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { QueryState } from '../../QueryState'
import { RetryIcon } from '../../icons'
import { Button, Card, ErrorState, InfoPanel, LoadingState } from '../../ui'
import { useQueryClient } from '@tanstack/react-query'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Analyse IA globale » : analyse de toutes les données et comparaison des précédentes. */
export function GlobalAnalysisTab({ companyId, startDate, endDate, global, quotes, risk }: TabProps & Pick<CompanyDashboardData, 'global' | 'quotes' | 'risk'>) {
  const {
    globalAnalysisReportIds,
    globalAnalysisDocumentIds,
    compareAnalysisIds,
    setCompareAnalysisIds,
    fundamentalsQuery,
    globalHistoryQuery,
    globalAnalysisData,
  } = global
  const { indicatorsQuery } = quotes
  const { riskMetricsQuery } = risk
  const queryClient = useQueryClient()
  const sources = [
    { title: 'Fondamentaux', query: fundamentalsQuery },
    { title: 'Indicateurs techniques', query: indicatorsQuery },
    { title: 'Métriques de risque', query: riskMetricsQuery },
  ]

  return (
    <div className="flex flex-col gap-4">
      <Card title="Analyse IA globale">
        <InfoPanel title="Ce que couvre cette analyse">
          <p>
            Contrairement aux analyses de chaque onglet (qui portent chacune sur un seul graphe/tableau),
            celle-ci prend en compte <strong>toutes les données déjà chargées du tableau de bord</strong>
            pour cette entreprise en une seule fois : cours et signal, fondamentaux, opérations sur titres,
            aperçu du backtest, performance/risque, classement et contexte sectoriel. Coche des rapports
            et/ou des documents complémentaires dans l'onglet "Rapports" pour les inclure ici en texte
            intégral (en plus des chiffres déjà agrégés). Chaque analyse est sauvegardée — voir la
            comparaison ci-dessous pour suivre son évolution dans le temps.
          </p>
        </InfoPanel>

        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
          {globalAnalysisReportIds.length === 0 && globalAnalysisDocumentIds.length === 0
            ? "Aucun rapport ni document coché — l'analyse se basera uniquement sur les données déjà agrégées ci-dessus."
            : `${globalAnalysisReportIds.length} rapport(s) et ${globalAnalysisDocumentIds.length} document(s) coché(s) (onglet Rapports) seront inclus en texte intégral.`}
        </p>

        {/* Une source en échec part vide vers l'IA : le signaler avant de lancer l'analyse. */}
        {sources.some(({ query }) => query.error) && (
          <div className="mt-3 flex flex-col gap-2">
            {sources.map(({ title, query }) => query.error && <QueryState key={title} title={title} query={query} />)}
          </div>
        )}

        <ChartAiAnalysis
          chartType="company_dashboard"
          parameters={{
            company_id: companyId,
            start_date: startDate,
            end_date: endDate,
            selected_report_ids: [...globalAnalysisReportIds].sort((a, b) => a - b),
            selected_document_ids: [...globalAnalysisDocumentIds].sort((a, b) => a - b),
          }}
          data={globalAnalysisData}
        />
      </Card>

      <Card title="Comparer des analyses précédentes">
        <div className="mb-3 flex items-start justify-between gap-3">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Toutes les analyses globales déjà sauvegardées pour cette entreprise, quelle que soit la période
            ou la sélection de rapports/documents utilisée à l'époque — coche-en 2 (ou plus) pour les
            comparer côte à côte.
          </p>
          <Button
            variant="secondary"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['dashboard-global-analysis-history', companyId] })}
          >
            <span className="flex items-center gap-2">
              <RetryIcon spinning={globalHistoryQuery.isFetching} />
              Actualiser
            </span>
          </Button>
        </div>

        {globalHistoryQuery.isLoading && <LoadingState />}
        {globalHistoryQuery.error && <ErrorState message={(globalHistoryQuery.error as Error).message} />}

        {globalHistoryQuery.data && globalHistoryQuery.data.length === 0 && (
          <p className="text-sm text-gray-500 dark:text-gray-400">Aucune analyse globale sauvegardée pour l'instant.</p>
        )}

        {globalHistoryQuery.data && globalHistoryQuery.data.length > 0 && (
          <div className="flex flex-col gap-2">
            {globalHistoryQuery.data.map((a) => (
              <label key={a.id} className="flex cursor-pointer items-start gap-2 rounded-md border border-gray-200 p-2 text-sm dark:border-gray-800">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={compareAnalysisIds.includes(a.id)}
                  onChange={() =>
                    setCompareAnalysisIds((prev) => (prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]))
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-medium text-gray-700 dark:text-gray-300">{a.created_at}</span>
                    <span className="text-gray-400 dark:text-gray-500">
                      {a.provider}/{a.model}
                    </span>
                    {a.period && <span className="text-gray-400 dark:text-gray-500">· {a.period}</span>}
                    {a.status === 'failed' && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-700 dark:bg-red-950 dark:text-red-300">échec</span>
                    )}
                    {a.rating && <span className="text-amber-500">{'★'.repeat(a.rating)}</span>}
                  </span>
                  {a.summary && <p className="mt-1 truncate text-xs text-gray-600 dark:text-gray-400">{a.summary}</p>}
                </span>
              </label>
            ))}
          </div>
        )}

        {compareAnalysisIds.length >= 2 && (
          <div className="mt-4 grid grid-cols-1 gap-4 overflow-x-auto lg:grid-cols-2">
            {globalHistoryQuery.data
              ?.filter((a) => compareAnalysisIds.includes(a.id))
              .map((a) => (
                <div key={a.id} className="rounded-md border border-gray-200 p-3 dark:border-gray-800">
                  <div className="mb-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                    <span>{a.created_at}</span>
                    <span>{a.provider}/{a.model}{a.period ? ` · ${a.period}` : ''}</span>
                  </div>
                  {a.status === 'failed' ? (
                    <ErrorState message={a.error_message ?? "Échec de l'analyse"} />
                  ) : (
                    <div className="flex flex-col gap-3 text-sm">
                      <div>
                        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Résumé</h4>
                        <p className="text-gray-700 dark:text-gray-300">{a.summary}</p>
                      </div>
                      {a.key_observations.length > 0 && (
                        <div>
                          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Observations</h4>
                          <ul className="list-disc pl-4 text-gray-700 dark:text-gray-300">
                            {a.key_observations.map((o, i) => <li key={i}>{o}</li>)}
                          </ul>
                        </div>
                      )}
                      {a.notable_points.length > 0 && (
                        <div>
                          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Points notables</h4>
                          <ul className="list-disc pl-4 text-gray-700 dark:text-gray-300">
                            {a.notable_points.map((o, i) => <li key={i}>{o}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </Card>
    </div>
  )
}
