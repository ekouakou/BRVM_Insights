import { useEffect, useMemo, useState, type ClipboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, BarChart, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import {
  ACCOUNT_KINDS,
  ACCOUNT_LINES_ENDPOINT,
  ACCOUNT_SECTIONS,
  ACCOUNT_UNITS,
  change,
  emptyRow,
  formatChange,
  formatValue,
  parseAmount,
  parsePastedRows,
  periodGroups,
  previousYear,
  safeHistory,
  yearSeries,
  type AccountGridRow,
  type AccountHistory,
  type AccountLine,
  type AccountProposal,
  type AccountReport,
  type AccountSection,
  type AccountValueKind,
} from '../lib/accountLines'
import { errorMessage, reportActionError } from '../lib/toast'
import { Button, Card, ErrorState, InfoPanel, Input, LoadingState } from './ui'
import { EditIcon, IconButton, TrashIcon } from './icons'

/**
 * Onglet « Comptes comparés » : chaque ligne comptable publiée dans les
 * rapports (période N et même période N-1), gardée en historique et comparée
 * année après année. La saisie se fait à la main, ou à partir d'une lecture
 * du rapport que l'on relit avant d'enregistrer.
 */

const fieldClass =
  'w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm focus:border-gray-900 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:focus:border-gray-300'

const historyKey = (companyId: number) => ['account-lines', companyId]

/** Nombre affiché dans une case de saisie : virgule décimale, sans séparateur. */
const toInput = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))

function LineChart({ line, monthDay }: { line: AccountLine; monthDay: string }) {
  const series = yearSeries(line, monthDay)
  const last = series[series.length - 1]
  const delta = change(line.value_kind, series[series.length - 2], last)
  const data = series.map((point) => ({ ...point, name: String(point.year) }))
  const hasNegative = series.some((point) => point.value < 0)

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-950">
      <p className="truncate text-sm font-medium" title={line.label}>
        {line.label}
      </p>
      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
        {last ? (
          <>
            <span className="text-base font-semibold text-gray-900 dark:text-gray-100">{formatValue(line.value_kind, last.value)}</span> en {last.year}
            {delta !== null && (
              <span className="ml-1.5" title={`Évolution par rapport à ${last.year - 1}`}>
                {delta > 0 ? '▲' : delta < 0 ? '▼' : '='} {formatChange(line.value_kind, delta)}
              </span>
            )}
          </>
        ) : (
          'Aucune valeur pour cette période'
        )}
      </p>
      {data.length > 0 && (
        <div role="img" aria-label={`${line.label} : ${series.map((p) => `${p.year} ${formatValue(line.value_kind, p.value)}`).join(', ')}`}>
          <ResponsiveContainer width="100%" height={130}>
            <BarChart data={data} margin={{ top: 18, right: 4, bottom: 0, left: 4 }} barCategoryGap="25%">
              <XAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'var(--chart-muted)', strokeOpacity: 0.5 }} />
              <YAxis hide domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]} />
              {hasNegative && <ReferenceLine y={0} stroke="var(--chart-muted)" />}
              <Tooltip
                cursor={{ fill: 'var(--chart-muted)', fillOpacity: 0.12 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const point = payload[0].payload as (typeof data)[number]
                  const index = series.findIndex((p) => p.year === point.year)
                  const step = change(line.value_kind, series[index - 1], series[index])
                  return (
                    <div className="rounded-md border border-gray-200 bg-white p-2 text-xs shadow dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100">
                      <div className="font-medium">{point.year}</div>
                      <div>{formatValue(line.value_kind, point.value)}</div>
                      {step !== null && <div>{formatChange(line.value_kind, step)} sur un an</div>}
                      <div className="text-gray-500 dark:text-gray-400">{point.source === 'rapport' ? 'Lu dans un rapport' : 'Saisi à la main'}</div>
                    </div>
                  )
                }}
              />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                {data.map((point, i) => (
                  <Cell key={point.year} fill={i === data.length - 1 ? 'var(--chart-1)' : 'var(--chart-soft)'} fillOpacity={i === data.length - 1 ? 1 : 0.6} />
                ))}
                {data.length <= 6 && (
                  <LabelList
                    dataKey="value"
                    content={(props) => {
                      // Toujours au-dessus de la barre (pour une valeur négative : au-dessus de la ligne du zéro), là où rien d'autre n'est écrit.
                      const x = Number(props.x) + Number(props.width) / 2
                      const top = Math.min(Number(props.y), Number(props.y) + Number(props.height))
                      return (
                        <text x={x} y={top - 4} textAnchor="middle" fontSize={10} fill="currentColor">
                          {formatValue(line.value_kind, Number(props.value))}
                        </text>
                      )
                    }}
                  />
                )}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

/** Une case du tableau : un clic l'ouvre, Entrée l'enregistre, Échap l'abandonne, une case vidée est effacée. */
function ValueCell({ line, date, unit, onSave }: { line: AccountLine; date: string; unit: number; onSave: (value: number | null) => void }) {
  const stored = line.values.find((v) => v.period_end_date === date)
  const factor = line.value_kind === 'montant' ? unit : 1
  const [draft, setDraft] = useState<string | null>(null)

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(stored ? toInput(stored.value / factor) : '')}
        title={stored ? (stored.source === 'rapport' ? 'Lu dans un rapport — cliquer pour corriger' : 'Saisi à la main — cliquer pour corriger') : 'Cliquer pour saisir'}
        className="w-full rounded px-1 py-0.5 text-right tabular-nums hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        {stored ? (
          `${(stored.value / factor).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}${line.value_kind === 'pourcentage' ? ' %' : ''}`
        ) : (
          <span className="text-gray-400">—</span>
        )}
      </button>
    )
  }
  const parsed = draft.trim() === '' ? null : parseAmount(draft)
  const invalid = draft.trim() !== '' && parsed === null
  const commit = () => {
    if (invalid) return
    const next = parsed === null ? null : parsed * factor
    if (next !== (stored?.value ?? null)) onSave(next)
    setDraft(null)
  }
  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setDraft(null)
      }}
      aria-label={`${line.label}, ${date}`}
      aria-invalid={invalid}
      className={`${fieldClass} text-right ${invalid ? 'border-red-500' : ''}`}
    />
  )
}

function LineEditor({ line, onClose, onSaved }: { line: AccountLine; onClose: () => void; onSaved: (merged: boolean) => void }) {
  const [label, setLabel] = useState(line.label)
  const [section, setSection] = useState<AccountSection>(line.section)
  const [kind, setKind] = useState<AccountValueKind>(line.value_kind)
  const save = useMutation({
    mutationFn: () => callApi<{ merged: boolean }>(ACCOUNT_LINES_ENDPOINT, 'line_update', { line_id: line.id, label, section, value_kind: kind }),
    onSuccess: (data) => onSaved(Boolean(data?.merged)),
    onError: reportActionError,
  })
  return (
    <tr className="bg-gray-50 dark:bg-gray-900/60">
      <td colSpan={99} className="px-2 py-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-56 flex-1 text-xs text-gray-600 dark:text-gray-400">
            Libellé
            <input value={label} onChange={(e) => setLabel(e.target.value)} className={fieldClass} />
          </label>
          <label className="text-xs text-gray-600 dark:text-gray-400">
            Rubrique
            <select value={section} onChange={(e) => setSection(e.target.value as AccountSection)} className={fieldClass}>
              {ACCOUNT_SECTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-gray-600 dark:text-gray-400">
            Type de valeur
            <select value={kind} onChange={(e) => setKind(e.target.value as AccountValueKind)} className={fieldClass}>
              {ACCOUNT_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <Button onClick={() => save.mutate()} disabled={save.isPending || label.trim() === ''}>
            Enregistrer
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
        </div>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Si tu donnes à cette ligne le nom d’une autre ligne, les deux historiques sont réunis : utile quand la société change un libellé d’un rapport à l’autre.
        </p>
      </td>
    </tr>
  )
}

interface FormRow {
  label: string
  section: AccountSection
  value_kind: AccountValueKind
  values: string[]
}

const toFormRow = (row: AccountGridRow): FormRow => ({ label: row.label, section: row.section, value_kind: row.value_kind, values: row.values.map(toInput) })
const blankRows = (count: number, periods: number): FormRow[] => Array.from({ length: count }, () => toFormRow(emptyRow(periods)))

/** Grille de saisie : les colonnes sont des fins de période, les lignes des lignes comptables. */
function EntryForm({ companyId, knownLabels, onClose, onSaved }: { companyId: number; knownLabels: string[]; onClose: () => void; onSaved: (message: string) => void }) {
  const [periods, setPeriods] = useState<string[]>(['', ''])
  const [unit, setUnit] = useState(1_000_000)
  const [rows, setRows] = useState<FormRow[]>(() => blankRows(6, 2))
  const [reportId, setReportId] = useState('')
  const [sourceReportId, setSourceReportId] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const reportsQuery = useQuery({
    queryKey: ['account-lines-reports', companyId],
    queryFn: () => callApi<AccountReport[]>(ACCOUNT_LINES_ENDPOINT, 'reports', { company_id: companyId }),
  })
  const reports = Array.isArray(reportsQuery.data) ? reportsQuery.data : []

  const extract = useMutation({
    mutationFn: () => callApi<AccountProposal>(ACCOUNT_LINES_ENDPOINT, 'extract', { report_id: Number(reportId) }),
    onSuccess: (proposal) => {
      const found = Array.isArray(proposal?.rows) ? proposal.rows : []
      if (found.length === 0 || !Array.isArray(proposal?.periods) || proposal.periods.length === 0) {
        setNotice('Aucun tableau « période N / période N-1 » n’a pu être lu dans ce rapport (rapport scanné ou mise en page inhabituelle). Saisis les lignes à la main, ou colle le tableau dans la première case.')
        return
      }
      setPeriods(proposal.periods)
      setRows(found.map(toFormRow))
      if (proposal.unit_multiplier) setUnit(proposal.unit_multiplier)
      setSourceReportId(Number(reportId))
      setNotice(
        `${found.length} lignes lues. Relis chaque chiffre avec le rapport avant d’enregistrer : la lecture est automatique et peut se tromper de colonne.` +
          (proposal.unit_multiplier ? '' : ' L’unité n’a pas été trouvée : choisis-la.') +
          (proposal.conflicts > 0 ? ` ${proposal.conflicts} ligne(s) apparaissent deux fois dans le rapport avec des valeurs différentes : la première a été gardée.` : ''),
      )
    },
    onError: (error) => setNotice(errorMessage(error)),
  })

  const setPeriod = (index: number, value: string) =>
    setPeriods((current) => {
      const next = current.map((p, i) => (i === index ? value : p))
      // La colonne suivante est, le plus souvent, la même période un an plus tôt.
      if (index === 0 && value && next[1] === '') next[1] = previousYear(value)
      return next
    })
  const addPeriod = () => {
    setPeriods((current) => [...current, ''])
    setRows((current) => current.map((row) => ({ ...row, values: [...row.values, ''] })))
  }
  const removePeriod = (index: number) => {
    setPeriods((current) => current.filter((_, i) => i !== index))
    setRows((current) => current.map((row) => ({ ...row, values: row.values.filter((_, i) => i !== index) })))
  }
  const patchRow = (index: number, patch: Partial<FormRow>) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const onPasteLabel = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text')
    if (!/\n|\t/.test(text)) return
    const pasted = parsePastedRows(text, periods.length)
    if (pasted.length === 0) return
    event.preventDefault()
    setRows((current) => [...current.slice(0, index), ...pasted.map(toFormRow), ...current.slice(index + 1)])
    setNotice(`${pasted.length} lignes collées. Vérifie que chaque valeur est dans la bonne colonne.`)
  }

  const invalidCell = (text: string) => text.trim() !== '' && parseAmount(text) === null
  const filledRows = rows.filter((row) => row.label.trim() !== '' && row.values.some((v) => v.trim() !== ''))
  const problems: string[] = []
  if (periods.some((p) => p === '')) problems.push('Indique la date de fin de chaque colonne (ou retire les colonnes vides).')
  else if (new Set(periods).size !== periods.length) problems.push('Deux colonnes portent la même date.')
  if (rows.some((row) => row.values.some(invalidCell))) problems.push('Certaines cases ne sont pas des nombres (encadrées en rouge).')
  if (filledRows.length === 0) problems.push('Saisis au moins une ligne avec un libellé et un chiffre.')

  const save = useMutation({
    mutationFn: () =>
      callApi<{ lines: number; created: number; values: number }>(ACCOUNT_LINES_ENDPOINT, 'save_table', {
        company_id: companyId,
        unit_multiplier: unit,
        periods,
        rows: filledRows.map((row) => ({ label: row.label, section: row.section, value_kind: row.value_kind, values: row.values.map((v) => (v.trim() === '' ? null : parseAmount(v))) })),
        source_report_id: sourceReportId,
      }),
    onSuccess: (data) => onSaved(`${data?.lines ?? 0} lignes enregistrées (${data?.created ?? 0} nouvelles), ${data?.values ?? 0} valeurs.`),
    onError: reportActionError,
  })

  return (
    <Card title="Ajouter des chiffres">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-64 flex-1 text-xs text-gray-600 dark:text-gray-400">
            Partir d’un rapport (facultatif)
            <select
              value={reportId}
              onChange={(e) => {
                setReportId(e.target.value)
                setSourceReportId(null)
              }}
              className={fieldClass}
            >
              <option value="">Saisie à la main, sans rapport</option>
              {reports.map((report) => (
                <option key={report.id} value={report.id}>
                  {report.publish_date ?? '—'} · {report.title}
                  {report.saved_lines > 0 ? ` (déjà ${report.saved_lines} lignes)` : ''}
                </option>
              ))}
            </select>
          </label>
          <Button variant="secondary" onClick={() => extract.mutate()} disabled={reportId === '' || extract.isPending}>
            {extract.isPending ? 'Lecture…' : 'Lire les tableaux du rapport'}
          </Button>
          <label className="text-xs text-gray-600 dark:text-gray-400">
            Unité des montants saisis
            <select value={unit} onChange={(e) => setUnit(Number(e.target.value))} className={fieldClass}>
              {ACCOUNT_UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {notice && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{notice}</p>}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-600 dark:text-gray-400">
                <th className="px-1 pb-1 font-medium">Ligne comptable</th>
                <th className="px-1 pb-1 font-medium">Rubrique</th>
                <th className="px-1 pb-1 font-medium">Type</th>
                {periods.map((period, i) => (
                  <th key={i} className="px-1 pb-1 font-medium">
                    <div className="flex items-center gap-1">
                      <input type="date" value={period} onChange={(e) => setPeriod(i, e.target.value)} aria-label={`Fin de la période, colonne ${i + 1}`} className={fieldClass} />
                      {periods.length > 1 && (
                        <IconButton title="Retirer cette colonne" tone="danger" onClick={() => removePeriod(i)}>
                          <TrashIcon />
                        </IconButton>
                      )}
                    </div>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  <td className="p-1">
                    <input
                      value={row.label}
                      list="account-line-labels"
                      placeholder="ex. Produit Net Bancaire"
                      onChange={(e) => patchRow(r, { label: e.target.value })}
                      onPaste={(e) => onPasteLabel(r, e)}
                      aria-label={`Libellé, ligne ${r + 1}`}
                      className={`${fieldClass} min-w-52`}
                    />
                  </td>
                  <td className="p-1">
                    <select value={row.section} onChange={(e) => patchRow(r, { section: e.target.value as AccountSection })} aria-label={`Rubrique, ligne ${r + 1}`} className={fieldClass}>
                      {ACCOUNT_SECTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-1">
                    <select value={row.value_kind} onChange={(e) => patchRow(r, { value_kind: e.target.value as AccountValueKind })} aria-label={`Type, ligne ${r + 1}`} className={fieldClass}>
                      {ACCOUNT_KINDS.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  {periods.map((_, c) => (
                    <td key={c} className="p-1">
                      <input
                        value={row.values[c] ?? ''}
                        inputMode="decimal"
                        onChange={(e) => patchRow(r, { values: row.values.map((v, i) => (i === c ? e.target.value : v)) })}
                        aria-label={`Valeur, ligne ${r + 1}, colonne ${c + 1}`}
                        aria-invalid={invalidCell(row.values[c] ?? '')}
                        className={`${fieldClass} min-w-28 text-right ${invalidCell(row.values[c] ?? '') ? 'border-red-500' : ''}`}
                      />
                    </td>
                  ))}
                  <td className="p-1">
                    <IconButton title="Retirer cette ligne" tone="danger" onClick={() => setRows((current) => (current.length > 1 ? current.filter((_, i) => i !== r) : blankRows(1, periods.length)))}>
                      <TrashIcon />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="account-line-labels">
            {knownLabels.map((label) => (
              <option key={label} value={label} />
            ))}
          </datalist>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setRows((current) => [...current, ...blankRows(1, periods.length)])}>
            + Ligne
          </Button>
          <Button variant="secondary" onClick={addPeriod} disabled={periods.length >= 12}>
            + Colonne (autre période)
          </Button>
          <span className="flex-1" />
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
          <Button onClick={() => save.mutate()} disabled={problems.length > 0 || save.isPending}>
            {save.isPending ? 'Enregistrement…' : `Enregistrer ${filledRows.length} ligne${filledRows.length > 1 ? 's' : ''}`}
          </Button>
        </div>
        {problems.length > 0 && <p className="text-xs text-gray-600 dark:text-gray-400">{problems.join(' ')}</p>}
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Astuce : copie un tableau entier depuis un tableur ou un PDF et colle-le dans une case « Ligne comptable » : les lignes se remplissent d’un coup. Une ligne
          qui porte le même libellé qu’une ligne déjà enregistrée complète son historique ; une valeur déjà présente à la même date est remplacée.
        </p>
      </div>
    </Card>
  )
}

export function CompanyAccountLines({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: historyKey(companyId),
    queryFn: () => callApi<AccountHistory>(ACCOUNT_LINES_ENDPOINT, 'history', { company_id: companyId }),
  })
  const history = useMemo(() => safeHistory(query.data), [query.data])
  const groups = useMemo(() => periodGroups(history.periods), [history.periods])

  const [monthDay, setMonthDay] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [entryOpen, setEntryOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [tableUnit, setTableUnit] = useState(1_000_000)
  const [message, setMessage] = useState<string | null>(null)

  // Changer de société remet l'écran à zéro : la période choisie n'existe pas forcément chez l'autre.
  useEffect(() => {
    setMonthDay(null)
    setEntryOpen(false)
    setEditingId(null)
    setMessage(null)
    setSearch('')
  }, [companyId])

  const group = groups.find((g) => g.monthDay === monthDay) ?? groups[0]
  const refresh = () => queryClient.invalidateQueries({ queryKey: historyKey(companyId) })

  const saveValue = useMutation({
    mutationFn: (input: { line_id: number; period_end_date: string; value: number | null }) => callApi(ACCOUNT_LINES_ENDPOINT, 'value_save', input),
    onSuccess: refresh,
    onError: reportActionError,
  })
  const deleteLine = useMutation({
    mutationFn: (lineId: number) => callApi(ACCOUNT_LINES_ENDPOINT, 'line_delete', { line_id: lineId }),
    onSuccess: refresh,
    onError: reportActionError,
  })

  const needle = search.trim().toLowerCase()
  const visible = history.lines.filter((line) => needle === '' || line.label.toLowerCase().includes(needle))
  const sections = ACCOUNT_SECTIONS.map((section) => ({ ...section, lines: visible.filter((line) => line.section === section.id) })).filter((s) => s.lines.length > 0)

  if (query.isLoading) return <LoadingState label="Chargement des comptes…" />
  if (query.isError) return <ErrorState message={errorMessage(query.error)} />

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel title="À quoi sert cet onglet ?">
        <p>
          Chaque rapport donne ses chiffres pour la période en cours et pour la même période un an plus tôt. Ici, toutes ces lignes sont gardées et mises côte à côte,
          année après année : tu vois d’un coup d’œil si le produit net bancaire, les dépôts ou les créances en souffrance montent ou baissent.
        </p>
        <p className="mt-2">
          On ne compare que des périodes de même fin : septembre avec septembre, décembre avec décembre. Les montants sont affichés en milliards (Md), millions (M) ou
          milliers (k) de FCFA. Pour un ratio, l’évolution est donnée en points (pt), pas en pourcentage.
        </p>
      </InfoPanel>

      <div className="flex flex-wrap items-center gap-2">
        {!entryOpen && <Button onClick={() => setEntryOpen(true)}>Ajouter des chiffres</Button>}
        {message && <span className="text-sm text-gray-600 dark:text-gray-400">{message}</span>}
      </div>

      {entryOpen && (
        <EntryForm
          companyId={companyId}
          knownLabels={history.lines.map((line) => line.label)}
          onClose={() => setEntryOpen(false)}
          onSaved={(text) => {
            setMessage(text)
            setEntryOpen(false)
            refresh()
            queryClient.invalidateQueries({ queryKey: ['account-lines-reports', companyId] })
          }}
        />
      )}

      {history.lines.length === 0 || !group ? (
        !entryOpen && (
          <Card>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Aucune ligne enregistrée pour cette société. Clique sur « Ajouter des chiffres » : tu peux saisir un tableau à la main, le coller, ou partir d’un rapport
              déjà téléchargé.
            </p>
          </Card>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Période comparée">
              {groups.map((g) => (
                <button
                  key={g.monthDay}
                  type="button"
                  aria-pressed={g.monthDay === group.monthDay}
                  onClick={() => setMonthDay(g.monthDay)}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    g.monthDay === group.monthDay
                      ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
                      : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
                  }`}
                >
                  {g.label} · {g.years.length} année{g.years.length > 1 ? 's' : ''}
                </button>
              ))}
            </div>
            <div className="ml-auto w-56">
              <Input type="search" placeholder="Chercher une ligne…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Chercher une ligne" />
            </div>
          </div>

          {group.years.length < 2 && (
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Une seule année est connue pour cette période : ajoute le rapport d’une autre année pour voir la comparaison.
            </p>
          )}

          {sections.map((section) => {
            const charted = section.lines.filter((line) => yearSeries(line, group.monthDay).length > 0)
            if (charted.length === 0) return null
            return (
              <section key={section.id}>
                <h3 className="mb-2 text-sm font-semibold">{section.label}</h3>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {charted.map((line) => (
                    <LineChart key={line.id} line={line} monthDay={group.monthDay} />
                  ))}
                </div>
              </section>
            )
          })}

          <Card title={`Tableau — ${group.label.toLowerCase()}`}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
              <label className="flex items-center gap-1.5">
                Montants en
                <select value={tableUnit} onChange={(e) => setTableUnit(Number(e.target.value))} className={`${fieldClass} w-auto`}>
                  {ACCOUNT_UNITS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.label.toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
              <span>Clique sur une case pour la corriger ou la remplir ; vide-la pour l’effacer.</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
                    <th className="px-2 py-1.5 font-medium">Ligne</th>
                    {group.years.map((year) => (
                      <th key={year} className="px-2 py-1.5 text-right font-medium">
                        {year}
                      </th>
                    ))}
                    <th className="px-2 py-1.5 text-right font-medium">Évolution</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sections.map((section) => (
                    <SectionRows
                      key={section.id}
                      label={section.label}
                      lines={section.lines}
                      years={group.years}
                      monthDay={group.monthDay}
                      unit={tableUnit}
                      editingId={editingId}
                      onEdit={setEditingId}
                      onSaveValue={(line, date, value) => saveValue.mutate({ line_id: line.id, period_end_date: date, value })}
                      onDelete={(line) => {
                        if (window.confirm(`Supprimer la ligne « ${line.label} » et tout son historique (${line.values.length} valeurs) ?`)) deleteLine.mutate(line.id)
                      }}
                      onLineSaved={(merged) => {
                        setEditingId(null)
                        setMessage(merged ? 'Les deux lignes ont été réunies.' : 'Ligne modifiée.')
                        refresh()
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

function SectionRows({
  label,
  lines,
  years,
  monthDay,
  unit,
  editingId,
  onEdit,
  onSaveValue,
  onDelete,
  onLineSaved,
}: {
  label: string
  lines: AccountLine[]
  years: number[]
  monthDay: string
  unit: number
  editingId: number | null
  onEdit: (id: number | null) => void
  onSaveValue: (line: AccountLine, date: string, value: number | null) => void
  onDelete: (line: AccountLine) => void
  onLineSaved: (merged: boolean) => void
}) {
  return (
    <>
      <tr>
        <th colSpan={99} scope="colgroup" className="px-2 pb-1 pt-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {label}
        </th>
      </tr>
      {lines.map((line) => {
        const series = yearSeries(line, monthDay)
        const delta = change(line.value_kind, series[series.length - 2], series[series.length - 1])
        return editingId === line.id ? (
          <LineEditor key={line.id} line={line} onClose={() => onEdit(null)} onSaved={onLineSaved} />
        ) : (
          <tr key={line.id} className="border-b border-gray-100 dark:border-gray-900">
            <th scope="row" className="px-2 py-1 text-left font-normal">
              {line.label}
            </th>
            {years.map((year) => (
              <td key={year} className="px-1 py-0.5">
                <ValueCell line={line} date={`${year}-${monthDay}`} unit={unit} onSave={(value) => onSaveValue(line, `${year}-${monthDay}`, value)} />
              </td>
            ))}
            <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-gray-700 dark:text-gray-300">{formatChange(line.value_kind, delta)}</td>
            <td className="whitespace-nowrap px-1 py-0.5 text-right">
              <IconButton title="Renommer, changer de rubrique ou réunir avec une autre ligne" onClick={() => onEdit(line.id)}>
                <EditIcon />
              </IconButton>
              <IconButton title="Supprimer la ligne" tone="danger" onClick={() => onDelete(line)}>
                <TrashIcon />
              </IconButton>
            </td>
          </tr>
        )
      })}
    </>
  )
}
