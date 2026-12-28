import { useMemo, useState, type ReactNode } from 'react'
import type { Company } from '../lib/types'
import type { CompanySector } from '../lib/companyGroups'
import { Input } from './ui'

function matchesQuery(c: Company, query: string): boolean {
  if (!query.trim()) return true
  const q = query.trim().toLowerCase()
  return c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
}

/**
 * Une carte d'entreprise dans un carousel — sélection unique (`color` non
 * fourni, style "actif" générique gris, comme les onglets/boutons de
 * l'appli) ou sélection multiple (`color` fourni par useCompanyColors,
 * une couleur distincte par entreprise sélectionnée, réutilisée ensuite
 * dans les graphes de comparaison).
 */
function CompanyCard({
  company,
  selected,
  color,
  onClick,
  title,
  marker,
}: {
  company: Company
  selected: boolean
  color?: string
  onClick: () => void
  title?: string
  marker?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`w-28 shrink-0 snap-start rounded-lg border px-3 py-2 text-left transition-colors ${
        selected
          ? color
            ? 'text-white'
            : 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
          : 'border-gray-300 text-gray-700 hover:border-gray-400 dark:border-gray-700 dark:text-gray-200 dark:hover:border-gray-500'
      }`}
      style={selected && color ? { backgroundColor: color, borderColor: color } : undefined}
    >
      <div className="flex items-center gap-1 text-sm font-semibold">
        {company.symbol}
        {marker}
      </div>
      <div className={`truncate text-xs ${selected ? 'text-white/80' : 'text-gray-500 dark:text-gray-400'}`}>{company.name}</div>
    </button>
  )
}

/**
 * Carousel horizontal à sélection UNIQUE — remplace un menu déroulant
 * d'entreprise par des cartes cliquables qui défilent horizontalement
 * (glisser/molette/tactile), avec un champ de recherche pour sauter
 * directement à un symbole ou un nom parmi la cote entière plutôt que de
 * tout faire défiler à l'œil.
 */
export function CompanyCarousel({
  companies,
  selectedId,
  onSelect,
  placeholder = 'Rechercher un symbole ou un nom…',
}: {
  companies: Company[]
  selectedId: number | null
  onSelect: (id: number) => void
  placeholder?: string
}) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => companies.filter((c) => matchesQuery(c, query)), [companies, query])

  return (
    <div className="flex flex-col gap-2">
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} className="max-w-xs" />
      {filtered.length === 0 ? (
        <p className="text-xs text-gray-400 dark:text-gray-500">Aucune entreprise ne correspond à « {query} ».</p>
      ) : (
        <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-2">
          {filtered.map((c) => (
            <CompanyCard key={c.company_id} company={c} selected={selectedId === c.company_id} onClick={() => onSelect(c.company_id)} />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Variante multi-sélection, regroupée par secteur (voir
 * groupCompaniesBySector) : chaque secteur devient sa propre rangée
 * défilant horizontalement, plutôt qu'une grille qui s'enroule sur
 * plusieurs lignes — remplace les grilles de pills des écrans de
 * comparaison (Statistiques, Comparaison), mêmes couleurs par entreprise
 * (colorFor) pour rester cohérent avec les graphes qui suivent.
 */
export function CompanyCarouselGroup({
  sectors,
  unclassified,
  selectedIds,
  onToggle,
  colorFor,
  renderMarker,
  getTitle,
}: {
  sectors: CompanySector[]
  unclassified: Company[]
  selectedIds: number[]
  onToggle: (id: number) => void
  colorFor: (companyId: number, selection?: number[]) => string
  /** Marqueur optionnel affiché à côté du symbole (ex. "aucun rapport traité" sur l'écran Comparaison). */
  renderMarker?: (c: Company) => ReactNode
  getTitle?: (c: Company) => string | undefined
}) {
  const groups: { name: string; members: Company[] }[] = [
    ...sectors,
    ...(unclassified.length > 0 ? [{ name: 'Secteur non renseigné', members: unclassified }] : []),
  ]

  if (groups.length === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">Aucune entreprise disponible.</p>
  }

  return (
    <div className="flex max-h-80 flex-col gap-3 overflow-y-auto rounded-md border border-gray-200 p-3 dark:border-gray-800">
      {groups.map((group) => (
        <div key={group.name}>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{group.name}</div>
          <div className="flex snap-x gap-2 overflow-x-auto pb-1">
            {group.members.map((c) => (
              <CompanyCard
                key={c.company_id}
                company={c}
                selected={selectedIds.includes(c.company_id)}
                color={colorFor(c.company_id, selectedIds)}
                onClick={() => onToggle(c.company_id)}
                title={getTitle?.(c)}
                marker={renderMarker?.(c)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
