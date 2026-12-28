import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { companyDocumentFilePath } from '../../lib/apiClient'
import { ocrConfigured } from '../../lib/ocrClient'
import { OpenPdfButton } from '../FileButtons'
import { RetryIcon } from '../icons'
import { Button, ErrorState, LoadingState, Modal } from '../ui'
import { verdictBadgeClass } from './dashboardFormat'
import type { CompanyDashboardData } from './hooks/useCompanyDashboard'

/** Consultation d'un document complémentaire : texte, mise en forme et analyse IA. */
export function DocumentModal({ reports }: Pick<CompanyDashboardData, 'reports'>) {
  const {
    closeDocument,
    showRawDocumentText,
    setShowRawDocumentText,
    documentDetailQuery,
    documentAnalysisQuery,
    formatDocumentMarkdownMutation,
    pyDocumentMarkdown,
    analyzeDocumentMutation,
  } = reports

  return (
    <Modal title="Consulter le document" onClose={closeDocument}>
      {documentDetailQuery.isLoading && <LoadingState />}
      {documentDetailQuery.error && <ErrorState message={(documentDetailQuery.error as Error).message} />}
      {documentDetailQuery.data && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{documentDetailQuery.data.title}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {documentDetailQuery.data.company.symbol} · {documentDetailQuery.data.uploaded_at}
                {documentDetailQuery.data.char_count ? ` · ${documentDetailQuery.data.char_count.toLocaleString('fr-FR')} caractères extraits` : ''}
              </p>
            </div>
            {documentDetailQuery.data.markdown_status === 'success' && (
              <Button variant="secondary" onClick={() => setShowRawDocumentText((v) => !v)}>
                {showRawDocumentText ? 'Voir la version formatée' : 'Voir le texte brut'}
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <OpenPdfButton path={companyDocumentFilePath(documentDetailQuery.data.id)} />
            {documentDetailQuery.data.text_extracted && documentDetailQuery.data.markdown_status !== 'success' && documentDetailQuery.data.markdown_status !== 'processing' && (
              <Button
                variant="secondary"
                onClick={() => formatDocumentMarkdownMutation.mutate(documentDetailQuery.data!.id)}
                disabled={formatDocumentMarkdownMutation.isPending}
              >
                <span className="flex items-center gap-2">
                  <RetryIcon spinning={formatDocumentMarkdownMutation.isPending} />
                  {documentDetailQuery.data.markdown_status === 'failed' ? 'Réessayer le formatage' : 'Formater en tableaux'}
                </span>
              </Button>
            )}
            {ocrConfigured && documentDetailQuery.data.text_extracted && documentDetailQuery.data.markdown_status !== 'success' && documentDetailQuery.data.markdown_status !== 'processing' && (
              <Button
                variant="secondary"
                onClick={() => pyDocumentMarkdown.runSingle(documentDetailQuery.data!.id)}
                disabled={pyDocumentMarkdown.singlePending}
              >
                <span className="flex items-center gap-2">
                  <RetryIcon spinning={pyDocumentMarkdown.singlePending} />
                  Formater via Python (IA)
                </span>
              </Button>
            )}
          </div>

          {documentDetailQuery.data.markdown_status === 'processing' && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Formatage en cours (peut prendre plusieurs minutes)… la page se met à jour automatiquement.
            </p>
          )}
          {documentDetailQuery.data.markdown_status === 'failed' && (
            <ErrorState message={documentDetailQuery.data.markdown_error ?? "Échec du formatage markdown"} />
          )}
          {pyDocumentMarkdown.singleError && <ErrorState message={pyDocumentMarkdown.singleError} />}

          {documentDetailQuery.data.markdown_status === 'success' && documentDetailQuery.data.formatted_markdown && !showRawDocumentText ? (
            <div className="max-h-[60vh] overflow-y-auto rounded-md border border-gray-200 p-3 dark:border-gray-800">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  table: (props) => <table className="mb-3 w-full border-collapse text-xs" {...props} />,
                  th: (props) => <th className="border border-gray-200 bg-gray-50 px-2 py-1 text-left font-semibold dark:border-gray-700 dark:bg-gray-800" {...props} />,
                  td: (props) => <td className="border border-gray-200 px-2 py-1 dark:border-gray-700" {...props} />,
                  h1: (props) => <h1 className="mb-2 text-lg font-bold" {...props} />,
                  h2: (props) => <h2 className="mb-2 mt-4 text-base font-semibold" {...props} />,
                  h3: (props) => <h3 className="mb-1 mt-3 text-sm font-semibold" {...props} />,
                  p: (props) => <p className="mb-2 text-sm" {...props} />,
                }}
              >
                {documentDetailQuery.data.formatted_markdown}
              </ReactMarkdown>
            </div>
          ) : documentDetailQuery.data.text_extracted && documentDetailQuery.data.extracted_text ? (
            <pre className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-md bg-gray-50 p-3 text-xs text-gray-800 dark:bg-gray-800 dark:text-gray-200">
              {documentDetailQuery.data.extracted_text}
            </pre>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {documentDetailQuery.data.extraction_error
                ? `Texte non disponible (${documentDetailQuery.data.extraction_error}).`
                : "Texte pas encore extrait pour ce document."}
            </p>
          )}

          {documentDetailQuery.data.text_extracted && (
            <div className="mt-2 border-t border-gray-200 pt-4 dark:border-gray-800">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400">Analyse IA</h3>
                <Button
                  variant="secondary"
                  disabled={analyzeDocumentMutation.isPending}
                  onClick={() => analyzeDocumentMutation.mutate({ id: documentDetailQuery.data!.id, forceRefresh: !!documentAnalysisQuery.data })}
                >
                  <span className="flex items-center gap-2">
                    <RetryIcon spinning={analyzeDocumentMutation.isPending} />
                    {documentAnalysisQuery.data ? 'Réanalyser' : 'Analyser avec l’IA'}
                  </span>
                </Button>
              </div>

              {analyzeDocumentMutation.isError && (
                <ErrorState message={(analyzeDocumentMutation.error as Error).message} />
              )}

              {documentAnalysisQuery.isLoading && <LoadingState label="Vérification d'une analyse existante…" />}

              {(analyzeDocumentMutation.data ?? documentAnalysisQuery.data)?.analysis && (
                <div className="flex flex-col gap-3 rounded-md border border-gray-200 p-3 dark:border-gray-800">
                  {(() => {
                    const result = (analyzeDocumentMutation.data ?? documentAnalysisQuery.data)!
                    const analysis = result.analysis!
                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                          <span>{result.provider}/{result.model}{result.cached && ' · depuis le cache'}</span>
                          {analysis.valuation_assessment && (
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${verdictBadgeClass(analysis.valuation_assessment.verdict)}`}>
                              {analysis.valuation_assessment.verdict}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-gray-800 dark:text-gray-200">{analysis.executive_summary}</p>

                        {analysis.risks && analysis.risks.length > 0 && (
                          <div>
                            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Risques</h4>
                            <ul className="flex flex-col gap-1 text-sm">
                              {analysis.risks.map((r, i) => (
                                <li key={i}>
                                  <span className="mr-2 rounded bg-gray-100 px-2 py-0.5 text-xs font-medium dark:bg-gray-800">{r.category}</span>
                                  {r.description}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {analysis.swot && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Forces</h4>
                              <ul className="list-disc pl-4 text-sm">{analysis.swot.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
                            </div>
                            <div>
                              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">Faiblesses</h4>
                              <ul className="list-disc pl-4 text-sm">{analysis.swot.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul>
                            </div>
                          </div>
                        )}

                        <p className="text-xs italic text-gray-400">{result.disclaimer}</p>
                      </>
                    )
                  })()}
                </div>
              )}

              {(analyzeDocumentMutation.data ?? documentAnalysisQuery.data)?.status === 'failed' && (
                <ErrorState message={(analyzeDocumentMutation.data ?? documentAnalysisQuery.data)!.error_message ?? 'Échec de l’analyse'} />
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
