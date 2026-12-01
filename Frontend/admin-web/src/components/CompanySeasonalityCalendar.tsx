import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanySeasonalityMonth } from '../lib/types'
import { Card, ErrorState, LoadingState, Select } from './ui'

type Level = CompanySeasonalityMonth['activity_level']

const MONTH_LABELS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc']

const LEVEL_OPTIONS: { value: Level; label: string }[] = [
  { value: 'haute', label: 'Haute' },
  { value: 'normale', label: 'Normale' },
  { value: 'basse', label: 'Basse' },
]

function cellClass(level: Level) {
  switch (level) {
    case 'haute':
      return 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-300'
    case 'basse':
      return 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950 dark:border-blue-900 dark:text-blue-300'
    default:
      return 'bg-gray-50 border-gray-200 text-gray-500 dark:bg-gray-900 dark:border-gray-800 dark:text-gray-400'
  }
}

/**
 * Calendrier saisonnier mensuel (company_seasonality_calendar, migration
 * 029) — version chiffrée du « détail saisonnier » en texte libre, affichée
 * uniquement pour les entreprises saisonnières (is_seasonal ≠ non). Voir
 * ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanySeasonalityCalendar({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [editingMonth, setEditingMonth] = useState<number | null>(null)
  const [draftLevel, setDraftLevel] = useState<Level>('normale')
  const [draftNote, setDraftNote] = useState('')

  const calendarQuery = useQuery({
    queryKey: ['company-seasonality-calendar', companyId],
    queryFn: () => callApi<{ months: CompanySeasonalityMonth[] }>('api_company_seasonality_calendar.php', 'list', { company_id: companyId }),
  })
  const months = calendarQuery.data?.months ?? []
  const byMonth = (m: number): CompanySeasonalityMonth => months.find((x) => x.month === m) ?? { month: m, activity_level: 'normale', note: null }

  const setMutation = useMutation({
    mutationFn: (vars: { month: number; activity_level: Level; note: string | null }) =>
      callApi('api_company_seasonality_calendar.php', 'set', { company_id: companyId, ...vars }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['company-seasonality-calendar', companyId] })
      setEditingMonth(null)
    },
  })

  return (
    <Card title="Calendrier saisonnier">
      {calendarQuery.isLoading && <LoadingState />}
      {calendarQuery.error && <ErrorState message={(calendarQuery.error as Error).message} />}

      {!calendarQuery.isLoading && (
        <>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12">
            {MONTH_LABELS.map((label, i) => {
              const m = i + 1
              const data = byMonth(m)
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setEditingMonth(m); setDraftLevel(data.activity_level); setDraftNote(data.note ?? '') }}
                  title={data.note ?? undefined}
                  className={`rounded-md border px-1 py-2 text-center text-xs font-medium transition hover:opacity-80 ${cellClass(data.activity_level)}`}
                >
                  {label}
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-gray-500 dark:text-gray-400">
            <span className="flex items-center gap-1"><span className={`inline-block h-2.5 w-2.5 rounded-full border ${cellClass('haute')}`} /> Haute saison</span>
            <span className="flex items-center gap-1"><span className={`inline-block h-2.5 w-2.5 rounded-full border ${cellClass('normale')}`} /> Normale</span>
            <span className="flex items-center gap-1"><span className={`inline-block h-2.5 w-2.5 rounded-full border ${cellClass('basse')}`} /> Basse saison</span>
          </div>

          {editingMonth !== null && (
            <div className="mt-3 flex flex-col gap-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">{MONTH_LABELS[editingMonth - 1]}</p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="w-40">
                  <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Niveau</span>
                  <Select value={draftLevel} onChange={(e) => setDraftLevel(e.target.value as Level)}>
                    {LEVEL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </label>
              </div>
              <input
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="Note (optionnel) — ex. « Grande traite du palmier »"
                className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
              />
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={setMutation.isPending}
                  onClick={() => setMutation.mutate({ month: editingMonth, activity_level: draftLevel, note: draftNote.trim() || null })}
                  className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
                >
                  {setMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingMonth(null)}
                  className="text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  Annuler
                </button>
                {setMutation.isError && (
                  <span className="text-xs text-red-600 dark:text-red-400">{(setMutation.error as Error).message}</span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
