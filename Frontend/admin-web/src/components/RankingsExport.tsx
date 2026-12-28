import { useState } from 'react'
import { companyDossierToMarkdown } from '../lib/companyDossier'
import { triggerBlobDownload, triggerDownload } from '../lib/download'
import { loadRankingsDossier, rankingsFileName } from '../lib/rankingsDossier'
import { rankingsPrompt } from '../lib/rankingsPrompt'
import { errorMessage } from '../lib/toast'
import { Button } from './ui'

type Format = 'md' | 'pdf'

/**
 * Exporte les trois classements et toutes les variations quotidiennes de la
 * période, quel que soit l'onglet ouvert : les données sont chargées au clic.
 */
export function RankingsExport({ startDate, endDate }: { startDate: string; endDate: string }) {
  const [pending, setPending] = useState<Format | null>(null)
  // Avancement de la mise en page du PDF, en % ; null tant que les données se chargent.
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [promptStatus, setPromptStatus] = useState<string | null>(null)

  /** Le prompt est aussi en tête du document ; ici, pour le coller directement dans l'assistant. */
  async function copyPrompt() {
    const prompt = rankingsPrompt(startDate, endDate)
    try {
      await navigator.clipboard.writeText(prompt)
      setPromptStatus('Prompt copié : colle-le dans ton assistant, avec le fichier exporté.')
    } catch {
      // Presse-papiers refusé par le navigateur : on donne le fichier.
      triggerDownload('prompt_analyse_classements.md', prompt, 'text/markdown;charset=utf-8')
      setPromptStatus('Prompt téléchargé (copie impossible dans ce navigateur).')
    }
  }

  async function exportRankings(format: Format) {
    setPending(format)
    setError(null)
    setWarnings(null)
    try {
      const dossier = await loadRankingsDossier(startDate, endDate)
      const fileName = rankingsFileName(startDate, endDate, format)
      if (format === 'md') {
        triggerDownload(fileName, companyDossierToMarkdown(dossier), 'text/markdown;charset=utf-8')
      } else {
        const { companyDossierToPdf } = await import('../lib/companyDossierPdf')
        triggerBlobDownload(fileName, await companyDossierToPdf(dossier, (ratio) => setProgress(Math.round(ratio * 100))))
      }
      setWarnings(dossier.warnings)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPending(null)
      setProgress(null)
    }
  }

  const disabled = pending !== null || !startDate || !endDate || startDate > endDate
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => void exportRankings('md')} disabled={disabled} title="Les trois classements et toutes les variations quotidiennes de la période, dans un fichier texte à donner à analyser">
          {pending === 'md' ? 'Préparation du fichier…' : 'Classements jour par jour (Markdown)'}
        </Button>
        <Button onClick={() => void exportRankings('pdf')} disabled={disabled} title="Le même contenu, mis en page : une séance par page">
          {pending === 'pdf' ? (progress === null ? 'Chargement des données…' : `Mise en page du PDF… ${progress} %`) : 'Classements jour par jour (PDF)'}
        </Button>
        <Button variant="secondary" onClick={() => void copyPrompt()} disabled={!startDate || !endDate} title="La consigne d'analyse d'expert financier : elle demande le rapport en HTML, PDF et Markdown, à ranger ensuite dans « Analyses externes »">
          Copier le prompt d'analyse
        </Button>
      </div>
      {promptStatus && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{promptStatus}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">Export impossible : {error}</p>}
      {warnings && (
        <p role="status" className="text-sm text-gray-600 dark:text-gray-300">
          {warnings.length === 0
            ? 'Classements téléchargés.'
            : `Classements téléchargés, mais ${warnings.length} rubrique(s) n'ont pas pu être chargées ; elles sont listées à la fin du document.`}
        </p>
      )}
    </div>
  )
}
