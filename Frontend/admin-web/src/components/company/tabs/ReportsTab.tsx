import { Link } from 'react-router-dom'
import { EyeIcon, IconButton, RetryIcon, TrashIcon } from '../../icons'
import { AnalysisBadge, Button, Card, ErrorState, InfoPanel, Input, LoadingState, MarkdownBadge } from '../../ui'
import { ReportAnalysisStatsCard } from '../ReportAnalysisStatsCard'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Rapports » : synthèse des analyses IA, rapports et documents complémentaires. */
export function ReportsTab({ companyId, selectedCompany, reports, global }: TabProps & Pick<CompanyDashboardData, 'reports' | 'global'>) {
  const {
    documentTitle,
    setDocumentTitle,
    documentFileInput,
    setViewDocumentId,
    includeDocumentsInStats,
    setIncludeDocumentsInStats,
    reportsQuery,
    allReports,
    reportAnalysisStatsQuery,
    companyDocumentsQuery,
    uploadDocumentMutation,
    deleteDocumentMutation,
    handleDocumentUpload,
  } = reports
  const { globalAnalysisReportIds, setGlobalAnalysisReportIds, globalAnalysisDocumentIds, setGlobalAnalysisDocumentIds } = global

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          Tous les rapports connus de cette entreprise, du plus récent au plus ancien. Le badge "MD" indique
          si le rapport a été reformaté en markdown, le badge "IA ×N" combien de fois il a déjà été analysé
          par l'IA — clique "Analyser" pour lancer ou consulter cette analyse (résumé exécutif, chiffres
          clés, SWOT, thèse d'investissement...).
        </p>
      </InfoPanel>

      {reportAnalysisStatsQuery.isLoading && <LoadingState label="Chargement de la synthèse des analyses IA…" />}
      {reportAnalysisStatsQuery.error && <ErrorState message={(reportAnalysisStatsQuery.error as Error).message} />}

      {reportAnalysisStatsQuery.data && (
        <ReportAnalysisStatsCard
          companyId={companyId}
          stats={reportAnalysisStatsQuery.data}
          includeDocuments={includeDocumentsInStats}
          onIncludeDocumentsChange={setIncludeDocumentsInStats}
        />
      )}

      {reportsQuery.isLoading && <LoadingState />}
      {reportsQuery.error && <ErrorState message={(reportsQuery.error as Error).message} />}

      {reportsQuery.data && allReports.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucun rapport connu pour cette entreprise.</p>
      )}

      {allReports.length > 0 && (
        <Card title={`Rapports (${allReports.length} au total)`}>
          <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
            Coche un ou plusieurs rapports pour les inclure en texte intégral dans l'Analyse IA globale
            ci-dessus.
          </p>
          <div className="flex max-h-[32rem] flex-col divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
            {allReports.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={globalAnalysisReportIds.includes(r.id)}
                    onChange={() =>
                      setGlobalAnalysisReportIds((prev) =>
                        prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id],
                      )
                    }
                  />
                  <span>
                    <span className="font-medium">{r.report_type}</span>{' '}
                    <span className="text-gray-500 dark:text-gray-400">— {r.publish_date ?? '?'} — {r.title}</span>
                    <MarkdownBadge status={r.markdown_status} />
                    <AnalysisBadge count={r.analyses_count} models={r.analyzed_models} />
                  </span>
                </label>
                <Link
                  to={`/analysis?symbol=${selectedCompany.symbol}&report_id=${r.id}`}
                  className="shrink-0 text-xs text-gray-700 underline-offset-2 hover:underline dark:text-gray-200"
                >
                  Analyser →
                </Link>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Link to="/reports" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Voir/traiter tous les rapports de cette entreprise →
      </Link>

      <div className="mt-2 border-t border-gray-200 pt-4 dark:border-gray-800">
        <h3 className="mb-2 text-sm font-semibold text-gray-500 dark:text-gray-400">Documents complémentaires</h3>
        <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
          Ajoute manuellement des documents (PDF) absents de brvm.org — rapports détaillés du site de
          l'entreprise, présentations investisseurs... Une fois le texte extrait, ils sont automatiquement
          inclus comme contexte additionnel lors de l'analyse IA des rapports de cette entreprise (et
          disponibles via la case "Inclure les résultats financiers" des analyses de graphes).
        </p>

        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex-1 min-w-[200px]">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Titre</span>
              <Input
                value={documentTitle}
                onChange={(e) => setDocumentTitle(e.target.value)}
                placeholder="ex: Rapport annuel détaillé 2025 (site entreprise)"
              />
            </label>
            <label className="w-56">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Fichier PDF</span>
              <input
                ref={documentFileInput}
                type="file"
                accept="application/pdf"
                className="block w-full text-sm text-gray-600 dark:text-gray-300"
              />
            </label>
            <Button onClick={handleDocumentUpload} disabled={!documentTitle.trim() || uploadDocumentMutation.isPending}>
              <span className="flex items-center gap-2">
                <RetryIcon spinning={uploadDocumentMutation.isPending} />
                {uploadDocumentMutation.isPending ? 'Envoi…' : 'Ajouter'}
              </span>
            </Button>
          </div>
          {uploadDocumentMutation.isError && (
            <div className="mt-3">
              <ErrorState message={(uploadDocumentMutation.error as Error).message} />
            </div>
          )}
        </Card>

        {companyDocumentsQuery.isLoading && <LoadingState />}
        {companyDocumentsQuery.error && <ErrorState message={(companyDocumentsQuery.error as Error).message} />}

        {companyDocumentsQuery.data && companyDocumentsQuery.data.length === 0 && (
          <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Aucun document complémentaire ajouté pour cette entreprise.</p>
        )}

        {companyDocumentsQuery.data && companyDocumentsQuery.data.length > 0 && (
          <Card className="mt-3">
            <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
              Coche un ou plusieurs documents pour les inclure en texte intégral dans l'Analyse IA globale
              ci-dessus.
            </p>
            <div className="flex flex-col divide-y divide-gray-100 dark:divide-gray-800">
              {companyDocumentsQuery.data.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <label className={`flex items-center gap-2 ${d.text_extracted ? 'cursor-pointer' : 'cursor-not-allowed text-gray-400 dark:text-gray-600'}`}>
                    <input
                      type="checkbox"
                      checked={globalAnalysisDocumentIds.includes(d.id)}
                      disabled={!d.text_extracted}
                      onChange={() =>
                        setGlobalAnalysisDocumentIds((prev) =>
                          prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id],
                        )
                      }
                    />
                    <span>
                      <span className="font-medium">{d.title}</span>{' '}
                      <span className="text-gray-500 dark:text-gray-400">— {d.uploaded_at}</span>
                      {d.text_extracted ? (
                        <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">texte extrait</span>
                      ) : d.extraction_error ? (
                        <span className="ml-1.5 text-red-600 dark:text-red-400">échec extraction</span>
                      ) : (
                        <span className="ml-1.5 text-amber-600 dark:text-amber-400">en attente</span>
                      )}
                      <MarkdownBadge status={d.markdown_status} />
                      <AnalysisBadge count={d.analyses_count} models={d.analyzed_models} />
                    </span>
                  </label>
                  <div className="flex items-center gap-1">
                    <IconButton title="Consulter" onClick={() => setViewDocumentId(d.id)}>
                      <EyeIcon />
                    </IconButton>
                    <IconButton
                      title="Supprimer"
                      tone="danger"
                      onClick={() => {
                        if (window.confirm(`Supprimer définitivement "${d.title}" ? Cette action est irréversible.`)) {
                          deleteDocumentMutation.mutate(d.id)
                        }
                      }}
                    >
                      <TrashIcon />
                    </IconButton>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}
