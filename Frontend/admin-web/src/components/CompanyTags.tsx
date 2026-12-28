import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import { STUDY_GUIDES, TAG_FAMILIES } from '../lib/companyGuides'
import { reportActionError } from '../lib/toast'
import type { CompanyTag } from '../lib/types'
import { assignedTags, COMPANY_TAGS_ENDPOINT, COMPANY_TAGS_KEY, useCompanyTags } from '../lib/useCompanyTags'
import { Button, Input, Modal } from './ui'

const FAMILY_STYLE: Record<CompanyTag['family'], string> = {
  profil: 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200',
  metier: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200',
  bourse: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200',
  perso: 'border-gray-300 bg-gray-50 text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200',
}

/** Pastille d'une étiquette. Avec un guide d'étude, elle y mène ; sinon c'est un simple libellé. */
export function TagBadge({ tag, note }: { tag: CompanyTag; note?: string | null }) {
  const className = `inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${FAMILY_STYLE[tag.family] ?? FAMILY_STYLE.perso}`
  const title = [tag.description, note ? `Pourquoi : ${note}` : null, STUDY_GUIDES[tag.code] ? 'Cliquer pour ouvrir le guide d’étude.' : null].filter(Boolean).join(' ')
  if (!STUDY_GUIDES[tag.code]) return <span className={className} title={title}>{tag.label}</span>
  return (
    <Link to={`/guides#${tag.code}`} className={`${className} hover:underline`} title={title}>
      {tag.label}
    </Link>
  )
}

/** Les étiquettes d'une société, avec le bouton qui ouvre leur gestion. */
export function CompanyTags({ companyId, symbol }: { companyId: number; symbol: string }) {
  const { overview, isLoading, error } = useCompanyTags()
  const [managing, setManaging] = useState(false)
  const assigned = assignedTags(overview, companyId)

  if (isLoading) return null
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="Étiquettes de la société">
      {assigned.map(({ tag, link }) => (
        <TagBadge key={tag.id} tag={tag} note={link.note} />
      ))}
      {!error && (
        <button
          type="button"
          onClick={() => setManaging(true)}
          className="rounded-full border border-dashed border-gray-300 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          {assigned.length === 0 ? '+ Étiqueter' : 'Modifier les étiquettes'}
        </button>
      )}
      {managing && <TagManager companyId={companyId} symbol={symbol} onClose={() => setManaging(false)} />}
    </div>
  )
}

function TagManager({ companyId, symbol, onClose }: { companyId: number; symbol: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { overview } = useCompanyTags()
  const assigned = new Map(assignedTags(overview, companyId).map((a) => [a.tag.id, a.link]))
  const excluded = new Set((overview.exclusions ?? []).filter((e) => e.company_id === companyId).map((e) => e.tag_id))
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [newLabel, setNewLabel] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const refresh = () => queryClient.invalidateQueries({ queryKey: COMPANY_TAGS_KEY })

  const setTag = useMutation({
    mutationFn: ({ tagId, note }: { tagId: number; note: string }) => callApi(COMPANY_TAGS_ENDPOINT, 'set', { company_id: companyId, tag_id: tagId, note }),
    onSuccess: refresh,
    onError: reportActionError,
  })
  const unsetTag = useMutation({
    mutationFn: (tagId: number) => callApi(COMPANY_TAGS_ENDPOINT, 'unset', { company_id: companyId, tag_id: tagId }),
    onSuccess: refresh,
    onError: reportActionError,
  })
  const createTag = useMutation({
    mutationFn: async () => {
      const created = await callApi<{ id: number }>(COMPANY_TAGS_ENDPOINT, 'tag_save', { label: newLabel.trim(), description: newDescription.trim() })
      // Une étiquette créée depuis la fiche d'une société est posée sur elle dans la foulée.
      await callApi(COMPANY_TAGS_ENDPOINT, 'set', { company_id: companyId, tag_id: created.id, note: '' })
    },
    onSuccess: () => {
      setNewLabel('')
      setNewDescription('')
      refresh()
    },
    onError: reportActionError,
  })
  const resetTag = useMutation({
    mutationFn: (tagId: number) => callApi(COMPANY_TAGS_ENDPOINT, 'reset', { company_id: companyId, tag_id: tagId }),
    onSuccess: refresh,
    onError: reportActionError,
  })
  const deleteTag = useMutation({
    mutationFn: (id: number) => callApi(COMPANY_TAGS_ENDPOINT, 'tag_delete', { id }),
    onSuccess: refresh,
    onError: reportActionError,
  })
  const busy = setTag.isPending || unsetTag.isPending || createTag.isPending || deleteTag.isPending || resetTag.isPending

  return (
    <Modal title={`Étiquettes de ${symbol}`} onClose={onClose}>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
        Une étiquette dit comment étudier la société ; chacune ouvre son{' '}
        <Link to="/guides" className="text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">
          guide d’étude
        </Link>
        . Celles marquées « automatique » suivent les données et sont recalculées chaque jour. Ce que tu coches ou décoches à la main est gardé tel quel.
      </p>
      <div className="space-y-4">
        {TAG_FAMILIES.map((family) => {
          const tags = overview.tags.filter((t) => t.family === family.id)
          if (tags.length === 0) return null
          return (
            <section key={family.id}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{family.label}</h3>
              <ul className="mt-1 divide-y divide-gray-100 dark:divide-gray-800">
                {tags.map((tag) => {
                  const link = assigned.get(tag.id)
                  const note = notes[tag.id] ?? link?.note ?? ''
                  return (
                    <li key={tag.id} className="py-2">
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={!!link}
                          disabled={busy}
                          onChange={(e) => (e.target.checked ? setTag.mutate({ tagId: tag.id, note }) : unsetTag.mutate(tag.id))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="text-sm font-medium">{tag.label}</span>
                          {link?.source === 'auto' && (
                            <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" title="Posée par la règle automatique : elle partira d’elle-même si les données changent. Décoche-la si tu n’es pas d’accord.">
                              automatique
                            </span>
                          )}
                          {tag.auto_rule && link?.source === 'manuel' && (
                            <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-gray-800 dark:text-gray-300" title="Posée à la main : le recalcul automatique n’y touche pas.">
                              choisie à la main
                            </span>
                          )}
                          {!link && excluded.has(tag.id) && (
                            <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-gray-800 dark:text-gray-300" title="Tu l’as retirée : le recalcul automatique ne la reposera pas.">
                              retirée à la main
                            </span>
                          )}
                          {tag.description && <span className="block text-xs text-gray-600 dark:text-gray-400">{tag.description}</span>}
                          {tag.auto_rule && <span className="block text-xs text-gray-500 dark:text-gray-500">Règle automatique : {tag.auto_rule}</span>}
                        </span>
                        {tag.auto_rule && (link?.source === 'manuel' || (!link && excluded.has(tag.id))) && (
                          <button
                            type="button"
                            disabled={busy}
                            title="Oublie ton choix : la règle automatique décide de nouveau pour cette société."
                            className="shrink-0 text-xs text-blue-600 hover:underline disabled:opacity-50 dark:text-blue-400"
                            onClick={(e) => {
                              e.preventDefault()
                              resetTag.mutate(tag.id)
                            }}
                          >
                            Laisser l’appli décider
                          </button>
                        )}
                        {!tag.is_system && (
                          <button
                            type="button"
                            disabled={busy}
                            className="text-xs text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                            onClick={(e) => {
                              e.preventDefault()
                              if (window.confirm(`Supprimer l’étiquette « ${tag.label} » ? Elle sera retirée de ${tag.company_count} société(s).`)) deleteTag.mutate(tag.id)
                            }}
                          >
                            Supprimer
                          </button>
                        )}
                      </label>
                      {link && (
                        <div className="mt-1.5 flex items-center gap-2 pl-6">
                          <Input
                            value={note}
                            maxLength={500}
                            onChange={(e) => setNotes((previous) => ({ ...previous, [tag.id]: e.target.value }))}
                            placeholder="Pourquoi cette étiquette ? (facultatif)"
                            aria-label={`Pourquoi ${tag.label}`}
                          />
                          {note !== (link.note ?? '') && (
                            <Button variant="secondary" disabled={busy} onClick={() => setTag.mutate({ tagId: tag.id, note })}>
                              Enregistrer
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
      <form
        className="mt-4 space-y-2 border-t border-gray-200 pt-3 dark:border-gray-800"
        onSubmit={(e) => {
          e.preventDefault()
          if (newLabel.trim() !== '') createTag.mutate()
        }}
      >
        <p className="text-sm font-medium">Créer ma propre étiquette</p>
        <Input value={newLabel} maxLength={80} onChange={(e) => setNewLabel(e.target.value)} placeholder="Nom : À surveiller, Dossier 2027…" aria-label="Nom de la nouvelle étiquette" />
        <Input value={newDescription} maxLength={500} onChange={(e) => setNewDescription(e.target.value)} placeholder="Ce qu’elle veut dire (facultatif)" aria-label="Description de la nouvelle étiquette" />
        <Button type="submit" variant="secondary" disabled={busy || newLabel.trim() === ''}>
          Créer et poser sur {symbol}
        </Button>
      </form>
    </Modal>
  )
}
