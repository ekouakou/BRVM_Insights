import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import type { CompanyAnalysisNote } from '../lib/types'
import { Card, ErrorState, LoadingState } from './ui'

type NoteType = CompanyAnalysisNote['note_type']

const SECTIONS: { type: NoteType; label: string; placeholder: string }[] = [
  { type: 'perspective_generale', label: 'Perspective', placeholder: 'Lecture prospective, tendances de fond, points de vigilance…' },
  { type: 'facteur_hausse', label: 'Facteurs de hausse', placeholder: 'Ce qui peut faire progresser l’activité et les résultats…' },
  { type: 'facteur_baisse', label: 'Facteurs de baisse', placeholder: 'Ce qui peut faire régresser l’activité et les résultats…' },
  { type: 'signal_achat', label: 'Quand acheter', placeholder: 'Les moments/conditions plutôt favorables à un achat…' },
  { type: 'signal_vente', label: 'Quand vendre', placeholder: 'Les moments/conditions plutôt favorables à une vente…' },
  { type: 'levier_remuneration', label: 'Levier de la politique de dividende', placeholder: 'Ce qui détermine la capacité/volonté de distribuer…' },
  { type: 'perspective_remuneration', label: 'Perspective de rémunération', placeholder: 'Trajectoire probable du dividende…' },
]

function NoteField({ companyId, type, label, placeholder, note, onSaved }: {
  companyId: number
  type: NoteType
  label: string
  placeholder: string
  note: CompanyAnalysisNote | undefined
  onSaved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note?.content ?? '')

  const saveMutation = useMutation({
    mutationFn: (content: string) =>
      note
        ? callApi('api_company_analysis_notes.php', 'update', { id: note.id, content })
        : callApi('api_company_analysis_notes.php', 'add', { company_id: companyId, note_type: type, content }),
    onSuccess: () => { onSaved(); setEditing(false) },
  })

  if (!editing) {
    return (
      <div className="flex items-start justify-between gap-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</div>
          {note?.content ? (
            <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{note.content}</p>
          ) : (
            <p className="text-sm italic text-gray-400 dark:text-gray-500">Non renseigné.</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => { setDraft(note?.content ?? ''); setEditing(true) }}
          className="shrink-0 text-xs text-gray-500 underline hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
        >
          Modifier
        </button>
      </div>
    )
  }

  return (
    <div className="py-2">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</div>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        placeholder={placeholder}
        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 dark:focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      />
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          disabled={saveMutation.isPending || draft.trim() === ''}
          onClick={() => saveMutation.mutate(draft.trim())}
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
  )
}

/**
 * Analyses qualitatives structurées (company_analysis_notes, migration
 * 029) — perspective, facteurs de hausse/baisse, leviers et perspective de
 * la politique de rémunération. Voir ANALYSE_ENTREPRISES_BRVM.md.
 */
export function CompanyAnalysisNotes({ companyId }: { companyId: number }) {
  const queryClient = useQueryClient()

  const notesQuery = useQuery({
    queryKey: ['company-analysis-notes', companyId],
    queryFn: () => callApi<{ notes: CompanyAnalysisNote[]; count: number }>('api_company_analysis_notes.php', 'list', { company_id: companyId }),
  })
  const notes = notesQuery.data?.notes ?? []
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['company-analysis-notes', companyId] })

  return (
    <Card title="Analyse qualitative">
      {notesQuery.isLoading && <LoadingState />}
      {notesQuery.error && <ErrorState message={(notesQuery.error as Error).message} />}
      {!notesQuery.isLoading && (
        <div className="divide-y divide-gray-100 dark:divide-gray-800">
          {SECTIONS.map((s) => (
            <div key={s.type}>
              {s.type === 'signal_achat' && (
                <p className="pt-2 text-xs italic text-gray-400 dark:text-gray-500">
                  Ce qui suit explique une logique, pas un conseil en investissement personnalisé — à vérifier
                  auprès d'une SGI agréée avant toute décision.
                </p>
              )}
              <NoteField
                companyId={companyId}
                type={s.type}
                label={s.label}
                placeholder={s.placeholder}
                note={notes.find((n) => n.note_type === s.type)}
                onSaved={invalidate}
              />
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
