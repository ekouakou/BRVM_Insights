import { useMemo, useState } from 'react'
import { STUDY_GUIDES } from '../../lib/companyGuides'
import { companyDossierToMarkdown } from '../../lib/companyDossier'
import { triggerBlobDownload, triggerDownload } from '../../lib/download'
import { todayIso } from '../../lib/format'
import { buildStudyReport, LIMITS, OPINION_LABELS, studyFileName, summarizeStudy, type StudyOpinion, type StudyPoint } from '../../lib/studyReport'
import { errorMessage } from '../../lib/toast'
import type { Company } from '../../lib/types'
import { Button, Card, LoadingState } from '../ui'
import type { useCompanyStudy } from './hooks/useCompanyStudy'

const OPINION_CLASS: Record<StudyOpinion, string> = {
  favorable: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  mitige: 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  prudence: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300',
  insuffisant: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
}

function Points({ title, mark, className, points, empty }: { title: string; mark: string; className: string; points: StudyPoint[]; empty: string }) {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-semibold">
        {title} ({points.length})
      </h3>
      {points.length === 0 && <p className="mt-1 text-sm text-ink-2">{empty}</p>}
      <ul className="mt-1 flex flex-col gap-2 text-sm">
        {points.map((p) => (
          <li key={p.id} className="flex items-start gap-2">
            <span aria-hidden className={`shrink-0 font-bold ${className}`}>
              {mark}
            </span>
            <span>
              <span className="font-medium">{p.label}</span> : <span className="font-semibold tabular-nums">{p.value}</span>
              {p.why.length > 0 && <span className="text-ink-2"> — {p.why.join(' ')}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Haut de l'onglet « Étude » : l'avis tiré des indicateurs, les conseils, et le rapport à télécharger. */
export function StudyAutoCard({ company, data }: { company: Company; data: ReturnType<typeof useCompanyStudy> }) {
  const { tags, study, loading, failed } = data
  const [pending, setPending] = useState<'md' | 'pdf' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const summary = useMemo(() => summarizeStudy(study), [study])
  if (!tags.some(({ tag }) => STUDY_GUIDES[tag.code])) return null

  async function download(format: 'md' | 'pdf') {
    setPending(format)
    setError(null)
    setDone(false)
    try {
      const today = todayIso()
      const report = buildStudyReport(company, tags, study, today, failed)
      const fileName = studyFileName(company.symbol, today, format)
      if (format === 'md') triggerDownload(fileName, companyDossierToMarkdown(report), 'text/markdown;charset=utf-8')
      else {
        const { companyDossierToPdf } = await import('../../lib/companyDossierPdf')
        triggerBlobDownload(fileName, await companyDossierToPdf(report))
      }
      setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPending(null)
    }
  }

  return (
    <Card title={`Étude automatique de ${company.symbol}`}>
      {loading ? (
        <LoadingState label="Les chiffres arrivent : l’avis sera donné quand ils seront tous là…" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`rounded-md px-3 py-1 text-base font-semibold ${OPINION_CLASS[summary.opinion]}`}>Avis : {OPINION_LABELS[summary.opinion]}</span>
            <p className="text-sm">{summary.why}</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Points title="Points forts" mark="✓" className="text-emerald-700 dark:text-emerald-400" points={summary.strengths} empty="Aucun indicateur n’est jugé favorable." />
            <Points title="Points de vigilance" mark="!" className="text-red-700 dark:text-red-400" points={summary.watch} empty="Aucun indicateur n’est à surveiller." />
          </div>
          {summary.advice.length > 0 && (
            <section aria-label="Conseils">
              <h3 className="text-sm font-semibold">Conseils : quoi vérifier avant de décider</h3>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
                {summary.advice.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ol>
            </section>
          )}
          <p className="text-xs text-ink-3">{LIMITS}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void download('pdf')} disabled={pending !== null} title="L’avis, les points forts, les points de vigilance, les conseils, tous les indicateurs et les comptes publiés">
              {pending === 'pdf' ? 'Mise en page du PDF…' : 'Télécharger l’étude (PDF)'}
            </Button>
            <Button variant="secondary" onClick={() => void download('md')} disabled={pending !== null} title="Le même contenu, en fichier texte">
              {pending === 'md' ? 'Préparation du fichier…' : 'Télécharger l’étude (Markdown)'}
            </Button>
            {done && <span role="status" className="text-sm text-ink-2">Étude téléchargée.</span>}
            {error && <span role="alert" className="text-sm text-red-600 dark:text-red-400">Téléchargement impossible : {error}</span>}
          </div>
        </div>
      )}
    </Card>
  )
}
