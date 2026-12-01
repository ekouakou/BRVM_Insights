import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyCyclicalityProfile } from '../lib/types'
import { Card, ErrorState, LoadingState, Select } from './ui'

type Level = CompanyCyclicalityProfile['cyclicality_level']

const LEVEL_OPTIONS: { value: Level; label: string }[] = [
  { value: 'non_cyclique', label: 'Non cyclique' },
  { value: 'modere', label: 'Cyclique — modérément' },
  { value: 'fort', label: 'Cyclique — fortement' },
]

function levelBadgeClass(level: Level) {
  switch (level) {
    case 'fort':
      return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
    case 'modere':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    default:
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
  }
}

/**
 * Cyclicité d'une entreprise (company_cyclicality_profile, migration 029) —
 * la demande/le résultat suit-il le cycle économique général ou les cours
 * de matières premières mondiales, par opposition à une activité
 * "défensive" ? Voir ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyCyclicality({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [level, setLevel] = useState<Level>('non_cyclique')
  const [cycleDriver, setCycleDriver] = useState('')
  const [commodityReference, setCommodityReference] = useState('')
  const [notes, setNotes] = useState('')

  const profileQuery = useQuery({
    queryKey: ['company-cyclicality', companyId],
    queryFn: () => callApi<CompanyCyclicalityProfile | null>('api_company_cyclicality_profile.php', 'get', { company_id: companyId }),
  })
  const profile = profileQuery.data ?? null

  useEffect(() => {
    setLevel(profile?.cyclicality_level ?? 'non_cyclique')
    setCycleDriver(profile?.cycle_driver ?? '')
    setCommodityReference(profile?.commodity_reference ?? '')
    setNotes(profile?.notes ?? '')
  }, [profile])

  const saveMutation = useMutation({
    mutationFn: () =>
      callApi('api_company_cyclicality_profile.php', 'update', {
        company_id: companyId,
        cyclicality_level: level,
        cycle_driver: cycleDriver.trim() || null,
        commodity_reference: commodityReference.trim() || null,
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['company-cyclicality', companyId] })
      setEditing(false)
    },
  })

  return (
    <Card title="Cyclicité">
      {profileQuery.isLoading && <LoadingState />}
      {profileQuery.error && <ErrorState message={(profileQuery.error as Error).message} />}

      {!profileQuery.isLoading && !editing && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${levelBadgeClass(profile?.cyclicality_level ?? 'non_cyclique')}`}>
              {LEVEL_OPTIONS.find((o) => o.value === (profile?.cyclicality_level ?? 'non_cyclique'))?.label}
            </span>
            {(profile?.cycle_driver || profile?.commodity_reference) && (
              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                {profile?.cycle_driver && <span>Facteur suivi : {profile.cycle_driver}</span>}
                {profile?.cycle_driver && profile?.commodity_reference && <span> — </span>}
                {profile?.commodity_reference && <span>Référence : {profile.commodity_reference}</span>}
              </p>
            )}
            {profile?.notes ? (
              <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{profile.notes}</p>
            ) : (
              <p className="mt-2 text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="shrink-0 text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            Modifier
          </button>
        </div>
      )}

      {editing && (
        <div className="flex flex-col gap-3">
          <label>
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Niveau</span>
            <Select value={level} onChange={(e) => setLevel(e.target.value as Level)}>
              {LEVEL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="flex-1">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                Facteur/cycle suivi (optionnel)
              </span>
              <input
                value={cycleDriver}
                onChange={(e) => setCycleDriver(e.target.value)}
                placeholder="Ex. cours_caoutchouc, cycle_btp…"
                className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
              />
            </label>
            <label className="flex-1">
              <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                Référence de marché (optionnel)
              </span>
              <input
                value={commodityReference}
                onChange={(e) => setCommodityReference(e.target.value)}
                placeholder="Ex. SICOM Singapour, LME cuivre, Brent…"
                className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
              />
            </label>
          </div>
          <label>
            <span className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Explication</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Ex. le cours mondial du caoutchouc est très volatil…"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
            >
              {saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            >
              Annuler
            </button>
            {saveMutation.isError && (
              <span className="text-xs text-red-600 dark:text-red-400">{(saveMutation.error as Error).message}</span>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
