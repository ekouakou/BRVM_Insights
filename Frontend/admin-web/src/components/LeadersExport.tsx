import { useState } from 'react'
import { companyDossierToMarkdown } from '../lib/companyDossier'
import { triggerBlobDownload, triggerDownload } from '../lib/download'
import { leadersFileName, loadLeadersDossier, type LeadersSelection } from '../lib/leadersDossier'
import { leadersPrompt } from '../lib/leadersPrompt'
import { errorMessage } from '../lib/toast'
import { usePeriod } from '../lib/usePeriod'
import { LeaderPeriodFields } from './LeaderPeriodFields'
import { Button } from './ui'

type Format = 'md' | 'pdf'

/**
 * Exporte tous les classements, toutes les sociétés et l'historique de la
 * période, quels que soient l'onglet, le critère et les filtres affichés.
 */
export function LeadersExport({ criterion, filters, amount }: LeadersSelection) {
  const { startDate, endDate } = usePeriod()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<Format | null>(null)
  // Avancement de la mise en page du PDF, en % ; null tant que les données se chargent.
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const valid = startDate.length === 10 && endDate.length === 10 && startDate >= '1990' && startDate < endDate

  async function copyPrompt() {
    const prompt = leadersPrompt(startDate, endDate)
    setError(null)
    try {
      await navigator.clipboard.writeText(prompt)
      setDone('Prompt copié : colle-le dans ton assistant, avec le fichier Markdown.')
    } catch {
      // Presse-papiers refusé par le navigateur : on donne le fichier.
      triggerDownload('prompt_analyse_leaders.md', prompt, 'text/markdown;charset=utf-8')
      setDone('Prompt téléchargé (copie impossible dans ce navigateur).')
    }
  }

  async function download(format: Format) {
    setPending(format)
    setError(null)
    setDone(null)
    try {
      const dossier = await loadLeadersDossier(startDate, endDate, { criterion, filters, amount })
      const fileName = leadersFileName(startDate, endDate, format)
      if (format === 'md') {
        triggerDownload(fileName, companyDossierToMarkdown(dossier), 'text/markdown;charset=utf-8')
      } else {
        const { companyDossierToPdf } = await import('../lib/companyDossierPdf')
        triggerBlobDownload(fileName, await companyDossierToPdf(dossier, (ratio) => setProgress(Math.round(ratio * 100))))
      }
      const missing = dossier.warnings.length
      setDone(missing === 0 ? 'Fichier téléchargé.' : `Fichier téléchargé, mais ${missing} rubrique${missing > 1 ? 's' : ''} n’${missing > 1 ? 'ont' : 'a'} pas pu être chargée${missing > 1 ? 's' : ''} : la fin du document dit ${missing > 1 ? 'lesquelles' : 'laquelle'}.`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPending(null)
      setProgress(null)
    }
  }

  if (!open) {
    return (
      <div>
        <Button variant="secondary" onClick={() => setOpen(true)}>Exporter (Markdown, PDF)</Button>
      </div>
    )
  }
  const disabled = pending !== null || !valid
  return (
    <section aria-label="Exporter les leaders" className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <p className="max-w-3xl text-sm text-ink-2">
          Le fichier contient tout : les 11 classements, toutes les sociétés, leurs comptes et ratios, les points à surveiller et l’historique des leaders sur la période.
          Les filtres affichés n’enlèvent rien, ils sont seulement rappelés.
        </p>
        <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending !== null}>Fermer</Button>
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <LeaderPeriodFields />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void download('md')} disabled={disabled} title="Fichier texte à donner à un assistant pour une nouvelle analyse, avec la consigne en tête">
          {pending === 'md' ? 'Préparation du fichier…' : 'Télécharger en Markdown'}
        </Button>
        <Button onClick={() => void download('pdf')} disabled={disabled} title="Le même contenu, mis en page, avec les barres par secteur">
          {pending === 'pdf' ? (progress === null ? 'Chargement des données…' : `Mise en page du PDF… ${progress} %`) : 'Télécharger en PDF'}
        </Button>
        <Button variant="secondary" onClick={() => void copyPrompt()} disabled={!valid} title="La consigne d’analyse, déjà placée en tête des deux fichiers">
          Copier le prompt d’analyse
        </Button>
      </div>
      {!valid && <p className="text-sm text-ink-3">Choisis une date de début antérieure à la date de fin.</p>}
      {done && <p role="status" className="text-sm text-ink-2">{done}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">Export impossible : {error}</p>}
    </section>
  )
}
