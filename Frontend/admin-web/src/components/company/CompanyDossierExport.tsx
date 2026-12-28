import { useState } from 'react'
import { companyDossierToMarkdown, dossierFileName, loadCompanyDossier } from '../../lib/companyDossier'
import { companyPrompt } from '../../lib/companyPrompt'
import { triggerBlobDownload, triggerDownload } from '../../lib/download'
import { errorMessage } from '../../lib/toast'
import type { Company } from '../../lib/types'
import { Button } from '../ui'

type Format = 'md' | 'pdf'

/**
 * Exporte le dossier complet de l'entreprise sur la période affichée :
 * un fichier Markdown (à donner à une IA ou à relire) ou un PDF (à imprimer,
 * à partager). Les données sont rechargées au clic, pour que le dossier soit
 * complet quel que soit l'onglet ouvert.
 */
export function CompanyDossierExport({ company, startDate, endDate }: { company: Company; startDate: string; endDate: string }) {
  const [pending, setPending] = useState<Format | null>(null)
  // Avancement de la mise en page du PDF, en % ; null tant que les données se chargent.
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [promptStatus, setPromptStatus] = useState<string | null>(null)

  /** Le prompt est aussi en tête du dossier ; ici, pour le coller directement dans l'assistant. */
  async function copyPrompt() {
    const prompt = companyPrompt(company.symbol, company.name, startDate, endDate)
    try {
      await navigator.clipboard.writeText(prompt)
      setPromptStatus('Prompt copié : colle-le dans ton assistant, avec le dossier exporté.')
    } catch {
      // Presse-papiers refusé par le navigateur : on donne le fichier.
      triggerDownload(`prompt_analyse_${company.symbol}.md`, prompt, 'text/markdown;charset=utf-8')
      setPromptStatus('Prompt téléchargé (copie impossible dans ce navigateur).')
    }
  }

  async function exportDossier(format: Format) {
    setPending(format)
    setError(null)
    setWarnings(null)
    try {
      const dossier = await loadCompanyDossier(company, startDate, endDate)
      if (format === 'md') {
        triggerDownload(dossierFileName(dossier, 'md'), companyDossierToMarkdown(dossier), 'text/markdown;charset=utf-8')
      } else {
        const { companyDossierToPdf } = await import('../../lib/companyDossierPdf')
        triggerBlobDownload(dossierFileName(dossier, 'pdf'), await companyDossierToPdf(dossier, (ratio) => setProgress(Math.round(ratio * 100))))
      }
      setWarnings(dossier.warnings)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPending(null)
      setProgress(null)
    }
  }

  const invalidPeriod = startDate > endDate
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => void exportDossier('md')} disabled={pending !== null || invalidPeriod} title="Toutes les données de cette entreprise sur la période, dans un fichier texte structuré">
          {pending === 'md' ? 'Préparation du dossier…' : 'Dossier complet (Markdown)'}
        </Button>
        <Button onClick={() => void exportDossier('pdf')} disabled={pending !== null || invalidPeriod} title="Le même dossier, mis en page pour l'impression ou le partage">
          {pending === 'pdf' ? (progress === null ? 'Chargement des données…' : `Mise en page du PDF… ${progress} %`) : 'Dossier complet (PDF)'}
        </Button>
        <Button variant="secondary" onClick={() => void copyPrompt()} disabled={invalidPeriod} title="La consigne d'analyse d'expert financier : elle demande le rapport en HTML, PDF et Markdown, à ranger ensuite dans « Analyses externes »">
          Copier le prompt d'analyse
        </Button>
      </div>
      {promptStatus && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{promptStatus}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">Export impossible : {error}</p>}
      {warnings && (
        <p role="status" className="text-sm text-gray-600 dark:text-gray-300">
          {warnings.length === 0
            ? `Dossier de ${company.symbol} téléchargé.`
            : `Dossier de ${company.symbol} téléchargé, mais ${warnings.length} rubrique(s) n'ont pas pu être chargées ; elles sont listées à la fin du document.`}
        </p>
      )}
    </div>
  )
}
