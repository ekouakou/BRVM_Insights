import { useEffect, useId, useMemo, useState, type ClipboardEvent, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, BarChart, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { callApi } from '../lib/apiClient'
import {
  ACCOUNT_KINDS,
  ACCOUNT_LINES_ENDPOINT,
  ACCOUNT_SECTIONS,
  ACCOUNT_UNITS,
  SOURCE_LABELS,
  change,
  emptyRow,
  formatChange,
  formatValue,
  isBorrowed,
  parseAmount,
  parsePastedRows,
  periodGroups,
  periodLabel,
  periodReports,
  previousYear,
  reportOf,
  safeHistory,
  shortReportTitle,
  yearSeries,
  type AccountGridRow,
  type AccountHistory,
  type AccountLine,
  type AccountProposal,
  type AccountReport,
  type AccountSection,
  type AccountValueKind,
  type PeriodReport,
} from '../lib/accountLines'
import { HIGHLIGHT_TONES as TONES, formulaOf, highlightsOf, isImportant, normOf, trendOf, withRatios, type Highlight, type Highlights } from '../lib/accountRatios'
import { errorMessage, reportActionError } from '../lib/toast'
import { Button, Card, ErrorState, InfoPanel, Input, LoadingState, Modal } from './ui'
import { HighlightList } from './HighlightList'
import { ReportContent } from './ReportContent'
import { CloseIcon, EditIcon, IconButton, TrashIcon } from './icons'

/**
 * Vue « Comparaison N / N-1 » de l'onglet Fondamentaux : chaque ligne
 * comptable publiée dans les rapports, comparée année après année. Les
 * chiffres déjà connus des Fondamentaux y sont repris par le serveur ; une
 * ligne saisie ici reste prioritaire. La saisie se fait à la main, ou à partir d'une lecture
 * du rapport que l'on relit avant d'enregistrer.
 */

const fieldClass =
  'w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm focus:border-gray-900 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:focus:border-gray-300'

const historyKey = (companyId: number) => ['account-lines', companyId]

/** Nombre affiché dans une case de saisie : virgule décimale, sans séparateur. */
const toInput = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))

/** De quoi nommer et ouvrir le rapport d'un chiffre. */
interface ReportLinks {
  forPeriod: (date: string) => PeriodReport[]
  title: (id: number | null) => string | null
  open: (id: number) => void
}

const QUARTER_LABELS: Record<string, string> = {
  '03-31': 'T1',
  '06-30': 'S1',
  '09-30': 'T3',
  '12-31': 'Annuel',
}

/** Sélectionne la période la plus récente dont la clôture précède ou égale la date du jour (MM-DD). */
function defaultMonthDayForToday(groups: { monthDay: string }[]): string | null {
  if (groups.length === 0) return null
  const now = new Date()
  const todayMmDd = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const pastOrToday = groups.filter((g) => g.monthDay <= todayMmDd)
  if (pastOrToday.length > 0) return pastOrToday[pastOrToday.length - 1].monthDay
  // En début d'année (avant le 31 mars), on revient à la dernière clôture disponible (souvent 31 décembre).
  return groups[groups.length - 1].monthDay
}

const HIDDEN_CHARTS_KEY = 'brvm_hidden_account_charts'
const DEFAULT_VISIBLE_CHARTS = 3

/** Par défaut, ne garde que les 3 graphiques les plus importants d'une section. */
function defaultHiddenForSection(charted: AccountLine[]): string[] {
  if (charted.length <= DEFAULT_VISIBLE_CHARTS) return []
  const ranked = [...charted].sort((a, b) => Number(isImportant(b)) - Number(isImportant(a)))
  const keep = new Set(ranked.slice(0, DEFAULT_VISIBLE_CHARTS).map((line) => line.label))
  return charted.filter((line) => !keep.has(line.label)).map((line) => line.label)
}

function readHiddenCharts(companyId: number): string[] | null {
  try {
    const raw = window.localStorage.getItem(`${HIDDEN_CHARTS_KEY}:${companyId}`)
    if (raw === null) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : null
  } catch {
    return null
  }
}

function writeHiddenCharts(companyId: number, labels: string[] | null) {
  try {
    const key = `${HIDDEN_CHARTS_KEY}:${companyId}`
    if (labels === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(labels))
  } catch {
    // Stockage local indisponible (navigation privée, quota) : le masquage reste actif pour la session.
  }
}

function LineChart({
  line,
  monthDay,
  years,
  unit,
  reports,
  onSave,
  onHide,
}: {
  line: AccountLine
  monthDay: string
  years: number[]
  unit: number
  reports: ReportLinks
  onSave: SaveValues
  onHide?: () => void
}) {
  /** Date dont la case est ouverte en premier ; null : le graphique est affiché. */
  const [editing, setEditing] = useState<string | null>(null)
  const series = yearSeries(line, monthDay)
  const last = series[series.length - 1]
  const delta = change(line.value_kind, series[series.length - 2], last)
  const data = series.map((point) => ({ ...point, name: String(point.year) }))
  const hasNegative = series.some((point) => point.value < 0)

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-950">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium" title={line.label}>
          {line.label}
        </p>
        <div className="flex shrink-0 items-center gap-0.5">
          {editing === null && last && !isComputed(line) && (
            <IconButton title={`Modifier les valeurs : ${line.label}`} onClick={() => setEditing(`${last.year}-${monthDay}`)}>
              <EditIcon />
            </IconButton>
          )}
          {editing === null && onHide && (
            <IconButton title={`Masquer le graphique : ${line.label}`} onClick={onHide}>
              <CloseIcon />
            </IconButton>
          )}
        </div>
      </div>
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
      {editing !== null && (
        <ChartValuesForm line={line} dates={years.map((year) => `${year}-${monthDay}`)} unit={unit} focusDate={editing} reports={reports} onSave={onSave} onClose={() => setEditing(null)} />
      )}
      {editing === null && data.length > 0 && (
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
                      <div className="text-gray-500 dark:text-gray-400">{point.source === 'calcul' ? `Calculé : ${formulaOf(line)}` : `${SOURCE_LABELS[point.source]} · clic pour modifier`}</div>
                      {reports.title(reportOf(storedAt(line, `${point.year}-${monthDay}`))) && (
                        <div className="max-w-60 text-gray-500 dark:text-gray-400">{reports.title(reportOf(storedAt(line, `${point.year}-${monthDay}`)))}</div>
                      )}
                    </div>
                  )
                }}
              />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} cursor={isComputed(line) ? undefined : 'pointer'} onClick={(_, index) => !isComputed(line) && setEditing(`${series[index].year}-${monthDay}`)}>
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

interface ValueChange {
  period_end_date: string
  /** null efface la valeur saisie ici, et rend celle de « Synthèse et ratios » s'il y en a une. */
  value: number | null
}
type SaveValues = (line: AccountLine, changes: ValueChange[]) => Promise<void>

/** Une ligne dont tout est calculé : rien à modifier, elle suit les lignes d'où elle vient. */
const isComputed = (line: AccountLine) => isBorrowed(line) && line.values.every((v) => v.source === 'calcul')
const storedAt = (line: AccountLine, date: string) => line.values.find((v) => v.period_end_date === date)
const factorOf = (line: AccountLine, unit: number) => (line.value_kind === 'montant' ? unit : 1)
const draftOf = (line: AccountLine, date: string, unit: number) => {
  const stored = storedAt(line, date)
  return stored ? toInput(Number((stored.value / factorOf(line, unit)).toFixed(6))) : ''
}
const isInvalid = (draft: string) => draft.trim() !== '' && parseAmount(draft) === null

/** Ce qu'il faut enregistrer pour une case, ou null si rien n'a changé. */
function changeOf(line: AccountLine, date: string, unit: number, draft: string): ValueChange | null {
  if (isInvalid(draft) || draft.trim() === draftOf(line, date, unit)) return null
  const parsed = draft.trim() === '' ? null : parseAmount(draft)
  // Une valeur reprise n'est pas enregistrée ici : la vider n'effacerait rien.
  if (parsed === null && storedAt(line, date)?.source === 'fondamentaux') return null
  return { period_end_date: date, value: parsed === null ? null : parsed * factorOf(line, unit) }
}

/** Une case du tableau : un clic l'ouvre, Entrée l'enregistre, Échap l'abandonne, une case vidée est effacée. */
function ValueCell({ line, date, unit, reports, onSave }: { line: AccountLine; date: string; unit: number; reports: ReportLinks; onSave: SaveValues }) {
  const stored = storedAt(line, date)
  const report = reports.title(reportOf(stored))
  const [draft, setDraft] = useState<string | null>(null)

  // Un chiffre calculé se corrige à sa source.
  if (stored?.source === 'calcul' || (!stored && isComputed(line))) {
    return (
      <span className="block px-1 py-0.5 text-right tabular-nums" title={`Calculé : ${formulaOf(line)}. Pour le changer, corrige les lignes d’où il vient.`}>
        {stored ? (stored.value / factorOf(line, unit)).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + (line.value_kind === 'pourcentage' ? ' %' : '') : <span className="text-gray-400">—</span>}
      </span>
    )
  }
  if (draft === null) {
    const replaced = stored?.replaces !== undefined
    return (
      <button
        type="button"
        onClick={() => setDraft(draftOf(line, date, unit))}
        title={
          (!stored
            ? 'Cliquer pour saisir'
            : replaced
              ? `Remplace ${formatValue(line.value_kind, stored.replaces)} de « Synthèse et ratios » — vider la case pour y revenir`
              : `${SOURCE_LABELS[stored.source]} — cliquer pour modifier`) + (report ? `\nRapport : ${report}` : '')
        }
        className="w-full rounded px-1 py-0.5 text-right tabular-nums hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        {stored ? (
          <>
            {(stored.value / factorOf(line, unit)).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}
            {line.value_kind === 'pourcentage' && ' %'}
            {replaced && '*'}
          </>
        ) : (
          <span className="text-gray-400">—</span>
        )}
      </button>
    )
  }
  const commit = () => {
    if (isInvalid(draft)) return
    const next = changeOf(line, date, unit, draft)
    if (next) onSave(line, [next]).catch(() => {})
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
      aria-invalid={isInvalid(draft)}
      className={`${fieldClass} text-right ${isInvalid(draft) ? 'border-red-500' : ''}`}
    />
  )
}

const EARLIEST_YEAR = 1990

/** Ajoute, au-dessus des années affichées, l'année d'avant. */
function AddYearButton({ dates, onAdd }: { dates: string[]; onAdd: (date: string) => void }) {
  const date = previousYear(dates[0])
  if (Number(date.slice(0, 4)) < EARLIEST_YEAR) return null
  return (
    <button type="button" onClick={() => onAdd(date)} className="self-start text-xs font-medium underline underline-offset-2">
      + Ajouter l’année {date.slice(0, 4)}
    </button>
  )
}

/** Les valeurs d'un graphique, une case par année, à la place des barres. */
function ChartValuesForm({
  line,
  dates: shownDates,
  unit,
  focusDate,
  reports,
  onSave,
  onClose,
}: {
  line: AccountLine
  dates: string[]
  unit: number
  focusDate: string
  reports: ReportLinks
  onSave: SaveValues
  onClose: () => void
}) {
  const [dates, setDates] = useState(shownDates)
  const [focused, setFocused] = useState(focusDate)
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(shownDates.map((date) => [date, draftOf(line, date, unit)])))
  const [saving, setSaving] = useState(false)
  const fieldId = useId()
  const invalid = dates.some((date) => isInvalid(drafts[date]))
  const unitLabel = line.value_kind === 'montant' ? ACCOUNT_UNITS.find((u) => u.value === unit)?.label : line.value_kind === 'pourcentage' ? 'En %' : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const changes = dates.map((date) => changeOf(line, date, unit, drafts[date])).filter((c) => c !== null)
    if (changes.length === 0) return onClose()
    setSaving(true)
    try {
      await onSave(line, changes)
      onClose()
    } catch {
      // L'erreur est déjà affichée ; les chiffres tapés restent là pour réessayer.
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && onClose()} aria-label={`Modifier ${line.label}`} className="mt-2 flex flex-col gap-2">
      {unitLabel && <p className="text-xs text-gray-600 dark:text-gray-400">{unitLabel}</p>}
      <AddYearButton
        dates={dates}
        onAdd={(date) => {
          setDates((current) => [date, ...current])
          setDrafts((current) => ({ ...current, [date]: draftOf(line, date, unit) }))
          setFocused(date)
        }}
      />
      {dates.map((date) => {
        const replaces = storedAt(line, date)?.replaces
        const reportId = reportOf(storedAt(line, date)) ?? reports.forPeriod(date)[0]?.report.id ?? null
        return (
          <div key={date} className="grid grid-cols-[3rem_1fr] items-center gap-x-2 text-xs text-gray-600 dark:text-gray-400">
            <label htmlFor={`${fieldId}-${date}`}>{date.slice(0, 4)}</label>
            <input
              id={`${fieldId}-${date}`}
              autoFocus={date === focused}
              inputMode="decimal"
              value={drafts[date]}
              onChange={(e) => setDrafts((current) => ({ ...current, [date]: e.target.value }))}
              aria-invalid={isInvalid(drafts[date])}
              className={`${fieldClass} text-right ${isInvalid(drafts[date]) ? 'border-red-500' : ''}`}
            />
            {(reportId !== null || replaces !== undefined) && (
              <span className="col-start-2 mt-0.5 flex flex-wrap justify-between gap-x-2">
                {reportId !== null && (
                  <button type="button" onClick={() => reports.open(reportId)} title={reports.title(reportId) ?? undefined} className="underline underline-offset-2">
                    Voir le rapport
                  </button>
                )}
                {replaces !== undefined && <span className="ml-auto">Synthèse : {formatValue(line.value_kind, replaces)}</span>}
              </span>
            )}
          </div>
        )
      })}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Annuler
        </Button>
        <Button type="submit" disabled={invalid || saving}>
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </Button>
      </div>
    </form>
  )
}

/** Une nouvelle ligne comptable, saisie sur place avec les années déjà affichées. */
function NewLineCard({
  section: initialSection,
  years,
  monthDay,
  unit: initialUnit,
  companyId,
  onSaved,
}: {
  section: AccountSection
  years: number[]
  monthDay: string
  unit: number
  companyId: number
  onSaved: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [section, setSection] = useState(initialSection)
  const [kind, setKind] = useState<AccountValueKind>(initialSection === 'ratios' ? 'pourcentage' : 'montant')
  const [unit, setUnit] = useState(initialUnit)
  const [dates, setDates] = useState<string[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const start = () => {
    setLabel('')
    setSection(initialSection)
    setKind(initialSection === 'ratios' ? 'pourcentage' : 'montant')
    setUnit(initialUnit)
    setDates(years.map((year) => `${year}-${monthDay}`))
    setDrafts({})
    setOpen(true)
  }
  const filled = dates.filter((date) => (drafts[date] ?? '').trim() !== '')
  const ready = label.trim() !== '' && filled.length > 0 && !filled.some((date) => isInvalid(drafts[date]))

  const save = useMutation({
    mutationFn: async () => {
      await callApi(ACCOUNT_LINES_ENDPOINT, 'save_table', {
        company_id: companyId,
        unit_multiplier: unit,
        periods: filled,
        rows: [{ label, section, value_kind: kind, values: filled.map((date) => parseAmount(drafts[date])) }],
        source_report_id: null,
      })
      await onSaved()
    },
    onSuccess: () => setOpen(false),
    onError: reportActionError,
  })

  if (!open) {
    return (
      <button
        type="button"
        onClick={start}
        className="min-h-24 rounded-lg border border-dashed border-gray-300 p-3 text-sm text-gray-600 hover:border-gray-500 hover:text-gray-900 dark:border-gray-700 dark:text-gray-400 dark:hover:border-gray-400 dark:hover:text-gray-100"
      >
        + Ajouter une ligne
      </button>
    )
  }
  return (
    <form
      aria-label="Nouvelle ligne"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) save.mutate()
      }}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-950"
    >
      <label className="text-xs text-gray-600 dark:text-gray-400">
        Nom de la ligne
        <input autoFocus value={label} maxLength={200} placeholder="ex. Dépôts de la clientèle" onChange={(e) => setLabel(e.target.value)} className={fieldClass} />
      </label>
      <div className="grid grid-cols-2 gap-2">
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
          Type
          <select value={kind} onChange={(e) => setKind(e.target.value as AccountValueKind)} className={fieldClass}>
            {ACCOUNT_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {kind === 'montant' && (
        <label className="text-xs text-gray-600 dark:text-gray-400">
          Unité
          <select value={unit} onChange={(e) => setUnit(Number(e.target.value))} className={fieldClass}>
            {ACCOUNT_UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {dates.length < 12 && <AddYearButton dates={dates} onAdd={(date) => setDates((current) => [date, ...current])} />}
      {dates.map((date) => {
        const draft = drafts[date] ?? ''
        return (
          <label key={date} className="grid grid-cols-[3rem_1fr] items-center gap-x-2 text-xs text-gray-600 dark:text-gray-400">
            {date.slice(0, 4)}
            <input
              inputMode="decimal"
              value={draft}
              onChange={(e) => setDrafts((current) => ({ ...current, [date]: e.target.value }))}
              aria-invalid={isInvalid(draft)}
              className={`${fieldClass} text-right ${isInvalid(draft) ? 'border-red-500' : ''}`}
            />
          </label>
        )
      })}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          Annuler
        </Button>
        <Button type="submit" disabled={!ready || save.isPending}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </Button>
      </div>
    </form>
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
    // Le plus souvent, on remonte d'une année de plus.
    setPeriods((current) => [...current, current[current.length - 1] ? previousYear(current[current.length - 1]) : ''])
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

/** Au-delà, l'écran n'affiche d'abord que les lignes importantes. */
const MANY_LINES = 60

const pillClass = (active: boolean) =>
  `rounded-full border px-3 py-1 text-sm ${
    active
      ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
      : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
  }`

/** Ce qu'il faut retenir de la dernière année, avant de lire le détail. */
function HighlightsCard({ highlights, period }: { highlights: Highlights; period: string }) {
  if (highlights.items.length === 0) return null
  return (
    <Card title={`À retenir — ${period.toLowerCase()} ${highlights.year}${highlights.norm ? ` (${highlights.norm})` : ''}`}>
      <HighlightList items={highlights.items} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" />
      <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
        Calculé à partir des lignes ci-dessous, avec des repères courants d’analyse financière. C’est une aide à la lecture, pas un conseil d’achat ou de vente.
      </p>
    </Card>
  )
}

export function CompanyAccountLines({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: historyKey(companyId),
    queryFn: () => callApi<AccountHistory>(ACCOUNT_LINES_ENDPOINT, 'history', { company_id: companyId }),
  })
  const history = useMemo(() => withRatios(safeHistory(query.data)), [query.data])
  const groups = useMemo(
    () => [...periodGroups(history.periods)].sort((a, b) => a.monthDay.localeCompare(b.monthDay)),
    [history.periods],
  )
  const todayMonthDay = useMemo(() => defaultMonthDayForToday(groups), [groups])

  const [monthDay, setMonthDay] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  /** null : le choix par défaut, seulement l'important quand il y a beaucoup de lignes. */
  const [importantOnly, setImportantOnly] = useState<boolean | null>(null)
  const [norm, setNorm] = useState<string | null>(null)
  const [entryOpen, setEntryOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [tableUnit, setTableUnit] = useState(1_000_000)
  const [message, setMessage] = useState<string | null>(null)
  const [openReportId, setOpenReportId] = useState<number | null>(null)
  const [showPeriodReports, setShowPeriodReports] = useState(false)
  const [hiddenCharts, setHiddenCharts] = useState<string[] | null>(() => readHiddenCharts(companyId))

  const updateHiddenCharts = (next: string[]) => {
    setHiddenCharts(next)
    writeHiddenCharts(companyId, next)
  }

  // Changer de société remet l'écran à zéro : la période choisie n'existe pas forcément chez l'autre.
  useEffect(() => {
    setMonthDay(null)
    setEntryOpen(false)
    setEditingId(null)
    setMessage(null)
    setHiddenCharts(readHiddenCharts(companyId))
    setSearch('')
    setImportantOnly(null)
    setNorm(null)
  }, [companyId])

  const group = groups.find((g) => g.monthDay === monthDay) ?? groups.find((g) => g.monthDay === todayMonthDay) ?? groups[0]
  const refresh = () => queryClient.invalidateQueries({ queryKey: historyKey(companyId) })

  // Une par une, les valeurs avant les effacements : une ligne reprise est créée par la première, et disparaît avec sa dernière valeur.
  const saveValues: SaveValues = async (line, changes) => {
    const target = isBorrowed(line) ? { company_id: companyId, label: line.label } : { line_id: line.id }
    try {
      for (const item of [...changes].sort((a, b) => Number(a.value === null) - Number(b.value === null))) {
        await callApi(ACCOUNT_LINES_ENDPOINT, 'value_save', { ...target, ...item })
      }
    } catch (error) {
      reportActionError(error)
      throw error
    } finally {
      await refresh()
    }
  }
  const reports: ReportLinks = {
    forPeriod: (date) => periodReports(history, date),
    title: (id) => history.reports.find((r) => r.id === id)?.title ?? null,
    open: setOpenReportId,
  }
  const deleteLine = useMutation({
    mutationFn: (lineId: number) => callApi(ACCOUNT_LINES_ENDPOINT, 'line_delete', { line_id: lineId }),
    onSuccess: refresh,
    onError: reportActionError,
  })

  const needle = search.trim().toLowerCase()
  const norms = [...new Set(history.lines.map((line) => normOf(line.label)))].sort()
  const importantCount = history.lines.filter(isImportant).length
  const filtered = importantCount > 0 && (importantOnly ?? history.lines.length > MANY_LINES)
  // Une recherche porte sur toutes les lignes, même masquées.
  const visible = history.lines.filter((line) => (needle === '' ? !filtered || isImportant(line) : line.label.toLowerCase().includes(needle)) && (norm === null || normOf(line.label) === norm))
  // Les années sans aucun chiffre dans les lignes affichées ne feraient que des colonnes vides.
  const filledYears = new Set(group ? visible.flatMap((line) => yearSeries(line, group.monthDay).map((point) => point.year)) : [])
  const shownYears = filledYears.size > 0 ? group.years.filter((year) => filledYears.has(year)) : (group?.years ?? [])
  // À côté des exercices : les trimestres et semestres parus depuis le dernier.
  const lastYearEnd = `${Math.max(...shownYears)}-12-31`
  const interims = group?.monthDay === '12-31' ? history.periods.filter((end) => end > lastYearEnd && visible.some((line) => line.values.some((v) => v.period_end_date === end))).sort() : []
  const highlights = group ? highlightsOf(history, group.monthDay) : null
  const sections = ACCOUNT_SECTIONS.map((section) => ({ ...section, lines: visible.filter((line) => line.section === section.id) })).filter((s) => s.lines.length > 0)
  const defaultHiddenLabels = group
    ? sections.flatMap((section) => defaultHiddenForSection(section.lines.filter((line) => yearSeries(line, group.monthDay).length > 0)))
    : []
  const effectiveHidden = hiddenCharts ?? defaultHiddenLabels
  const hideChart = (label: string) => {
    if (!effectiveHidden.includes(label)) updateHiddenCharts([...effectiveHidden, label])
  }
  const showChart = (label: string) => updateHiddenCharts(effectiveHidden.filter((item) => item !== label))
  const showCharts = (labels: string[]) => {
    const toRestore = new Set(labels)
    updateHiddenCharts(effectiveHidden.filter((item) => !toRestore.has(item)))
  }

  if (query.isLoading) return <LoadingState label="Chargement des comptes…" />
  if (query.isError) return <ErrorState message={errorMessage(query.error)} />

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel title="À quoi sert cette vue ?">
        <p>
          Les chiffres de la société sont mis côte à côte, année après année : tu vois d’un coup d’œil ce qui monte et ce qui baisse. Les lignes principales
          (chiffre d’affaires, résultat net, bilan, ratios) viennent toutes seules de « Synthèse et ratios ». Tu peux en ajouter d’autres, comme les dépôts ou les
          créances en souffrance d’une banque.
        </p>
        <p className="mt-2">
          Tout se modifie : clique sur une barre, sur le crayon d’un graphique ou sur une case du tableau. Ta valeur passe avant celle de « Synthèse et ratios »,
          ici et dans « Leaders par secteur » ; pour corriger aussi le Screener et les autres écrans, change le chiffre dans « Synthèse et ratios ».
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
              Aucun chiffre connu pour cette société. Clique sur « Ajouter des chiffres » : tu peux saisir un tableau à la main, le coller, ou partir d’un rapport
              déjà téléchargé.
            </p>
          </Card>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-0 flex-1 overflow-x-auto pb-1" role="group" aria-label="Période comparée">
              <div className="relative flex min-w-[22rem] items-start justify-between gap-2 pt-1">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-6 right-6 top-[0.9rem] h-0.5 bg-gray-200 dark:bg-gray-800"
                />
                {groups.map((g) => {
                  const active = g.monthDay === group.monthDay
                  const isToday = g.monthDay === todayMonthDay
                  const yearsText = g.years.length > 1 ? `${g.years[0]}–${g.years[g.years.length - 1]}` : String(g.years[0])
                  const shortTag = QUARTER_LABELS[g.monthDay]
                  return (
                    <button
                      key={g.monthDay}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMonthDay(g.monthDay)}
                      title={`${g.label} · ${yearsText}${isToday ? ' (période correspondant à la date actuelle)' : ''}`}
                      className="group relative z-10 flex flex-1 flex-col items-center gap-1 rounded px-2 py-0.5 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[10px] font-bold transition-all ${
                          active
                            ? 'border-primary bg-primary text-on-primary shadow-sm ring-4 ring-primary/15'
                            : isToday
                              ? 'border-primary/60 bg-surface text-ink group-hover:border-primary'
                              : 'border-gray-300 bg-surface text-gray-500 group-hover:border-gray-500 dark:border-gray-700 dark:text-gray-400'
                        }`}
                      >
                        {shortTag === 'Annuel' ? 'AN' : shortTag ?? '•'}
                      </span>
                      <span className={`whitespace-nowrap text-xs ${active ? 'font-semibold text-ink' : 'font-medium text-gray-600 group-hover:text-ink dark:text-gray-400'}`}>
                        {g.label}
                      </span>
                      <span className="whitespace-nowrap text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                        {yearsText}
                        {isToday && <span className="ml-1 text-primary dark:text-signal-bright">• actuel</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="w-full sm:w-56">
              <Input type="search" placeholder="Chercher une ligne…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Chercher une ligne" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {importantCount > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lignes affichées">
                <button type="button" aria-pressed={filtered} onClick={() => setImportantOnly(true)} className={pillClass(filtered)}>
                  Lignes importantes · {importantCount}
                </button>
                <button type="button" aria-pressed={!filtered} onClick={() => setImportantOnly(false)} className={pillClass(!filtered)}>
                  Toutes les lignes · {history.lines.length}
                </button>
              </div>
            )}
            {norms.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Norme comptable">
                {[null, ...norms].map((n) => (
                  <button key={n ?? 'toutes'} type="button" aria-pressed={norm === n} onClick={() => setNorm(n)} className={pillClass(norm === n)}>
                    {n === null ? 'Toutes les normes' : n === '' ? 'Sans mention de norme' : n}
                  </button>
                ))}
              </div>
            )}
          </div>

          {highlights && <HighlightsCard highlights={highlights} period={group.label} />}

          {group.years.length < 2 && (
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Une seule année est connue pour cette période : ajoute le rapport d’une autre année pour voir la comparaison.
            </p>
          )}

          {sections.map((section) => {
            const charted = section.lines.filter((line) => yearSeries(line, group.monthDay).length > 0)
            if (charted.length === 0) return null
            const hiddenSet = new Set(effectiveHidden)
            const visibleCharted = charted.filter((line) => !hiddenSet.has(line.label))
            const hiddenCharted = charted.filter((line) => hiddenSet.has(line.label))
            return (
              <section key={section.id}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{section.label}</h3>
                  {hiddenCharted.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-gray-500 dark:text-gray-400">
                        {hiddenCharted.length} masqué{hiddenCharted.length > 1 ? 's' : ''} :
                      </span>
                      {hiddenCharted.map((line) => (
                        <button
                          key={line.label}
                          type="button"
                          onClick={() => showChart(line.label)}
                          title={`Réafficher le graphique : ${line.label}`}
                          className="rounded-full border border-gray-300 bg-white px-2 py-0.5 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                        >
                          + {line.label}
                        </button>
                      ))}
                      {hiddenCharted.length > 1 && (
                        <button
                          type="button"
                          onClick={() => showCharts(hiddenCharted.map((line) => line.label))}
                          className="rounded border border-gray-300 px-2 py-0.5 font-medium text-ink hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800"
                        >
                          Afficher les {hiddenCharted.length} autres
                        </button>
                      )}
                    </div>
                  ) : (
                    charted.length > DEFAULT_VISIBLE_CHARTS && (
                      <button
                        type="button"
                        onClick={() => updateHiddenCharts([...effectiveHidden, ...defaultHiddenForSection(charted)])}
                        className="text-xs font-medium text-gray-600 underline underline-offset-2 hover:text-ink dark:text-gray-400"
                      >
                        Réduire aux {DEFAULT_VISIBLE_CHARTS} principaux
                      </button>
                    )
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleCharted.map((line) => (
                    <LineChart
                      key={`${line.label}-${group.monthDay}`}
                      line={line}
                      monthDay={group.monthDay}
                      years={group.years}
                      unit={tableUnit}
                      reports={reports}
                      onSave={saveValues}
                      onHide={() => hideChart(line.label)}
                    />
                  ))}
                  <NewLineCard
                    key={`${companyId}-${group.monthDay}`}
                    section={section.id}
                    years={group.years.slice(-12)}
                    monthDay={group.monthDay}
                    unit={tableUnit}
                    companyId={companyId}
                    onSaved={refresh}
                  />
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
              <span>
                Clique sur une case pour la corriger ou la remplir ; vide-la pour l’effacer. Un astérisque signale un chiffre que tu as changé par rapport à « Synthèse et ratios » : vide la case pour y revenir. Les lignes importantes sont sur fond coloré ; leur évolution est verte si elle est favorable, rouge sinon.
                {interims.length > 0 && ' À droite du trait : les périodes parues depuis, cumulées depuis le 1er janvier et comparées à la même période un an plus tôt.'}
              </span>
            </div>
            <p className="mb-1.5 text-[11px] text-gray-500 dark:text-gray-400 sm:hidden">
              Faites défiler le tableau horizontalement pour voir toutes les années →
            </p>
            <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <table aria-label={`Tableau ${group.label.toLowerCase()}`} className="w-full border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-gray-300 text-left text-xs text-gray-600 dark:border-gray-700 dark:text-gray-400">
                    <th className="sticky left-0 z-10 min-w-[10.5rem] bg-surface px-2 py-2 font-medium shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] sm:min-w-[13rem]">Ligne</th>
                    {shownYears.map((year) => (
                      <th key={year} className="min-w-[6.5rem] whitespace-nowrap px-2 py-2 text-right font-medium">
                        {year}
                      </th>
                    ))}
                    <th className="min-w-[6rem] whitespace-nowrap px-2 py-2 text-right font-medium">Évolution{interims.length > 0 && ` ${lastYearEnd.slice(0, 4)}`}</th>
                    {interims.map((end, i) => (
                      <th key={end} title="Chiffres cumulés depuis le 1er janvier ; l’évolution compare avec la même période un an plus tôt" className={`min-w-[7rem] whitespace-nowrap px-2 py-2 text-right font-medium ${i === 0 ? INTERIM_EDGE : ''}`}>
                        {periodLabel(end.slice(5)).replace(/^À fin/, 'Fin')} {end.slice(0, 4)}
                      </th>
                    ))}
                    <th />
                  </tr>
                  <tr className="border-b border-gray-300 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-400">
                    <th scope="row" className="sticky left-0 z-10 bg-surface px-2 py-2 text-left align-top font-medium shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                      <div className="flex items-center justify-between gap-2">
                        <span>Rapport d’où viennent les chiffres</span>
                        <button
                          type="button"
                          onClick={() => setShowPeriodReports((v) => !v)}
                          aria-expanded={showPeriodReports}
                          className="shrink-0 rounded border border-gray-300 px-1.5 py-0.5 text-[11px] font-normal text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        >
                          {showPeriodReports ? 'Masquer' : 'Afficher'}
                        </button>
                      </div>
                    </th>
                    {shownYears.map((year) => (
                      <td key={year} className={`${showPeriodReports ? 'min-w-[8rem]' : 'min-w-[6.5rem]'} px-2 py-2 align-top`}>
                        <PeriodReportList
                          reports={periodReports({ ...history, lines: visible }, `${year}-${group.monthDay}`)}
                          year={year}
                          expanded={showPeriodReports}
                          onExpand={() => setShowPeriodReports(true)}
                          onOpen={setOpenReportId}
                        />
                      </td>
                    ))}
                    <td />
                    {interims.map((end, i) => (
                      <td key={end} className={`${showPeriodReports ? 'min-w-[8rem]' : 'min-w-[7rem]'} px-2 py-2 align-top ${i === 0 ? INTERIM_EDGE : ''}`}>
                        <PeriodReportList
                          reports={periodReports({ ...history, lines: visible }, end)}
                          year={Number(end.slice(0, 4))}
                          expanded={showPeriodReports}
                          onExpand={() => setShowPeriodReports(true)}
                          onOpen={setOpenReportId}
                        />
                      </td>
                    ))}
                    <td />
                  </tr>
                </thead>
                <tbody>
                  {sections.map((section) => (
                    <SectionRows
                      key={section.id}
                      label={section.label}
                      lines={section.lines}
                      years={shownYears}
                      monthDay={group.monthDay}
                      interims={interims}
                      unit={tableUnit}
                      editingId={editingId}
                      onEdit={setEditingId}
                      reports={reports}
                      warnings={highlights?.items.filter((item) => item.tone === 'vigilance') ?? []}
                      onSaveValue={saveValues}
                      onDelete={(line) => {
                        if (window.confirm(`Supprimer la ligne « ${line.label} » et ses ${line.values.filter((v) => v.source !== 'fondamentaux').length} valeurs enregistrées ?`)) deleteLine.mutate(line.id)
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

      {openReportId !== null && (
        <Modal title="Rapport" onClose={() => setOpenReportId(null)}>
          <ReportContent reportId={openReportId} />
        </Modal>
      )}
    </div>
  )
}

/** Sous l'année : le ou les rapports qui donnent ses chiffres, à ouvrir d'un clic (repliable pour garder le tableau compact). */
function PeriodReportList({
  reports,
  year,
  expanded,
  onExpand,
  onOpen,
}: {
  reports: PeriodReport[]
  year: number
  expanded: boolean
  onExpand: () => void
  onOpen: (id: number) => void
}) {
  if (reports.length === 0) return <p className="text-right text-gray-400 dark:text-gray-500">{expanded ? 'Aucun rapport' : '—'}</p>
  if (!expanded) {
    return (
      <div className="text-right">
        <button
          type="button"
          onClick={onExpand}
          title={reports.map((r) => r.report.title).join(' · ')}
          className="text-xs font-medium text-ink underline underline-offset-2"
        >
          {reports.length} rapport{reports.length > 1 ? 's' : ''}
        </button>
      </div>
    )
  }
  return (
    <ul className="ml-auto flex max-w-56 flex-col gap-1.5 text-right">
      {reports.map(({ report, comparative }) => (
        <li key={report.id}>
          <button type="button" onClick={() => onOpen(report.id)} title={`Consulter : ${report.title}`} className="text-right font-medium text-ink underline underline-offset-2">
            {shortReportTitle(report.title)}
          </button>
          {report.publish_date && <span className="block">publié le {report.publish_date.split('-').reverse().join('/')}</span>}
          {comparative && <span className="block">donne {year} en rappel (N-1)</span>}
        </li>
      ))}
    </ul>
  )
}

/** Sépare les années entières des périodes plus courtes. */
const INTERIM_EDGE = 'border-l border-gray-300 dark:border-gray-700'

function SectionRows({
  label,
  lines,
  years,
  monthDay,
  interims,
  unit,
  editingId,
  reports,
  warnings,
  onEdit,
  onSaveValue,
  onDelete,
  onLineSaved,
}: {
  label: string
  lines: AccountLine[]
  years: number[]
  monthDay: string
  /** Fins de période parues depuis le dernier exercice, montrées à droite des années. */
  interims: string[]
  unit: number
  editingId: number | null
  reports: ReportLinks
  warnings: Highlight[]
  onEdit: (id: number | null) => void
  onSaveValue: SaveValues
  onDelete: (line: AccountLine) => void
  onLineSaved: (merged: boolean) => void
}) {
  return (
    <>
      <tr className="border-b border-gray-300 dark:border-gray-700">
        <th colSpan={99} scope="colgroup" className="px-2 pb-1.5 pt-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {label}
        </th>
      </tr>
      {lines.map((line) => {
        const series = yearSeries(line, monthDay)
        const delta = change(line.value_kind, series[series.length - 2], series[series.length - 1])
        const important = isImportant(line)
        const trend = trendOf(line, delta)
        const lastYear = series[series.length - 1]?.year
        const warning = warnings.filter((item) => item.label === line.label).map((item) => item.text).join(' ')
        return editingId === line.id ? (
          <LineEditor key={line.id} line={line} onClose={() => onEdit(null)} onSaved={onLineSaved} />
        ) : (
          <tr key={line.id} className={`border-b border-gray-200 transition-colors hover:bg-gray-50/70 dark:border-gray-800 dark:hover:bg-gray-900/40 ${important ? 'bg-signal/10 font-semibold' : ''}`}>
            <th scope="row" className={`sticky left-0 z-10 min-w-[10.5rem] bg-surface px-2 py-2 text-left shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] sm:min-w-[13rem] ${important ? 'font-semibold' : 'font-normal'}`} title={isComputed(line) ? `Calculé : ${formulaOf(line)}` : undefined}>
              {line.label}
              {warning !== '' && (
                <span role="img" aria-label={`À surveiller : ${warning}`} title={warning} className="ml-1.5 inline-block w-4 rounded-full border border-current text-center text-xs leading-4 text-red-700 dark:text-red-400">
                  !
                </span>
              )}
              {isBorrowed(line) && <span className="ml-1.5 text-xs font-normal text-gray-500 dark:text-gray-400">{isComputed(line) ? 'calculé' : 'repris'}</span>}
            </th>
            {years.map((year) => (
              <td key={year} className="px-1 py-0.5">
                <ValueCell line={line} date={`${year}-${monthDay}`} unit={unit} reports={reports} onSave={onSaveValue} />
              </td>
            ))}
            <td
              title={trend === null ? undefined : trend === 'bon' ? 'Évolution favorable' : 'Évolution défavorable'}
              className={`whitespace-nowrap px-2 py-1 text-right tabular-nums ${trend === null ? 'text-gray-700 dark:text-gray-300' : TONES[trend].className}`}
            >
              {formatChange(line.value_kind, delta)}
              {delta !== null && lastYear !== years[years.length - 1] && <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">en {lastYear}</span>}
            </td>
            {interims.map((end, i) => {
              const points = yearSeries(line, end.slice(5))
              const year = Number(end.slice(0, 4))
              const step = change(line.value_kind, points.find((p) => p.year === year - 1), points.find((p) => p.year === year))
              const stepTrend = trendOf(line, step)
              return (
                <td key={end} className={`px-1 py-0.5 ${i === 0 ? INTERIM_EDGE : ''}`}>
                  <ValueCell line={line} date={end} unit={unit} reports={reports} onSave={onSaveValue} />
                  {step !== null && (
                    <span title={`Par rapport à la même période de ${year - 1}`} className={`block px-1 text-right text-xs font-normal tabular-nums ${stepTrend === null ? 'text-gray-600 dark:text-gray-400' : TONES[stepTrend].className}`}>
                      {formatChange(line.value_kind, step)}
                    </span>
                  )}
                </td>
              )
            })}
            <td className="whitespace-nowrap px-1 py-0.5 text-right">
              {!isBorrowed(line) && (
                <>
                  <IconButton title="Renommer, changer de rubrique ou réunir avec une autre ligne" onClick={() => onEdit(line.id)}>
                    <EditIcon />
                  </IconButton>
                  <IconButton title="Supprimer la ligne" tone="danger" onClick={() => onDelete(line)}>
                    <TrashIcon />
                  </IconButton>
                </>
              )}
            </td>
          </tr>
        )
      })}
    </>
  )
}
