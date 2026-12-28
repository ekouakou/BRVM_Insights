import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import { Link, useLocation } from 'react-router-dom'
import { STUDY_GUIDES, TAG_FAMILIES, type StudyGuide } from '../lib/companyGuides'
import { errorMessage, reportActionError } from '../lib/toast'
import type { CompanyTag, CompanyTagLink } from '../lib/types'
import { COMPANY_TAGS_ENDPOINT, COMPANY_TAGS_KEY, useCompanyTags } from '../lib/useCompanyTags'
import { TagBadge } from '../components/CompanyTags'
import { Button, Card, ErrorState, LoadingState } from '../components/ui'

function Bullets({ title, items, tone = '' }: { title: string; items: string[]; tone?: string }) {
  return (
    <div className={tone}>
      <p className="text-sm font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

function Guide({ guide }: { guide: StudyGuide }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-800 dark:text-gray-200">{guide.essence}</p>
      <Bullets title="À quoi on la reconnaît" items={guide.recognize} />
      <div>
        <p className="text-sm font-medium">Les questions à se poser, dans l’ordre</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
          {guide.study.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </div>
      <div>
        <p className="text-sm font-medium">Les indicateurs qui comptent</p>
        <ul className="mt-1 space-y-1 text-sm text-gray-700 dark:text-gray-300">
          {guide.indicators.map((indicator) => (
            <li key={indicator.label}>
              {indicator.glossaryId ? (
                <Link to={`/dictionnaire#${indicator.glossaryId}`} className="font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">
                  {indicator.label}
                </Link>
              ) : (
                <span className="font-medium">{indicator.label}</span>
              )}{' '}
              — {indicator.hint}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Bullets title="Quand s’y intéresser" items={guide.buy} />
        <Bullets title="Quand s’en méfier ou alléger" items={guide.sell} />
      </div>
      <div className="rounded-md bg-amber-50 px-3 py-2 dark:bg-amber-950/40">
        <Bullets title="Les pièges" items={guide.traps} />
      </div>
      <p className="text-sm text-gray-700 dark:text-gray-300">
        <span className="font-medium">Sur notre marché : </span>
        {guide.brvm}
      </p>
    </div>
  )
}

function TagCard({ tag, links }: { tag: CompanyTag; links: CompanyTagLink[] }) {
  const guide = STUDY_GUIDES[tag.code]
  return (
    <section id={tag.code} className="scroll-mt-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-950">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{tag.label}</h3>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          {links.length === 0 ? 'aucune société' : `${links.length} société${links.length > 1 ? 's' : ''}`}
        </span>
      </div>
      {tag.description && <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{tag.description}</p>}
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {tag.auto_rule ? (
          <>
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">Automatique</span> {tag.auto_rule}
          </>
        ) : (
          'Étiquette posée à la main : aucune donnée ne permet de la décider de façon fiable.'
        )}
      </p>
      {links.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label={`Sociétés étiquetées ${tag.label}`}>
          {links.map((link) => (
            <Link
              key={link.company_id}
              to={`/company?symbol=${link.symbol}`}
              title={`${link.company_name}${link.note ? ` — ${link.note}` : ''}`}
              className="rounded border border-gray-200 px-1.5 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              {link.symbol}
            </Link>
          ))}
        </div>
      )}
      {guide ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-blue-600 dark:text-blue-400">Guide d’étude</summary>
          <div className="mt-3">
            <Guide guide={guide} />
          </div>
        </details>
      ) : (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Étiquette personnelle : pas de guide d’étude.</p>
      )}
    </section>
  )
}

/** Les types d'entreprise, la façon d'étudier chacun, et les sociétés qui en relèvent. */
export function StudyGuides() {
  const { hash } = useLocation()
  const { overview, isLoading, error } = useCompanyTags()
  const queryClient = useQueryClient()
  const [recomputed, setRecomputed] = useState<string | null>(null)
  const recompute = useMutation({
    mutationFn: () => callApi<{ added: number; removed: number; updated: number; skipped: string[] }>(COMPANY_TAGS_ENDPOINT, 'recompute', {}),
    onSuccess: (summary) => {
      const changed = summary.added + summary.removed + summary.updated
      setRecomputed(
        changed === 0
          ? 'Tout était déjà à jour.'
          : `${summary.added} étiquette${summary.added > 1 ? 's' : ''} posée${summary.added > 1 ? 's' : ''}, ${summary.removed} retirée${summary.removed > 1 ? 's' : ''}, ${summary.updated} raison${summary.updated > 1 ? 's' : ''} mise${summary.updated > 1 ? 's' : ''} à jour.`,
      )
      queryClient.invalidateQueries({ queryKey: COMPANY_TAGS_KEY })
    },
    onError: reportActionError,
  })

  // « /guides#cyclique » déplie le guide demandé et l'amène à l'écran, une fois la liste chargée.
  useEffect(() => {
    if (!hash || isLoading) return
    const target = document.getElementById(hash.slice(1))
    const details = target?.querySelector('details')
    if (details) details.open = true
    target?.scrollIntoView?.({ block: 'start' })
  }, [hash, isLoading, overview.tags.length])

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Guides d’étude par type d’entreprise</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          On n’étudie pas une banque comme une plantation, ni une valeur de rendement comme une société en redressement. Chaque étiquette a son guide : quoi regarder,
          dans quel ordre, et où l’on se trompe le plus souvent.
        </p>
      </div>

      <Card>
        <p className="text-sm font-medium">Comment s’en servir</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
          <li>
            Ouvre une société dans le <Link to="/company" className="text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">Tableau de bord entreprise</Link> : ses
            étiquettes sont sous son nom. Certaines sont proposées d’office à partir de sa fiche ; ajoute, retire ou crée les tiennes.
          </li>
          <li>Lis le guide de chacune de ses étiquettes. Une société en porte souvent plusieurs : une plantation est à la fois cyclique, liée à une matière première et saisonnière.</li>
          <li>Réponds aux questions dans l’ordre, avec les chiffres du tableau de bord. Les indicateurs renvoient au dictionnaire.</li>
        </ol>
      </Card>

      <Card>
        <p className="text-sm font-medium">Des étiquettes qui suivent les données</p>
        <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
          Les étiquettes marquées « Automatique » sont recalculées une fois par jour : une société devenue peu liquide, passée en perte ou dont le rendement a
          baissé change d’étiquette toute seule. Ce que tu poses ou retires à la main n’est jamais modifié par ce recalcul.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={recompute.isPending} onClick={() => recompute.mutate()}>
            {recompute.isPending ? 'Recalcul…' : 'Recalculer maintenant'}
          </Button>
          {recomputed && (
            <span className="text-sm text-gray-600 dark:text-gray-400" role="status">
              {recomputed}
            </span>
          )}
        </div>
      </Card>

      {isLoading && <LoadingState />}
      {error && <ErrorState message={errorMessage(error)} />}

      {TAG_FAMILIES.map((family) => {
        const tags = overview.tags.filter((t) => t.family === family.id)
        if (tags.length === 0) return null
        return (
          <section key={family.id} className="space-y-2">
            <div>
              <h2 className="text-lg font-semibold">{family.label}</h2>
              <p className="text-sm text-gray-600 dark:text-gray-400">{family.intro}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <TagBadge key={tag.id} tag={tag} />
                ))}
              </div>
            </div>
            {tags.map((tag) => (
              <TagCard key={tag.id} tag={tag} links={overview.links.filter((l) => l.tag_id === tag.id)} />
            ))}
          </section>
        )
      })}

      <p className="text-xs text-gray-500 dark:text-gray-400">
        Ces guides sont une méthode d’étude, pas un conseil d’investissement. Une étiquette automatique applique une règle simple à des chiffres relevés : elle peut se
        tromper, vérifie-la avant de t’y fier.
      </p>
    </div>
  )
}
