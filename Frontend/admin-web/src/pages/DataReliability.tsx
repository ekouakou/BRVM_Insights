import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { bulletinFilePath, callApi, reportFilePath } from '../lib/apiClient'
import { downloadCsv } from '../lib/csv'
import { fmt, nf, todayIso } from '../lib/format'
import type { ReliabilityCorrection, ReliabilityField, ReliabilityIssue, ReliabilityScan, ReliabilitySeverity } from '../lib/types'
import { useCompanies } from '../lib/useCompanies'
import { OpenPdfButton } from '../components/FileButtons'
import { QueryState } from '../components/QueryState'
import { Button, Card, ErrorState, InfoPanel, Input, Modal, SearchableSelect, Tabs } from '../components/ui'

const API = 'api_data_reliability.php'
const PAGE_SIZE = 25
/** Limite du serveur pour un envoi groupé. */
const MAX_BATCH = 500

const TABS = [
  { id: 'corriger', label: 'À corriger' },
  { id: 'ecartees', label: 'Alertes écartées' },
  { id: 'journal', label: 'Journal des corrections' },
]

const SEVERITIES: Record<ReliabilitySeverity, { label: string; order: number; className: string }> = {
  erreur: { label: 'Erreur', order: 0, className: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
  alerte: { label: 'À vérifier', order: 1, className: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  info: { label: 'Info', order: 2, className: 'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
}

const LINK_CLASS = 'text-xs font-medium underline underline-offset-2 disabled:opacity-50'

type Value = string | number | null
interface ApplyItem {
  key: string
  fingerprint: string
  values: Record<string, Value>
}
interface ApplyResult {
  applied: number
  errors: { key: string; message: string }[]
}

const show = (value: Value) => (value === null || value === '' ? 'vide' : typeof value === 'number' ? fmt(value) : value)

const proposal = (issue: ReliabilityIssue): ApplyItem => ({
  key: issue.key,
  fingerprint: issue.fingerprint,
  values: Object.fromEntries(issue.fields.map((f) => [f.name, f.suggested])),
})

/** Contrôle de toutes les données, correction guidée et journal annulable. */
export function DataReliability() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const tab = TABS.some((t) => t.id === requested) ? requested! : 'corriger'
  const domain = searchParams.get('domaine') ?? ''

  const scan = useQuery({
    queryKey: ['data-reliability'],
    queryFn: () => callApi<ReliabilityScan>(API, 'scan'),
    meta: { silentError: true },
  })

  function navigate(next: { tab?: string; domaine?: string }) {
    const params = { tab, domaine: domain, ...next }
    setSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v)), { replace: true })
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Fiabilité des données</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Contrôle de toutes les données de l’application : mises à jour, rapports, comptes, documents, cours, calculs, bulletins, entreprises, dividendes,
            indices, facteurs de marché et annonces, avec correction et annulation.
          </p>
        </div>
        <Button variant="secondary" disabled={scan.isFetching} onClick={() => void scan.refetch()}>
          {scan.isFetching ? 'Contrôle en cours…' : 'Relancer le contrôle'}
        </Button>
      </div>

      <QueryState query={scan} title="Contrôle des données" loadingLabel="Contrôle de toutes les données…" />

      {scan.data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {scan.data.domains.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-pressed={domain === d.id}
                onClick={() => navigate({ domaine: domain === d.id ? '' : d.id })}
                className={`rounded-lg border bg-white p-4 text-left dark:bg-gray-950 ${
                  domain === d.id ? 'border-gray-900 dark:border-gray-100' : 'border-gray-200 hover:border-gray-400 dark:border-gray-800 dark:hover:border-gray-600'
                }`}
              >
                <span className="block text-xs text-gray-500 dark:text-gray-400">{d.label}</span>
                <span className="mt-1 block text-xl font-semibold tabular-nums">{d.reliable_percent === null ? '—' : `${fmt(d.reliable_percent, 1)} %`}</span>
                <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">
                  {nf.format(d.faulty)} à revoir sur {nf.format(d.checked)}
                </span>
              </button>
            ))}
          </div>

          <InfoPanel title="Comment utiliser cet écran ?">
            <p>
              Le pourcentage est la part des éléments contrôlés sans erreur ni point à vérifier. Il ne garantit pas que les autres chiffres sont
              exacts : seulement qu'aucun contrôle ne les contredit. Clique sur un domaine pour filtrer.
            </p>
            <p>
              <strong>Confiance haute</strong> : la bonne valeur se déduit d'autres données. <strong>Confiance moyenne</strong> : à comparer au PDF avant
              d'appliquer. Sans proposition, saisis la valeur lue dans le document.
            </p>
            <p>
              Corriger un rapport crée une version « manuel » utilisée par toute l'application, sans modifier l'analyse de l'IA. Toute correction
              s'annule depuis le journal. Une alerte écartée réapparaît si la donnée change.
            </p>
            <p>
              <strong>Mises à jour</strong> : chaque source (cours, bulletins, carnet d’ordres, annonces, facteurs…) doit être récente ; une source en
              retard rend périmé tout ce qui en dépend. <strong>Calculs dérivés</strong> : indicateurs techniques et PER calculés pour chaque séance.
              <strong> Historique des bulletins</strong> : les cours d’avant 2025 qui nourrissent la saisonnalité et les prévisions ; un saut impossible y
              signale souvent une division d’actions à enregistrer.
            </p>
          </InfoPanel>

          <Tabs tabs={TABS} active={tab} onChange={(id) => navigate({ tab: id })} />
          {tab === 'journal' ? (
            <Journal />
          ) : (
            <IssueList key={tab} issues={scan.data.issues.filter((i) => i.ignored === (tab === 'ecartees') && (!domain || i.domain === domain))} ignored={tab === 'ecartees'} />
          )}
        </>
      )}
    </div>
  )
}

function useReliabilityMutations() {
  const queryClient = useQueryClient()
  // Une correction change des chiffres affichés dans toute l'application.
  const refreshAll = () => queryClient.invalidateQueries()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['data-reliability'] })
  return {
    apply: useMutation({
      mutationFn: ({ items, note }: { items: ApplyItem[]; note?: string }) => callApi<ApplyResult>(API, 'apply', { items, note }),
      onSettled: refreshAll,
    }),
    ignore: useMutation({
      mutationFn: ({ issue, note }: { issue: ReliabilityIssue; note: string }) =>
        callApi(API, 'ignore', { items: [{ key: issue.key, fingerprint: issue.fingerprint }], note }),
      onSettled: refresh,
    }),
    restore: useMutation({ mutationFn: (key: string) => callApi(API, 'restore', { key }), onSettled: refresh }),
    process: useMutation({
      mutationFn: async (action: NonNullable<ReliabilityIssue['action']>) => {
        const result = await callApi<{ status?: string; extraction_error?: string | null }>(action.endpoint, action.action, action.params)
        if (result?.status === 'failed') throw new Error(result.extraction_error ?? "Le document n'a pas pu être traité.")
      },
      onSettled: refresh,
    }),
  }
}

interface BatchState {
  total: number
  done: number
  errors: number
}

/** Traite en série les actions (« Extraire le texte », « Extraire PER et rendement »…) d'un groupe entier, un clic au lieu d'un par ligne. */
function useBatchProcess() {
  const queryClient = useQueryClient()
  const [state, setState] = useState<BatchState | null>(null)
  const cancelRef = useRef(false)

  async function run(issues: ReliabilityIssue[]) {
    const targets = issues.filter((i): i is ReliabilityIssue & { action: NonNullable<ReliabilityIssue['action']> } => i.action !== null)
    if (targets.length === 0) return
    cancelRef.current = false
    setState({ total: targets.length, done: 0, errors: 0 })
    let errors = 0
    for (const issue of targets) {
      if (cancelRef.current) break
      try {
        const { action } = issue
        const result = await callApi<{ status?: string; extraction_error?: string | null }>(action.endpoint, action.action, action.params)
        if (result?.status === 'failed') throw new Error(result.extraction_error ?? '')
      } catch {
        errors += 1
      }
      setState((prev) => (prev ? { ...prev, done: prev.done + 1, errors } : prev))
    }
    setState(null)
    void queryClient.invalidateQueries({ queryKey: ['data-reliability'] })
  }

  return { state, run, cancel: () => (cancelRef.current = true) }
}

function IssueList({ issues, ignored }: { issues: ReliabilityIssue[]; ignored: boolean }) {
  const [search, setSearch] = useState('')
  const [severity, setSeverity] = useState<ReliabilitySeverity | ''>('')
  const [autoOnly, setAutoOnly] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [editing, setEditing] = useState<ReliabilityIssue | null>(null)
  const [ignoring, setIgnoring] = useState<ReliabilityIssue | null>(null)
  const [confirming, setConfirming] = useState(false)
  const { apply, ignore, restore, process } = useReliabilityMutations()

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return issues.filter(
      (i) =>
        (!severity || i.severity === severity) &&
        (!autoOnly || i.auto) &&
        (!needle || [i.symbol, i.title, i.detail, i.date, i.report?.title].some((text) => text?.toLowerCase().includes(needle))),
    )
  }, [issues, search, severity, autoOnly])

  const groups = useMemo(() => {
    // Par intitulé : un même contrôle peut avoir plusieurs libellés (« en millions », « en milliers »).
    const byTitle = new Map<string, ReliabilityIssue[]>()
    for (const issue of visible) {
      const id = `${issue.check}|${issue.title}`
      byTitle.set(id, [...(byTitle.get(id) ?? []), issue])
    }
    return [...byTitle.entries()].sort(
      ([, a], [, b]) => SEVERITIES[a[0].severity].order - SEVERITIES[b[0].severity].order || Number(b[0].auto) - Number(a[0].auto) || b.length - a.length,
    )
  }, [visible])

  // Seulement ce qui est encore affiché : rien ne s'applique hors de la vue filtrée.
  const chosen = visible.filter((i) => i.auto && selected.has(i.key)).slice(0, MAX_BATCH)

  function toggle(keys: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      keys.forEach((key) => (on ? next.add(key) : next.delete(key)))
      return next
    })
  }

  function exportCsv() {
    downloadCsv(
      `fiabilite_donnees_${todayIso()}.csv`,
      ['Gravité', 'Contrôle', 'Entreprise', 'Date', 'Détail', 'Rapport', 'Valeurs actuelles', 'Valeurs proposées'],
      visible.map((i) => [
        SEVERITIES[i.severity].label, i.title, i.symbol, i.date, i.detail, i.report?.title,
        i.fields.map((f) => `${f.label} : ${show(f.current)}`).join(' | '),
        i.fields.filter((f) => f.suggested !== null).map((f) => `${f.label} : ${show(f.suggested)}`).join(' | '),
      ]),
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className="w-64">
          <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Rechercher</span>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Symbole, date, titre…" />
        </label>
        <div className="flex gap-1" role="group" aria-label="Gravité">
          {(['', 'erreur', 'alerte', 'info'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={severity === s}
              onClick={() => setSeverity(s)}
              className={`rounded-md border px-3 py-2 text-sm ${
                severity === s
                  ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
                  : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800'
              }`}
            >
              {s ? SEVERITIES[s].label : 'Tout'}
            </button>
          ))}
        </div>
        {!ignored && (
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" checked={autoOnly} onChange={(e) => setAutoOnly(e.target.checked)} />
            Avec correction proposée
          </label>
        )}
        <div className="ml-auto">
          <Button variant="secondary" disabled={visible.length === 0} onClick={exportCsv}>
            Exporter ({nf.format(visible.length)})
          </Button>
        </div>
      </div>

      {chosen.length > 0 && (
        <div className="sticky top-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-900 bg-white px-4 py-3 text-sm shadow-sm dark:border-gray-100 dark:bg-gray-950">
          <span>{nf.format(chosen.length)} correction(s) sélectionnée(s)</span>
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => setSelected(new Set())}>
              Tout décocher
            </Button>
            <Button onClick={() => setConfirming(true)}>Appliquer les corrections</Button>
          </span>
        </div>
      )}

      {apply.data && !confirming && <ApplyReport result={apply.data} issues={issues} />}

      {groups.length === 0 && (
        <Card>
          <p className="text-sm text-gray-500 dark:text-gray-400">{ignored ? 'Aucune alerte écartée.' : 'Aucune alerte pour ces critères.'}</p>
        </Card>
      )}
      {groups.map(([id, group]) => (
        <IssueGroup
          key={id}
          issues={group}
          ignored={ignored}
          selected={selected}
          onToggle={toggle}
          onEdit={setEditing}
          onIgnore={setIgnoring}
          onRestore={(key) => restore.mutate(key)}
          onProcess={(issue) => issue.action && process.mutate(issue.action)}
          busyAction={process.isPending ? (process.variables ?? null) : null}
        />
      ))}

      {editing && <CorrectionModal issue={editing} onClose={() => setEditing(null)} />}
      {ignoring && (
        <IgnoreModal
          issue={ignoring}
          pending={ignore.isPending}
          onClose={() => setIgnoring(null)}
          onConfirm={(note) => ignore.mutate({ issue: ignoring, note }, { onSuccess: () => setIgnoring(null) })}
        />
      )}
      {confirming && (
        <ConfirmModal
          issues={chosen}
          pending={apply.isPending}
          error={apply.error}
          onClose={() => setConfirming(false)}
          onConfirm={() =>
            apply.mutate(
              { items: chosen.map(proposal) },
              {
                onSuccess: () => {
                  setSelected(new Set())
                  setConfirming(false)
                },
              },
            )
          }
        />
      )}
    </div>
  )
}

function ApplyReport({ result, issues }: { result: ApplyResult; issues: ReliabilityIssue[] }) {
  return (
    <div role="status" className="rounded-md border border-gray-300 px-4 py-3 text-sm dark:border-gray-700">
      <p>
        {nf.format(result.applied)} correction(s) appliquée(s)
        {result.errors.length > 0 && `, ${nf.format(result.errors.length)} refusée(s)`}. Elles s'annulent depuis le journal.
      </p>
      {result.errors.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-red-700 dark:text-red-300">
          {result.errors.slice(0, 10).map((e) => {
            const issue = issues.find((i) => i.key === e.key)
            return (
              <li key={e.key}>
                {[issue?.symbol, issue?.title, issue?.date].filter(Boolean).join(' — ')} : {e.message}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function IssueGroup({
  issues,
  ignored,
  selected,
  onToggle,
  onEdit,
  onIgnore,
  onRestore,
  onProcess,
  busyAction,
}: {
  issues: ReliabilityIssue[]
  ignored: boolean
  selected: ReadonlySet<string>
  onToggle: (keys: string[], on: boolean) => void
  onEdit: (issue: ReliabilityIssue) => void
  onIgnore: (issue: ReliabilityIssue) => void
  onRestore: (key: string) => void
  onProcess: (issue: ReliabilityIssue) => void
  busyAction: ReliabilityIssue['action']
}) {
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const { title, severity } = issues[0]
  const autoKeys = ignored ? [] : issues.filter((i) => i.auto).map((i) => i.key)
  const allSelected = autoKeys.length > 0 && autoKeys.every((key) => selected.has(key))
  const batch = useBatchProcess()
  const actionable = ignored ? [] : issues.filter((i) => i.action)

  return (
    <section className="rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex grow basis-72 items-center gap-3 text-left">
          <span aria-hidden="true" className="w-3 text-xs text-gray-400">{open ? '▼' : '▶'}</span>
          <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${SEVERITIES[severity].className}`}>{SEVERITIES[severity].label}</span>
          <span className="text-sm font-medium">{title}</span>
          <span className="text-sm tabular-nums text-gray-500 dark:text-gray-400">{nf.format(issues.length)}</span>
        </button>
        {autoKeys.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
            <input type="checkbox" checked={allSelected} onChange={(e) => onToggle(autoKeys, e.target.checked)} />
            {autoKeys.length > 1 ? `Sélectionner les ${nf.format(autoKeys.length)} corrections proposées` : 'Sélectionner la correction proposée'}
          </label>
        )}
        {actionable.length > 1 &&
          (batch.state ? (
            <span className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              Traitement : {nf.format(batch.state.done)} / {nf.format(batch.state.total)}
              {batch.state.errors > 0 && ` (${nf.format(batch.state.errors)} erreur(s))`}
              <button type="button" className={LINK_CLASS} onClick={batch.cancel}>
                Annuler
              </button>
            </span>
          ) : (
            <button type="button" className={LINK_CLASS} onClick={() => void batch.run(actionable)}>
              Traiter tout ({nf.format(actionable.length)})
            </button>
          ))}
      </div>

      {open && (
        <ul className="divide-y divide-gray-100 border-t border-gray-200 dark:divide-gray-800 dark:border-gray-800">
          {issues.slice(0, limit).map((issue) => (
            <li key={issue.key} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
              <span className="w-4 pt-0.5">
                {!ignored && issue.auto && (
                  <input
                    type="checkbox"
                    aria-label={`Sélectionner ${issue.symbol ?? ''} ${issue.title} ${issue.date ?? ''}`}
                    checked={selected.has(issue.key)}
                    onChange={(e) => onToggle([issue.key], e.target.checked)}
                  />
                )}
              </span>
              <div className="w-24 shrink-0">
                <div className="font-medium">{issue.symbol ?? 'Marché'}</div>
                <div className="text-xs tabular-nums text-gray-500 dark:text-gray-400">{issue.date}</div>
              </div>
              <div className="min-w-60 flex-1">
                {issue.report && !issue.detail.startsWith(issue.report.title) && <div className="font-medium">{issue.report.title}</div>}
                <div className="break-words text-gray-600 dark:text-gray-300">{issue.detail}</div>
                <FieldPreview fields={issue.fields} />
                {issue.confidence && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">Confiance {issue.confidence}</div>}
                {issue.note && <div className="mt-1 text-xs italic text-gray-500 dark:text-gray-400">Note : {issue.note}</div>}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {issue.report && (
                  <OpenPdfButton path={reportFilePath(issue.report.id)} externalUrl={issue.report.file_url} className={LINK_CLASS}>
                    PDF
                  </OpenPdfButton>
                )}
                {issue.documents.map((doc) => (
                  <OpenPdfButton
                    key={`${doc.kind}:${doc.id}`}
                    path={doc.kind === 'bulletin' ? bulletinFilePath(doc.id) : reportFilePath(doc.id)}
                    externalUrl={doc.file_url}
                    className={LINK_CLASS}
                  >
                    {doc.kind === 'bulletin' ? 'Ouvrir le bulletin' : `Ouvrir le n° ${doc.id}`}
                  </OpenPdfButton>
                ))}
                {issue.link && (
                  <Link to={issue.link.to} className={LINK_CLASS}>
                    {issue.link.label}
                  </Link>
                )}
                {ignored ? (
                  <button type="button" className={LINK_CLASS} onClick={() => onRestore(issue.key)}>
                    Rétablir l'alerte
                  </button>
                ) : (
                  <>
                    {issue.action && (
                      <button type="button" className={LINK_CLASS} disabled={busyAction !== null || batch.state !== null} onClick={() => onProcess(issue)}>
                        {busyAction === issue.action ? 'Traitement…' : issue.action.label}
                      </button>
                    )}
                    {isCorrectable(issue) && (
                      <button type="button" className={LINK_CLASS} onClick={() => onEdit(issue)}>
                        Corriger
                      </button>
                    )}
                    <button type="button" className={LINK_CLASS} onClick={() => onIgnore(issue)}>
                      Écarter
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
          {issues.length > limit && (
            <li className="px-4 py-3">
              <button type="button" className={LINK_CLASS} onClick={() => setLimit(limit + 100)}>
                Afficher plus ({nf.format(issues.length - limit)} restantes)
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

/** Des champs à saisir, ou une correction sans saisie (fausse séance, jour férié). */
const isCorrectable = (issue: ReliabilityIssue) => issue.fields.length > 0 || issue.auto || issue.check === 'seance_manquante'

function FieldPreview({ fields }: { fields: ReliabilityField[] }) {
  const shown = fields.filter((f) => f.current !== null || f.suggested !== null)
  if (shown.length === 0) return null
  return (
    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
      {shown.slice(0, 4).map((f) => (
        <li key={f.name}>
          {f.label} : {show(f.current)}
          {f.suggested !== null && <strong> → {show(f.suggested)}</strong>}
        </li>
      ))}
      {shown.length > 4 && <li className="text-gray-500 dark:text-gray-400">et {shown.length - 4} autre(s)</li>}
    </ul>
  )
}

function CorrectionModal({ issue, onClose }: { issue: ReliabilityIssue; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(issue.fields.map((f) => [f.name, String(f.suggested ?? f.current ?? '')])),
  )
  const [note, setNote] = useState('')
  const { apply } = useReliabilityMutations()
  const refused = apply.data?.errors[0]?.message

  function submit() {
    const parsed = issue.fields.map((f): [string, Value] => {
      const text = (values[f.name] ?? '').trim()
      return [f.name, text === '' ? null : f.type === 'number' || f.type === 'company' ? Number(text) : text]
    })
    // Un champ laissé vide alors qu'il l'était déjà n'est pas une correction.
    const changed = parsed.filter(([name, value]) => value !== (issue.fields.find((f) => f.name === name)?.current ?? null))
    apply.mutate(
      { items: [{ key: issue.key, fingerprint: issue.fingerprint, values: Object.fromEntries(changed) }], note },
      { onSuccess: (result) => result.applied > 0 && onClose() },
    )
  }

  return (
    <Modal title={[issue.symbol, issue.title, issue.date].filter(Boolean).join(' — ')} onClose={onClose}>
      <form
        className="flex flex-col gap-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <p className="text-gray-600 dark:text-gray-300">{issue.detail}</p>
        {issue.report && (
          <div className="flex flex-wrap items-center gap-3">
            <span>{issue.report.title}</span>
            <OpenPdfButton path={reportFilePath(issue.report.id)} externalUrl={issue.report.file_url} />
          </div>
        )}
        {issue.fields.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {issue.fields.map((f) => (
              <FieldEditor key={f.name} field={f} value={values[f.name] ?? ''} onChange={(value) => setValues((prev) => ({ ...prev, [f.name]: value }))} />
            ))}
          </div>
        )}
        {issue.domain === 'chiffres' && (
          <p className="text-xs text-gray-500 dark:text-gray-400">Montants en francs, pas en milliers ni en millions. Laisser vide si le chiffre n'est pas publié.</p>
        )}
        <label>
          <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Source ou remarque (facultatif)</span>
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="ex. page 12 du rapport" />
        </label>
        {(apply.error || refused) && <ErrorState message={refused ?? (apply.error as Error).message} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={apply.isPending}>
            {apply.isPending ? 'Enregistrement…' : 'Enregistrer la correction'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function FieldEditor({ field, value, onChange }: { field: ReliabilityField; value: string; onChange: (value: string) => void }) {
  const companies = useCompanies()
  if (field.type === 'company') {
    return (
      <div>
        <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">{field.label}</span>
        <SearchableSelect
          value={value}
          onChange={onChange}
          options={(companies.data ?? []).map((c) => ({ value: String(c.company_id), label: `${c.symbol} — ${c.name}` }))}
        />
      </div>
    )
  }
  const number = Number(value)
  return (
    <label>
      <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">{field.label}</span>
      <Input type={field.type} step={field.type === 'number' ? 'any' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="mt-1 block text-xs tabular-nums text-gray-500 dark:text-gray-400">
        Actuel : {show(field.current)}
        {field.type === 'number' && value !== '' && number !== field.current && ` · Nouveau : ${fmt(number)}`}
      </span>
    </label>
  )
}

function IgnoreModal({ issue, pending, onClose, onConfirm }: { issue: ReliabilityIssue; pending: boolean; onClose: () => void; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState('')
  return (
    <Modal title="Écarter cette alerte" onClose={onClose}>
      <form
        className="flex flex-col gap-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          onConfirm(note)
        }}
      >
        <p className="text-gray-600 dark:text-gray-300">
          La donnée est correcte et ne sera plus signalée, sauf si elle change. {issue.symbol && `${issue.symbol} : `}
          {issue.detail}
        </p>
        <label>
          <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Pourquoi est-elle correcte ? (facultatif)</span>
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="ex. dividende exceptionnel confirmé" />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={pending}>
            Écarter
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function ConfirmModal({
  issues,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  issues: ReliabilityIssue[]
  pending: boolean
  error: Error | null
  onClose: () => void
  onConfirm: () => void
}) {
  const counts = new Map<string, number>()
  issues.forEach((i) => counts.set(i.title, (counts.get(i.title) ?? 0) + 1))
  const uncertain = issues.filter((i) => i.confidence === 'moyenne').length
  return (
    <Modal title={`Appliquer ${nf.format(issues.length)} correction(s) ?`} onClose={onClose}>
      <div className="flex flex-col gap-4 text-sm">
        <ul className="list-disc pl-5">
          {[...counts].map(([title, count]) => (
            <li key={title}>
              {title} : {nf.format(count)}
            </li>
          ))}
        </ul>
        {uncertain > 0 && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            {nf.format(uncertain)} proposition(s) de confiance moyenne : compare-les au PDF avant d'appliquer.
          </p>
        )}
        <p className="text-gray-600 dark:text-gray-300">Les valeurs changent dans toute l'application. Chaque correction s'annule depuis le journal.</p>
        {error && <ErrorState message={error.message} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={pending} onClick={onConfirm}>
            {pending ? 'Application…' : 'Appliquer'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function Journal() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['data-reliability-corrections'],
    queryFn: () => callApi<ReliabilityCorrection[]>(API, 'corrections'),
    meta: { silentError: true },
  })
  const undo = useMutation({ mutationFn: (id: number) => callApi(API, 'undo', { id }), onSettled: () => queryClient.invalidateQueries() })

  return (
    <Card>
      <QueryState query={query} title="Journal" />
      {query.data?.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">Aucune correction pour l'instant.</p>}
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {query.data?.map((c) => (
          <li key={c.id} className="flex flex-wrap items-start gap-3 py-3 text-sm">
            <div className="w-36 shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-400">
              {c.created_at}
              <br />
              {c.username}
            </div>
            <div className={`min-w-60 flex-1 ${c.reverted_at ? 'text-gray-400 dark:text-gray-500' : ''}`}>
              <div className="font-medium">{c.title}</div>
              <ul className="text-xs tabular-nums">
                {c.summary.map((s) => (
                  <li key={s.label}>
                    {s.label} : {show(s.before)} → {show(s.after)}
                  </li>
                ))}
              </ul>
              {c.note && <div className="mt-1 text-xs italic">Note : {c.note}</div>}
            </div>
            {c.reverted_at ? (
              <span className="text-xs text-gray-500 dark:text-gray-400">Annulée le {c.reverted_at}</span>
            ) : (
              <button type="button" className={LINK_CLASS} disabled={undo.isPending} onClick={() => undo.mutate(c.id)}>
                {undo.isPending && undo.variables === c.id ? 'Annulation…' : 'Annuler la correction'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
