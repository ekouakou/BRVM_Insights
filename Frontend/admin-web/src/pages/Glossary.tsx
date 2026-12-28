import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { GLOSSARY, GLOSSARY_CATEGORIES, type Better, type GlossaryCategoryId, type GlossaryEntry } from '../lib/glossary'
import { Card, Input } from '../components/ui'

const BETTER: Record<Better, { label: string; className: string }> = {
  bas: { label: 'Plus bas = mieux', className: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  haut: { label: 'Plus haut = mieux', className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  depend: { label: 'Ça dépend', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
}

/** Recherche tolérante : sans accents, sans majuscules, apostrophes unifiées. */
function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").toLowerCase()
}

/** Chaque mot cherché doit apparaître : « dette exploitation » trouve « Dettes d’exploitation ». */
function matches(entry: GlossaryEntry, needle: string) {
  if (needle === '') return true
  const haystack = normalize([entry.term, ...(entry.aka ?? []), entry.definition].join(' '))
  return needle.split(/\s+/).every((word) => haystack.includes(word))
}

function Entry({ entry, open, onToggle }: { entry: GlossaryEntry; open: boolean; onToggle: (open: boolean) => void }) {
  const better = entry.better ? BETTER[entry.better] : null
  return (
    <details
      id={entry.id}
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
      className="scroll-mt-4 rounded-lg border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-950"
    >
      <summary className="cursor-pointer list-none px-4 py-3 marker:content-none">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-base font-semibold">{entry.term}</h3>
          {better && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${better.className}`}>{better.label}</span>}
          {entry.aka && <span className="text-xs text-gray-500 dark:text-gray-400">{entry.aka.join(' · ')}</span>}
        </div>
        <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{entry.definition}</p>
      </summary>
      <div className="space-y-3 border-t border-gray-100 px-4 py-3 text-sm dark:border-gray-800">
        {entry.formula && (
          <p>
            <span className="font-medium">Calcul : </span>
            <span className="rounded bg-gray-100 px-1.5 py-0.5 dark:bg-gray-800">{entry.formula}</span>
          </p>
        )}
        {entry.betterNote && (
          <p>
            <span className="font-medium">Bas ou haut ? </span>
            {entry.betterNote}
          </p>
        )}
        <div>
          <p className="font-medium">Comment le lire</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-gray-700 dark:text-gray-300">
            {entry.read.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        {entry.example && (
          <p>
            <span className="font-medium">Exemple : </span>
            {entry.example}
          </p>
        )}
        {entry.trap && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <span className="font-medium">Le piège : </span>
            {entry.trap}
          </p>
        )}
        {entry.where && (
          <p className="text-gray-600 dark:text-gray-400">
            Où le voir :{' '}
            <Link to={entry.where.to} className="font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">
              {entry.where.label}
            </Link>
          </p>
        )}
      </div>
    </details>
  )
}

/** Le dictionnaire de l'investisseur : chaque indicateur de l'application, en langage simple. */
export function Glossary() {
  const { hash } = useLocation()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<GlossaryCategoryId | 'tout'>('tout')
  const [opened, setOpened] = useState<Set<string>>(() => new Set(hash ? [hash.slice(1)] : []))

  // Un lien « /dictionnaire#per » ouvre directement la fiche et l'amène à l'écran.
  useEffect(() => {
    if (!hash) return
    const id = hash.slice(1)
    setOpened((previous) => new Set(previous).add(id))
    document.getElementById(id)?.scrollIntoView?.({ block: 'start' })
  }, [hash])

  const needle = normalize(query.trim())
  const groups = useMemo(
    () =>
      GLOSSARY_CATEGORIES.filter((c) => category === 'tout' || c.id === category)
        .map((c) => ({ ...c, entries: GLOSSARY.filter((e) => e.category === c.id && matches(e, needle)) }))
        .filter((g) => g.entries.length > 0),
    [category, needle],
  )
  const found = groups.reduce((total, g) => total + g.entries.length, 0)
  // Une recherche qui ne laisse que quelques fiches les montre dépliées : c'est ce qu'on cherchait.
  const autoOpen = needle !== '' && found <= 3

  const toggle = (id: string, open: boolean) =>
    setOpened((previous) => {
      if (previous.has(id) === open) return previous
      const next = new Set(previous)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${
      active
        ? 'border-blue-600 bg-blue-600 text-white'
        : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
    }`

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Dictionnaire de l’investisseur</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          {GLOSSARY.length} termes de la bourse et des comptes d’entreprise expliqués simplement : ce que c’est, comment on le calcule, s’il vaut mieux qu’il soit bas ou
          haut, et le piège à éviter.
        </p>
      </div>

      <Card>
        <p className="text-sm font-medium">Trois règles avant de lire un chiffre</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
          <li>Un indicateur seul ne décide de rien : croise toujours le prix (PER), ce que ça rapporte (rendement), la solidité (dette, ROE) et la liquidité.</li>
          <li>Compare ce qui est comparable : une société à son secteur et à son propre passé, jamais une banque à une plantation.</li>
          <li>Un chiffre extrême (PER de 300, rendement de 20 %) est plus souvent une anomalie à comprendre qu’une occasion à saisir.</li>
        </ul>
      </Card>

      <div className="space-y-3">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Chercher un terme : PER, dette d’exploitation, créances, RSI…"
          aria-label="Chercher un terme"
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(category === 'tout')} aria-pressed={category === 'tout'} onClick={() => setCategory('tout')}>
            Tout
          </button>
          {GLOSSARY_CATEGORIES.map((c) => (
            <button key={c.id} type="button" className={chip(category === c.id)} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        {needle !== '' && (
          <p className="text-sm text-gray-600 dark:text-gray-400" role="status">
            {found === 0 ? 'Aucun terme ne correspond.' : `${found} terme${found > 1 ? 's' : ''} trouvé${found > 1 ? 's' : ''}.`}
          </p>
        )}
      </div>

      {found === 0 && (
        <Card>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Essaie un autre mot, ou retire le filtre de famille. Si un indicateur de l’application manque ici, c’est un oubli à signaler.
          </p>
        </Card>
      )}

      {groups.map((group) => (
        <section key={group.id} className="space-y-2">
          <div>
            <h2 className="text-lg font-semibold">{group.label}</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">{group.intro}</p>
          </div>
          {group.entries.map((entry) => (
            <Entry key={entry.id} entry={entry} open={autoOpen || opened.has(entry.id)} onToggle={(open) => toggle(entry.id, open)} />
          ))}
        </section>
      ))}

      <p className="text-xs text-gray-500 dark:text-gray-400">
        Ces explications servent à comprendre les indicateurs. Elles ne sont pas un conseil d’investissement : les repères chiffrés sont des ordres de
        grandeur, à adapter au secteur et au moment.
      </p>
    </div>
  )
}
