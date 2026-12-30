import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { uploadFile } from '../lib/apiClient'
import { downloadMarkdown } from '../lib/download'
import { layoutToMarkdown } from '../lib/layoutMarkdown'
import { reportActionError } from '../lib/toast'
import { Button } from './ui'

/** Un rapport mis en forme : titres, paragraphes et tableaux. */
export function ReportMarkdown({ children }: { children: string }) {
  return (
    <div className="max-h-[60vh] overflow-auto rounded-md border border-gray-200 p-3 dark:border-gray-800">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: (props) => <table className="mb-3 w-full border-collapse text-xs" {...props} />,
          th: (props) => <th className="border border-gray-200 bg-gray-50 px-2 py-1 text-left font-semibold dark:border-gray-700 dark:bg-gray-800" {...props} />,
          td: (props) => <td className="border border-gray-200 px-2 py-1 dark:border-gray-700" {...props} />,
          h1: (props) => <h1 className="mb-2 text-lg font-bold" {...props} />,
          h2: (props) => <h2 className="mb-2 mt-4 text-base font-semibold" {...props} />,
          h3: (props) => <h3 className="mb-1 mt-3 text-sm font-semibold" {...props} />,
          h4: (props) => <h4 className="mb-1 mt-2 text-sm font-semibold" {...props} />,
          p: (props) => <p className="mb-2 text-sm" {...props} />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}

/**
 * Mise en forme sans IA, calculée dans le navigateur (lib/layoutMarkdown.ts).
 * Un aperçu d'abord : enregistrée, elle devient la version que lisent aussi
 * les analyses.
 */
export function LocalFormatPreview({
  report,
  onClose,
}: {
  report: { id: number; title: string; extracted_text: string; markdown_status: string | null }
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const markdown = useMemo(() => layoutToMarkdown(report.extracted_text), [report.extracted_text])
  const replaces = report.markdown_status === 'success'
  const save = useMutation({
    mutationFn: () =>
      uploadFile<{ id: number; status: string }>('api_reports.php', 'upload_markdown', new File([markdown], `${report.title || 'rapport'}.md`, { type: 'text/markdown' }), { id: report.id }),
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['report-detail', report.id] }), queryClient.invalidateQueries({ queryKey: ['reports-list'] })])
      onClose()
    },
    onError: reportActionError,
  })

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-56 flex-1 text-xs text-gray-600 dark:text-gray-400">
          Aperçu mis en forme sans IA, pas encore enregistré. Les chiffres sont ceux du texte extrait ; vérifie surtout les titres des colonnes avec le PDF.
        </p>
        <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
          Annuler
        </Button>
        <Button variant="secondary" onClick={() => downloadMarkdown(report.title, markdown)} disabled={markdown === ''}>
          Télécharger
        </Button>
        <Button
          onClick={() => {
            if (!replaces || window.confirm('Remplacer la version formatée déjà enregistrée pour ce rapport ?')) save.mutate()
          }}
          disabled={save.isPending || markdown === ''}
        >
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </Button>
      </div>
      <ReportMarkdown>{markdown}</ReportMarkdown>
    </div>
  )
}
