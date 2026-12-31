import { useState } from 'react'
import { companyDossierToMarkdown } from '../lib/companyDossier'
import { triggerBlobDownload, triggerDownload } from '../lib/download'
import { todayIso } from '../lib/format'
import { loadTheoreticalValueDossier, theoreticalValueFileName } from '../lib/theoreticalValueDossier'
import { theoreticalValuePrompt } from '../lib/theoreticalValuePrompt'
import { errorMessage } from '../lib/toast'
import { Button } from './ui'

/** Exporte toutes les valeurs théoriques, avec de quoi refaire les calculs ; le filtre affiché n'enlève rien. */
export function TheoreticalValueExport() {
  const [pending, setPending] = useState<'md' | 'pdf' | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function copyPrompt() {
    const prompt = theoreticalValuePrompt(todayIso())
    setError(null)
    try {
      await navigator.clipboard.writeText(prompt)
      setDone('Prompt copié : colle-le dans ton assistant, avec le fichier Markdown.')
    } catch {
      triggerDownload('prompt_analyse_valeur_theorique.md', prompt, 'text/markdown;charset=utf-8')
      setDone('Prompt téléchargé (copie impossible dans ce navigateur).')
    }
  }

  async function download(format: 'md' | 'pdf') {
    setPending(format)
    setError(null)
    setDone(null)
    try {
      const dossier = await loadTheoreticalValueDossier()
      const fileName = theoreticalValueFileName(dossier.generatedOn, format)
      if (format === 'md') {
        triggerDownload(fileName, companyDossierToMarkdown(dossier), 'text/markdown;charset=utf-8')
      } else {
        const { companyDossierToPdf } = await import('../lib/companyDossierPdf')
        triggerBlobDownload(fileName, await companyDossierToPdf(dossier, (ratio) => setProgress(Math.round(ratio * 100))))
      }
      setDone(dossier.warnings.length === 0 ? 'Fichier téléchargé.' : 'Fichier téléchargé, mais des données n’ont pas pu être chargées : la rubrique « Limites » dit lesquelles.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPending(null)
      setProgress(null)
    }
  }

  return (
    <section aria-label="Exporter les valeurs théoriques" className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 shadow-sm">
      <p className="max-w-3xl text-sm text-ink-2">
        Pour une analyse externe : toutes les sociétés, les données et les formules de chaque calcul, avec la consigne à donner à l’assistant. Masquer des lignes à l’écran
        n’enlève rien au fichier.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void download('md')} disabled={pending !== null} title="Fichier texte à donner à un assistant">
          {pending === 'md' ? 'Préparation du fichier…' : 'Télécharger en Markdown'}
        </Button>
        <Button onClick={() => void download('pdf')} disabled={pending !== null} title="Le même contenu, mis en page">
          {pending === 'pdf' ? (progress === null ? 'Chargement des données…' : `Mise en page du PDF… ${progress} %`) : 'Télécharger en PDF'}
        </Button>
        <Button variant="secondary" onClick={() => void copyPrompt()} disabled={pending !== null} title="La consigne déjà placée en tête des deux fichiers">
          Copier le prompt d’analyse
        </Button>
      </div>
      {done && <p role="status" className="text-sm text-ink-2">{done}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">Export impossible : {error}</p>}
    </section>
  )
}
