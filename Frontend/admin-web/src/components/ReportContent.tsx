import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi, reportFilePath } from '../lib/apiClient'
import { downloadMarkdown } from '../lib/download'
import { OpenPdfButton } from './FileButtons'
import { LocalFormatPreview, ReportMarkdown } from './ReportMarkdown'
import { Button, ErrorState, LoadingState } from './ui'

/** Détail d'un rapport (api_reports.php action=get) : PDF + texte + markdown formaté. */
interface ReportDetail {
  id: number
  company: { id: number | null; symbol: string | null; name: string | null }
  report_type: string
  title: string
  publish_date: string | null
  file_url: string
  text_extracted: boolean
  extraction_error: string | null
  extracted_text: string | null
  char_count: number | null
  formatted_markdown: string | null
  markdown_status: string | null
  markdown_error: string | null
}

/**
 * PDF, puis texte d'un rapport publié. Il peut être mis en
 * forme sans IA ici ; le formatage par IA, la correction et l'envoi d'un
 * fichier restent sur la page « Rapports ».
 */
export function ReportContent({ reportId }: { reportId: number }) {
  const reportQuery = useQuery({
    queryKey: ['report-detail', reportId],
    queryFn: () => callApi<ReportDetail>('api_reports.php', 'get', { id: reportId }),
  })
  const report = reportQuery.data
  const [formatting, setFormatting] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      {reportQuery.isLoading && <LoadingState />}
      {reportQuery.error && <ErrorState message={(reportQuery.error as Error).message} />}
      {report && (
        <>
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{report.title}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {report.report_type} · {report.publish_date ?? 'date inconnue'}
              {report.char_count ? ` · ${report.char_count.toLocaleString('fr-FR')} caractères extraits` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <OpenPdfButton path={reportFilePath(report.id)} externalUrl={report.file_url} />
            {report.extracted_text && !formatting && (
              <Button variant="secondary" onClick={() => setFormatting(true)}>
                {report.markdown_status === 'success' ? 'Reformater sans IA' : 'Formater sans IA'}
              </Button>
            )}
            {report.markdown_status === 'success' && report.formatted_markdown && !formatting && (
              <Button variant="secondary" onClick={() => downloadMarkdown(report.title, report.formatted_markdown!)}>
                Télécharger le markdown
              </Button>
            )}
          </div>

          {formatting && report.extracted_text ? (
            <LocalFormatPreview report={{ ...report, extracted_text: report.extracted_text }} onClose={() => setFormatting(false)} />
          ) : report.markdown_status === 'success' && report.formatted_markdown ? (
            <ReportMarkdown>{report.formatted_markdown}</ReportMarkdown>
          ) : report.text_extracted && report.extracted_text ? (
            <>
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Texte brut extrait du PDF. « Formater sans IA » le remet en titres et en tableaux.
              </p>
              <pre className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-md bg-gray-50 p-3 text-xs text-gray-800 dark:bg-gray-800 dark:text-gray-200">
                {report.extracted_text}
              </pre>
            </>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {report.extraction_error
                ? `Texte non disponible (${report.extraction_error}). Ouvre le PDF original ci-dessus pour le consulter.`
                : "Texte non encore extrait. Ouvre le PDF original ci-dessus pour le consulter."}
            </p>
          )}
        </>
      )}
    </div>
  )
}
