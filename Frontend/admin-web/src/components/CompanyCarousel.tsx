import { useMemo, useState, type ReactNode } from 'react'
import { fmt, fmtCompact } from '../lib/format'
import type { Company, CompanyKeyFigures } from '../lib/types'
import { latestQuote, useCompanyKeyFigures } from '../lib/useCompanyKeyFigures'
import { COMPANY_SORTS, isExceptionalYield, perVsSector, sortCompanies, useCompanySort, type CompanySortContext } from '../lib/companySort'
import type { CompanySector } from '../lib/companyGroups'
import { Input } from './ui'

function matchesQuery(c: Company, query: string): boolean {
  if (!query.trim()) return true
  const q = query.trim().toLowerCase()
  return c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
}

const frDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR') : null)

/** Détail au survol : dates et référence sectorielle, trop longs pour la carte. */
function describe(company: Company, f: CompanyKeyFigures): string {
  return [
    company.name,
    f.quote_date && `Cours du ${frDate(f.quote_date)}`,
    f.valuation_date && `PER et rendement net officiels du bulletin BRVM du ${frDate(f.valuation_date)}`,
    f.per !== null && f.sector_per !== null && `PER médian du secteur : ${fmt(f.sector_per)}`,
    isExceptionalYield(f) && 'Rendement gonflé par un dividende exceptionnel : ne pas en déduire les prochains',
    f.market_cap !== null && `Capitalisation au dernier cours : ${fmt(f.market_cap, 0)} FCFA`,
  ].filter(Boolean).join('\n')
}

function Figure({ label, value, muted, active = false }: { label: string; value: string; muted: string; active?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className={active ? 'font-semibold' : muted}>{label}</dt>
      <dd className={`whitespace-nowrap tabular-nums ${active ? 'font-bold' : 'font-medium'}`}>{value}</dd>
    </div>
  )
}

const signed = (value: number | null | undefined, digits: number) => (value === null || value === undefined ? '—' : `${value > 0 ? '+' : ''}${fmt(value, digits)} %`)

/** Le chiffre qui sert au classement est mis en gras. */
function KeyFigures({ figures, selected, muted, context }: { figures: CompanyKeyFigures; selected: boolean; muted: string; context: CompanySortContext }) {
  const { sort } = context
  const change = figures.variation_percent
  const tone = selected || !change ? '' : change > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
  return (
    <>
      <div className="mt-1.5 flex items-baseline justify-between gap-2 text-xs tabular-nums">
        <span className="whitespace-nowrap font-semibold">{fmt(figures.close_price, 0)}</span>
        {change !== null && <span className={`whitespace-nowrap ${tone}`}>{change > 0 ? '+' : ''}{fmt(change)} %</span>}
      </div>
      <dl className="mt-1 flex flex-col gap-0.5 text-[11px]">
        {sort === 'performance' && <Figure label="Perf." value={signed(context.performance.get(figures.company_id), 1)} muted={muted} active />}
        <Figure label="PER" value={fmt(figures.per, 1)} muted={muted} active={sort === 'per'} />
        {sort === 'per_secteur' && <Figure label="/ secteur" value={signed(perVsSector(figures), 0)} muted={muted} active />}
        <Figure label="Rendement" value={figures.yield_percent === null ? '—' : `${fmt(figures.yield_percent, 1)} %`} muted={muted} active={sort === 'dividende'} />
        <Figure label="Capi." value={figures.market_cap === null ? '—' : fmtCompact(figures.market_cap)} muted={muted} active={sort === 'capitalisation'} />
      </dl>
    </>
  )
}

/** Choix du classement, avec ce sur quoi il porte et la date des chiffres. */
function SortBar({ sorting, scope = '' }: { sorting: ReturnType<typeof useCompanySort>; scope?: string }) {
  const { context, setSort, startDate, endDate, performanceFailed } = sorting
  const current = COMPANY_SORTS.find((s) => s.id === context.sort)!
  const latest = latestQuote(context.figures)
  const time = latest?.updatedAt?.slice(0, 10) === latest?.date && latest?.updatedAt ? ` à ${latest.updatedAt.slice(11, 16)}` : ''
  const quotes = latest && `cours du ${frDate(latest.date)}${time}`
  const valuationDate = [...context.figures.values()].reduce<string | null>((max, f) => (f.valuation_date && f.valuation_date > (max ?? '') ? f.valuation_date : max), null)
  const source =
    context.sort === 'performance'
      ? `du ${frDate(startDate)} au ${frDate(endDate)}`
      : context.sort === 'variation' || context.sort === 'capitalisation'
        ? quotes
        : valuationDate && `bulletin BRVM du ${frDate(valuationDate)}`
  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label="Classer les entreprises" className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-gray-500 dark:text-gray-400">Classer par</span>
        {COMPANY_SORTS.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === context.sort}
            onClick={() => setSort(s.id)}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              s.id === context.sort
                ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
                : 'border-gray-300 text-gray-700 hover:border-gray-400 dark:border-gray-700 dark:text-gray-200 dark:hover:border-gray-500'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {performanceFailed ? (
        <p className="text-xs text-red-600 dark:text-red-400">Performance indisponible pour le moment : entreprises non classées.</p>
      ) : (
        source && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Classées {current.note}
            {scope} · {source}
          </p>
        )
      )}
    </div>
  )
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
  figures,
  context,
}: {
  company: Company
  selected: boolean
  color?: string
  onClick: () => void
  title?: string
  marker?: ReactNode
  figures?: CompanyKeyFigures
  context: CompanySortContext
}) {
  // Carte claire en thème sombre quand elle est sélectionnée sans couleur : le blanc y serait illisible.
  const muted = !selected ? 'text-gray-500 dark:text-gray-400' : color ? 'text-white/80' : 'text-white/80 dark:text-gray-600'
  return (
    <button
      type="button"
      onClick={onClick}
      title={[title, figures && describe(company, figures)].filter(Boolean).join('\n\n') || undefined}
      className={`w-36 shrink-0 snap-start rounded-lg border px-3 py-2 text-left transition-colors ${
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
      <div className={`truncate text-xs ${muted}`}>{company.name}</div>
      {figures && <KeyFigures figures={figures} selected={selected} muted={muted} context={context} />}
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
  const figures = useCompanyKeyFigures()
  const sorting = useCompanySort(figures)
  const filtered = useMemo(
    () => sortCompanies(companies, sorting.context).filter((c) => matchesQuery(c, query)),
    [companies, sorting.context, query],
  )

  // orderKey : changer de classement ramène la rangée au début, là où sont les premières.
  return (
    <div className="flex flex-col gap-2">
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} className="max-w-xs" />
      <SortBar sorting={sorting} />
      {filtered.length === 0 ? (
        <p className="text-xs text-gray-400 dark:text-gray-500">Aucune entreprise ne correspond à « {query} ».</p>
      ) : (
        <div key={sorting.orderKey} className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-2">
          {filtered.map((c) => (
            <CompanyCard
              key={c.company_id}
              company={c}
              selected={selectedId === c.company_id}
              onClick={() => onSelect(c.company_id)}
              figures={figures.get(c.company_id)}
              context={sorting.context}
            />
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
  const figures = useCompanyKeyFigures()
  const sorting = useCompanySort(figures)
  const groups: { name: string; members: Company[] }[] = [
    ...sectors,
    ...(unclassified.length > 0 ? [{ name: 'Secteur non renseigné', members: unclassified }] : []),
  ]

  if (groups.length === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">Aucune entreprise disponible.</p>
  }

  return (
    <div className="flex flex-col gap-2">
      <SortBar sorting={sorting} scope=", dans chaque secteur" />
      <div className="flex max-h-96 flex-col gap-3 overflow-y-auto rounded-md border border-gray-200 p-3 dark:border-gray-800">
        {groups.map((group) => (
          <div key={group.name}>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{group.name}</div>
            <div key={sorting.orderKey} className="flex snap-x gap-2 overflow-x-auto pb-1">
              {sortCompanies(group.members, sorting.context).map((c) => (
                <CompanyCard
                  key={c.company_id}
                  company={c}
                  selected={selectedIds.includes(c.company_id)}
                  color={colorFor(c.company_id, selectedIds)}
                  onClick={() => onToggle(c.company_id)}
                  title={getTitle?.(c)}
                  marker={renderMarker?.(c)}
                  figures={figures.get(c.company_id)}
                  context={sorting.context}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
