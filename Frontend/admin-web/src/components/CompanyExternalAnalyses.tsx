import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { callApi, uploadFile } from '../lib/apiClient'
import { triggerDownload } from '../lib/download'
import { downloadProtectedFile, openPdf } from '../lib/files'
import { todayIso } from '../lib/format'
import { errorMessage, reportActionError } from '../lib/toast'
import type { ExternalAnalysis, ExternalAnalysisSummary } from '../lib/types'
import { Button, Card, ErrorState, InfoPanel, Input, LoadingState } from './ui'

const ENDPOINT = 'api_company_external_analyses.php'

const fieldLabel = 'mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300'
const textareaClass =
  'w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:focus:border-gray-300'

const markdownComponents = {
  table: (props: React.ComponentProps<'table'>) => <table className="mb-3 w-full border-collapse text-xs" {...props} />,
  th: (props: React.ComponentProps<'th'>) => <th className="border border-gray-200 bg-gray-50 px-2 py-1 text-left font-semibold dark:border-gray-700 dark:bg-gray-800" {...props} />,
  td: (props: React.ComponentProps<'td'>) => <td className="border border-gray-200 px-2 py-1 dark:border-gray-700" {...props} />,
  h1: (props: React.ComponentProps<'h1'>) => <h1 className="mb-2 mt-4 text-lg font-bold" {...props} />,
  h2: (props: React.ComponentProps<'h2'>) => <h2 className="mb-2 mt-4 text-base font-semibold" {...props} />,
  h3: (props: React.ComponentProps<'h3'>) => <h3 className="mb-1 mt-3 text-sm font-semibold" {...props} />,
  p: (props: React.ComponentProps<'p'>) => <p className="mb-2 text-sm leading-relaxed" {...props} />,
  ul: (props: React.ComponentProps<'ul'>) => <ul className="mb-2 list-disc space-y-1 pl-5 text-sm" {...props} />,
  ol: (props: React.ComponentProps<'ol'>) => <ol className="mb-2 list-decimal space-y-1 pl-5 text-sm" {...props} />,
}

interface FormState {
  id: number | null
  title: string
  analysisDate: string
  source: string
  periodStart: string
  periodEnd: string
  summary: string
  html: string
  markdown: string
  pdf: File | null
  /** Nom du PDF déjà joint à la fiche en cours de modification. */
  existingPdf: string | null
}

function emptyForm(startDate: string, endDate: string): FormState {
  return { id: null, title: '', analysisDate: todayIso(), source: '', periodStart: startDate, periodEnd: endDate, summary: '', html: '', markdown: '', pdf: null, existingPdf: null }
}

function sizeText(bytes: number | null): string {
  if (bytes === null) return ''
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
}

/** Nom de fichier sans caractères gênants, pour les téléchargements. */
function fileBase(label: string, analysis: { analysis_date: string; title: string }): string {
  const slug = analysis.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
  return `analyse_${label}_${analysis.analysis_date}${slug ? `_${slug}` : ''}`
}

const pdfPath = (id: number): string => `${ENDPOINT}?action=download&id=${id}`

/** À qui appartient l'historique : une entreprise, ou l'écran Classements (toute la cote). */
type Owner = { company_id: number } | { scope: 'classements' }

/**
 * Historique des analyses faites HORS de l'application (par exemple par un
 * assistant IA à qui l'on a donné le dossier complet de l'entreprise) :
 * on y colle le code HTML et le Markdown de l'analyse, on y joint son PDF,
 * et l'ensemble reste consultable, daté, par entreprise.
 * Voir api_company_external_analyses.php (migration 041).
 */
export function CompanyExternalAnalyses({ companyId, symbol, startDate, endDate }: { companyId: number; symbol: string; startDate: string; endDate: string }) {
  return (
    <ExternalAnalysesHistory owner={{ company_id: companyId }} label={symbol} fileLabel={symbol} startDate={startDate} endDate={endDate}>
      Exporte le <strong>dossier complet</strong> de l'entreprise (boutons en haut de page), fais-le analyser où tu veux,
      puis range ici le résultat :
    </ExternalAnalysesHistory>
  )
}

/** Le même historique pour l'écran Classements : l'analyse porte sur toute la cote (migration 046). */
export function RankingsExternalAnalyses({ startDate, endDate }: { startDate: string; endDate: string }) {
  return (
    <ExternalAnalysesHistory owner={{ scope: 'classements' }} label="Classements" fileLabel="classements" startDate={startDate} endDate={endDate}>
      Exporte les <strong>classements jour par jour</strong> (boutons en haut de page), fais-les analyser où tu veux,
      puis range ici le résultat :
    </ExternalAnalysesHistory>
  )
}

/** children : début de la phrase d'aide, propre à l'écran. */
function ExternalAnalysesHistory({ owner, label, fileLabel, startDate, endDate, children }: { owner: Owner; label: string; fileLabel: string; startDate: string; endDate: string; children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<FormState | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const listKey = ['external-analyses', owner]
  const listQuery = useQuery({
    queryKey: listKey,
    queryFn: () => callApi<ExternalAnalysisSummary[]>(ENDPOINT, 'list', owner),
  })
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: listKey })
    void queryClient.invalidateQueries({ queryKey: ['external-analysis'] })
  }

  const saveMutation = useMutation({
    mutationFn: async (state: FormState) => {
      const saved = await callApi<ExternalAnalysis>(ENDPOINT, 'save', {
        ...(state.id !== null ? { id: state.id } : owner),
        title: state.title.trim(),
        analysis_date: state.analysisDate,
        source: state.source.trim(),
        period_start: state.periodStart,
        period_end: state.periodEnd,
        summary: state.summary.trim(),
        html_content: state.html,
        markdown_content: state.markdown,
      })
      // Le PDF part dans un second envoi : la fiche existe déjà s'il échoue, et le message le dit.
      if (state.pdf) {
        try {
          await uploadFile<ExternalAnalysis>(ENDPOINT, 'upload_pdf', state.pdf, { id: saved.id })
        } catch (e) {
          throw new Error(`L'analyse est enregistrée, mais le PDF n'a pas pu être joint : ${errorMessage(e)}`)
        }
      }
      return saved
    },
    onSuccess: (saved) => {
      setForm(null)
      setFormError(null)
      setOpenId(saved.id)
      invalidate()
    },
    onError: (e) => {
      setFormError(errorMessage(e))
      invalidate()
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => callApi(ENDPOINT, 'delete', { id }),
    onSuccess: (_, id) => {
      if (openId === id) setOpenId(null)
      // La liste seule : relire la fiche qu'on vient de supprimer donnerait une erreur.
      queryClient.removeQueries({ queryKey: ['external-analysis', id] })
      void queryClient.invalidateQueries({ queryKey: listKey })
    },
    onError: reportActionError,
  })

  const removePdfMutation = useMutation({
    mutationFn: (id: number) => callApi(ENDPOINT, 'remove_pdf', { id }),
    onSuccess: () => {
      setForm((current) => (current ? { ...current, existingPdf: null } : current))
      invalidate()
    },
    onError: reportActionError,
  })

  async function startEdit(id: number) {
    try {
      const full = await callApi<ExternalAnalysis>(ENDPOINT, 'get', { id })
      setFormError(null)
      setForm({
        id: full.id,
        title: full.title,
        analysisDate: full.analysis_date,
        source: full.source ?? '',
        periodStart: full.period_start ?? '',
        periodEnd: full.period_end ?? '',
        summary: full.summary ?? '',
        html: full.html_content ?? '',
        markdown: full.markdown_content ?? '',
        pdf: null,
        existingPdf: full.has_pdf ? full.pdf_original_name : null,
      })
    } catch (e) {
      reportActionError(e)
    }
  }

  function submit() {
    if (!form) return
    if (form.title.trim() === '') return setFormError('Donne un titre à cette analyse.')
    if (form.analysisDate === '') return setFormError("Indique la date de l'analyse.")
    if (form.periodStart && form.periodEnd && form.periodStart > form.periodEnd) return setFormError('La période analysée commence après sa fin.')
    if (form.html.trim() === '' && form.markdown.trim() === '' && !form.pdf && !form.existingPdf) return setFormError('Colle au moins le code HTML ou le Markdown, ou joins le PDF.')
    if (form.pdf && !/\.pdf$/i.test(form.pdf.name)) return setFormError('Le fichier joint doit être un PDF.')
    setFormError(null)
    saveMutation.mutate(form)
  }

  const analyses = listQuery.data ?? []
  const update = (patch: Partial<FormState>) => setForm((current) => (current ? { ...current, ...patch } : current))

  return (
    <div className="flex flex-col gap-4">
      <Card title={`Historique des analyses — ${label}`}>
        <InfoPanel title="À quoi sert cet historique ?">
          <p>
            {children}{' '}
            <strong>colle le code HTML</strong> de l'analyse, <strong>colle son Markdown</strong> et{' '}
            <strong>joins son PDF</strong>. Chaque analyse est datée et gardée avec la période de données sur laquelle elle
            porte : tu peux relire plus tard ce qui avait été conclu, et le comparer à ce qui s'est passé depuis.
          </p>
        </InfoPanel>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {listQuery.data ? `${analyses.length} analyse(s) enregistrée(s).` : ''}
          </p>
          {!form && <Button onClick={() => { setFormError(null); setForm(emptyForm(startDate, endDate)) }}>Enregistrer une analyse</Button>}
        </div>

        {form && (
          <form
            className="mt-4 flex flex-col gap-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800"
            onSubmit={(e) => { e.preventDefault(); submit() }}
          >
            <h3 className="text-sm font-semibold">{form.id === null ? 'Nouvelle analyse' : 'Modifier l’analyse'}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="sm:col-span-2">
                <span className={fieldLabel}>Titre</span>
                <Input value={form.title} maxLength={255} placeholder="Ex. Analyse complète après les résultats du 3e trimestre" onChange={(e) => update({ title: e.target.value })} />
              </label>
              <label>
                <span className={fieldLabel}>Date de l'analyse</span>
                <Input type="date" value={form.analysisDate} max={todayIso()} onChange={(e) => update({ analysisDate: e.target.value })} />
              </label>
              <label>
                <span className={fieldLabel}>Faite par</span>
                <Input value={form.source} maxLength={150} placeholder="Ex. Claude, ChatGPT, moi-même" onChange={(e) => update({ source: e.target.value })} />
              </label>
              <label>
                <span className={fieldLabel}>Données analysées : du</span>
                <Input type="date" value={form.periodStart} onChange={(e) => update({ periodStart: e.target.value })} />
              </label>
              <label>
                <span className={fieldLabel}>au</span>
                <Input type="date" value={form.periodEnd} onChange={(e) => update({ periodEnd: e.target.value })} />
              </label>
              <label className="sm:col-span-2">
                <span className={fieldLabel}>Conclusion en une ou deux phrases (facultatif)</span>
                <Input value={form.summary} placeholder="Ex. Valorisation tendue, attendre un repli sous 7 500" onChange={(e) => update({ summary: e.target.value })} />
              </label>
            </div>

            <label>
              <span className={fieldLabel}>Code HTML de l'analyse — à coller</span>
              <textarea className={`${textareaClass} font-mono text-xs`} rows={7} spellCheck={false} value={form.html} placeholder="<!DOCTYPE html> …" onChange={(e) => update({ html: e.target.value })} />
            </label>
            <label>
              <span className={fieldLabel}>Markdown de l'analyse — à coller</span>
              <textarea className={`${textareaClass} font-mono text-xs`} rows={7} spellCheck={false} value={form.markdown} placeholder="# Analyse de … " onChange={(e) => update({ markdown: e.target.value })} />
            </label>
            <label>
              <span className={fieldLabel}>PDF de l'analyse — à joindre</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium dark:text-gray-300 dark:file:bg-gray-800 dark:file:text-gray-200"
                onChange={(e) => update({ pdf: e.target.files?.[0] ?? null })}
              />
              {form.existingPdf && (
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                  PDF déjà joint : {form.existingPdf}. {form.pdf ? 'Il sera remplacé par le nouveau fichier.' : 'Choisis un fichier pour le remplacer.'}
                  {form.id !== null && (
                    <button type="button" className="underline hover:text-red-600" disabled={removePdfMutation.isPending} onClick={() => { if (form.id !== null && window.confirm('Retirer le PDF joint à cette analyse ?')) removePdfMutation.mutate(form.id) }}>
                      Retirer ce PDF
                    </button>
                  )}
                </span>
              )}
            </label>

            {formError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{formError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={saveMutation.isPending}>{saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer dans l’historique'}</Button>
              <Button type="button" variant="secondary" disabled={saveMutation.isPending} onClick={() => { setForm(null); setFormError(null) }}>Annuler</Button>
            </div>
          </form>
        )}

        <div className="mt-4">
          {listQuery.isLoading && <LoadingState label="Chargement de l'historique…" />}
          {listQuery.isError && <ErrorState message={errorMessage(listQuery.error)} />}
          {listQuery.data && analyses.length === 0 && !form && (
            <p className="text-sm text-gray-500 dark:text-gray-400">Aucune analyse enregistrée pour {label}. La première apparaîtra ici.</p>
          )}
          {analyses.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800 dark:text-gray-400">
                    <th className="pb-2 pr-3">Date</th>
                    <th className="pb-2 pr-3">Analyse</th>
                    <th className="pb-2 pr-3">Faite par</th>
                    <th className="pb-2 pr-3">Données analysées</th>
                    <th className="pb-2 pr-3">Contenus</th>
                    <th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {analyses.map((a) => (
                    <tr key={a.id} className={`border-b border-gray-100 align-top dark:border-gray-800 ${openId === a.id ? 'bg-gray-50 dark:bg-gray-900/40' : ''}`}>
                      <td className="whitespace-nowrap py-2 pr-3">{a.analysis_date}</td>
                      <td className="py-2 pr-3">
                        <span className="font-medium">{a.title}</span>
                        {a.summary && <span className="block text-xs text-gray-600 dark:text-gray-400">{a.summary}</span>}
                      </td>
                      <td className="py-2 pr-3">{a.source ?? '—'}</td>
                      <td className="whitespace-nowrap py-2 pr-3">{a.period_start || a.period_end ? `${a.period_start ?? '…'} → ${a.period_end ?? '…'}` : '—'}</td>
                      <td className="py-2 pr-3 text-xs">
                        {[a.has_html && `HTML (${sizeText(a.html_size)})`, a.has_markdown && `Markdown (${sizeText(a.markdown_size)})`, a.has_pdf && `PDF (${sizeText(a.pdf_size)})`].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="py-2 text-right">
                        <span className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs">
                          <button type="button" className="underline" onClick={() => setOpenId(openId === a.id ? null : a.id)}>{openId === a.id ? 'Fermer' : 'Consulter'}</button>
                          {a.has_pdf && <button type="button" className="underline" onClick={() => { openPdf(pdfPath(a.id)).catch(reportActionError) }}>Ouvrir le PDF</button>}
                          <button type="button" className="underline" onClick={() => void startEdit(a.id)}>Modifier</button>
                          <button type="button" className="underline hover:text-red-600" disabled={deleteMutation.isPending} onClick={() => { if (window.confirm(`Supprimer définitivement « ${a.title} » de l'historique, avec son PDF ?`)) deleteMutation.mutate(a.id) }}>Supprimer</button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {openId !== null && <AnalysisViewer key={openId} id={openId} fileLabel={fileLabel} />}
    </div>
  )
}

type View = 'html' | 'markdown' | 'code'

/** Consultation d'une analyse : rendu HTML isolé, Markdown mis en forme, ou code source. */
function AnalysisViewer({ id, fileLabel }: { id: number; fileLabel: string }) {
  const query = useQuery({ queryKey: ['external-analysis', id], queryFn: () => callApi<ExternalAnalysis>(ENDPOINT, 'get', { id }) })
  const [view, setView] = useState<View | null>(null)
  const [scripts, setScripts] = useState(false)

  if (query.isLoading) return <Card><LoadingState label="Chargement de l'analyse…" /></Card>
  if (query.isError || !query.data) return <Card><ErrorState message={errorMessage(query.error)} /></Card>
  const analysis = query.data
  const html = analysis.html_content ?? ''
  const markdown = analysis.markdown_content ?? ''
  const current: View = view ?? (html ? 'html' : 'markdown')
  const base = fileBase(fileLabel, analysis)
  const tabClass = (active: boolean) => `rounded-md px-3 py-1.5 text-sm font-medium ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'}`

  return (
    <Card title={`${analysis.title} — ${analysis.analysis_date}`}>
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {analysis.source ? `Faite par ${analysis.source}. ` : ''}
        {analysis.period_start || analysis.period_end ? `Données du ${analysis.period_start ?? '…'} au ${analysis.period_end ?? '…'}. ` : ''}
        Enregistrée le {analysis.created_at.slice(0, 10)}.
      </p>
      {analysis.summary && <p className="mt-1 text-sm">{analysis.summary}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {html && <button type="button" className={tabClass(current === 'html')} onClick={() => setView('html')}>Rendu HTML</button>}
        {markdown && <button type="button" className={tabClass(current === 'markdown')} onClick={() => setView('markdown')}>Markdown</button>}
        {html && <button type="button" className={tabClass(current === 'code')} onClick={() => setView('code')}>Code HTML</button>}
        <span className="ml-auto flex flex-wrap gap-2">
          {html && <Button variant="secondary" onClick={() => triggerDownload(`${base}.html`, html, 'text/html;charset=utf-8')}>Télécharger le HTML</Button>}
          {markdown && <Button variant="secondary" onClick={() => triggerDownload(`${base}.md`, markdown, 'text/markdown;charset=utf-8')}>Télécharger le Markdown</Button>}
          {analysis.has_pdf && <Button variant="secondary" onClick={() => { downloadProtectedFile(pdfPath(analysis.id), analysis.pdf_original_name ?? `${base}.pdf`).catch(reportActionError) }}>Télécharger le PDF</Button>}
        </span>
      </div>

      <div className="mt-3">
        {!html && !markdown && <p className="text-sm text-gray-500 dark:text-gray-400">Cette analyse n'a ni HTML ni Markdown : seul son PDF est joint.</p>}
        {current === 'html' && html && (
          <>
            <label className="mb-2 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
              <input type="checkbox" checked={scripts} onChange={(e) => setScripts(e.target.checked)} />
              Autoriser les scripts de cette page (nécessaire si l'analyse contient des graphiques interactifs)
            </label>
            {/* Page collée par l'utilisateur : toujours isolée de l'application (pas d'accès à la session ni aux données). */}
            <iframe
              key={scripts ? 'scripts' : 'statique'}
              title={`Analyse ${analysis.title}`}
              sandbox={scripts ? 'allow-scripts' : ''}
              srcDoc={html}
              className="h-[75vh] w-full rounded-md border border-gray-200 bg-white dark:border-gray-800"
            />
          </>
        )}
        {current === 'markdown' && markdown && (
          <div className="rounded-md border border-gray-200 p-4 dark:border-gray-800">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{markdown}</ReactMarkdown>
          </div>
        )}
        {current === 'code' && html && (
          <pre className="max-h-[75vh] overflow-auto rounded-md border border-gray-200 bg-gray-50 p-3 text-xs dark:border-gray-800 dark:bg-gray-900"><code>{html}</code></pre>
        )}
      </div>
    </Card>
  )
}
