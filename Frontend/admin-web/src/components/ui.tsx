import { Children, isValidElement, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import ReactSelect from 'react-select'

/**
 * Icône « ? » avec une bulle d'aide au survol/focus — pensée pour les
 * en-têtes de colonnes de tableau (uppercase + tracking-wide), d'où le
 * reset explicite de ces styles sur le texte de la bulle. `title` fait
 * aussi doubler l'info en tooltip natif (lecteurs d'écran, mobile).
 */
export function HelpTooltip({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={`group relative inline-flex align-middle ${className}`}>
      <span
        tabIndex={0}
        role="button"
        aria-label={text}
        title={text}
        className="inline-flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full border border-gray-300 text-[9px] font-semibold leading-none text-gray-400 hover:border-gray-400 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:border-gray-600 dark:text-gray-500 dark:hover:border-gray-400 dark:hover:text-gray-300"
      >
        ?
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-60 -translate-x-1/2 rounded-md border border-gray-200 bg-white p-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-gray-700 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
      >
        {text}
      </span>
    </span>
  )
}

/** En-tête de colonne de tableau cliquable (tri asc/desc) avec bulle d'aide optionnelle — utiliser avec lib/sort.ts. */
export function SortableTh({
  label,
  help,
  align = 'right',
  active,
  dir,
  onClick,
}: {
  label: string
  help?: string
  align?: 'left' | 'right'
  active: boolean
  dir: 'asc' | 'desc'
  onClick: () => void
}) {
  return (
    <th className={`pb-2 pr-3 ${align === 'right' ? 'text-right' : ''}`}>
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        {help && <HelpTooltip text={help} />}
        <button
          type="button"
          onClick={onClick}
          title={`Trier par ${label}`}
          className={`inline-flex items-center gap-1 normal-case tracking-normal hover:text-gray-700 dark:hover:text-gray-200 ${active ? 'text-gray-700 dark:text-gray-200' : ''}`}
        >
          {label}
          <span aria-hidden="true" className="text-[9px]">{active ? (dir === 'desc' ? '▼' : '▲') : '⇅'}</span>
        </button>
      </span>
    </th>
  )
}

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-line bg-surface p-4 shadow-sm md:p-5 ${className}`}>
      {title && <h2 className="mb-4 text-base font-semibold text-ink">{title}</h2>}
      {children}
    </div>
  )
}

/** Carré graphite de la marque, avec son point vert citron. */
export function BrandMark() {
  return (
    <span aria-hidden="true" className="relative grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-primary font-bold text-on-primary shadow-sm">
      E
      <span className="absolute right-1.5 top-1.5 h-[6px] w-[6px] rounded-[2px] bg-signal-bright" />
    </span>
  )
}

/** Petit indicateur de statut de mise en forme markdown, affiché dans les listes. */
export function MarkdownBadge({ status }: { status: 'processing' | 'success' | 'failed' | null }) {
  if (!status) return null
  const config = {
    processing: { label: 'MD…', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
    success: { label: 'MD ✓', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
    failed: { label: 'MD ✗', className: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
  }[status]
  return (
    <span
      className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${config.className}`}
      title={`Markdown : ${status === 'processing' ? 'formatage en cours' : status === 'success' ? 'formaté' : 'échec du formatage'}`}
    >
      {config.label}
    </span>
  )
}

/** Petit indicateur du nombre d'analyses IA déjà effectuées (et des modèles utilisés), affiché dans les listes. */
export function AnalysisBadge({ count, models }: { count: number; models: string[] }) {
  if (!count) return null
  return (
    <span
      className="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-gray-200 text-gray-800 dark:bg-gray-800 dark:text-gray-200"
      title={`Analysé ${count} fois par l'IA — modèle(s) : ${models.join(', ')}`}
    >
      {`IA ×${count}`}
    </span>
  )
}

export function StatTile({
  label,
  value,
  tone = 'default',
  tooltip,
}: {
  label: string
  value: ReactNode
  tone?: 'default' | 'positive' | 'negative'
  /** Explication du calcul effectué, affichée au survol (infobulle native) — utile pour les ratios dont la formule n'est pas évidente (PER, PBR, ROE...). */
  tooltip?: string
}) {
  const toneClass =
    tone === 'positive' ? 'text-emerald-600 dark:text-emerald-400'
    : tone === 'negative' ? 'text-red-600 dark:text-red-400'
    : 'text-gray-900 dark:text-gray-100'

  return (
    <div
      className={`rounded-lg border border-line bg-surface p-4 shadow-sm ${tooltip ? 'cursor-help' : ''}`}
      title={tooltip}
    >
      <div className="text-xs text-gray-500 dark:text-gray-400">
        {label}
        {tooltip && <span className="ml-1 text-gray-400 dark:text-gray-500">ⓘ</span>}
      </div>
      <div className={`mt-1 text-2xl font-bold leading-tight tracking-tight tabular-nums ${toneClass}`}>{value}</div>
    </div>
  )
}

export function LoadingState({ label = 'Chargement…' }: { label?: string }) {
  return <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {message}
    </div>
  )
}

export function Table({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-[12px] border border-line">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line bg-surface-2 text-xs text-ink-3">
            {headers.map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">{children}</tbody>
      </table>
    </div>
  )
}

export function Button({
  children,
  onClick,
  disabled,
  variant = 'primary',
  type = 'button',
  title,
}: {
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  variant?: 'primary' | 'secondary'
  type?: 'button' | 'submit'
  title?: string
}) {
  const base = 'rounded-md px-4 py-2 text-sm transition-colors active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50'
  const styles =
    variant === 'primary'
      ? 'border border-primary bg-primary font-semibold text-on-primary shadow-sm hover:opacity-90'
      : 'border border-line bg-surface font-medium text-ink shadow-sm hover:border-gray-300 hover:bg-surface-2 dark:hover:border-gray-700'

  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={`${base} ${styles}`}>
      {children}
    </button>
  )
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-md border border-gray-300 bg-surface px-3 py-2 text-sm text-ink focus:border-signal dark:border-gray-700 dark:bg-surface-2 ${props.className ?? ''}`}
    />
  )
}

export function Modal({ title, onClose, wide = false, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className={`max-h-[88vh] w-full overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-xl md:p-6 ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-md p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/**
 * Notation par étoiles (1-5), utilisée sur l'historique des analyses IA.
 * `onChange` absent = lecture seule (étoiles non cliquables) ; sinon chaque
 * étoile déclenche immédiatement `onChange` (pas de bouton "valider" séparé).
 */
export function StarRating({
  value,
  onChange,
  size = 'sm',
}: {
  value: number | null
  onChange?: (rating: number) => void
  size?: 'sm' | 'md'
}) {
  const textSize = size === 'md' ? 'text-lg' : 'text-sm'
  return (
    <div className="flex items-center gap-0.5" role={onChange ? 'radiogroup' : undefined} aria-label="Note">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={!onChange}
          onClick={(e) => {
            e.stopPropagation()
            onChange?.(star)
          }}
          aria-label={`${star} étoile${star > 1 ? 's' : ''}`}
          aria-pressed={value !== null && star <= value}
          className={`leading-none ${textSize} ${onChange ? 'cursor-pointer' : 'cursor-default'} ${
            value !== null && star <= value
              ? 'text-amber-400'
              : 'text-gray-300 dark:text-gray-700' + (onChange ? ' hover:text-amber-300' : '')
          }`}
        >
          ★
        </button>
      ))}
    </div>
  )
}

/** Barre d'onglets simple (onglet actif posé en relief) — bascule entre plusieurs vues au sein d'une même page, sans changer de route. */
export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: string; label: string; highlight?: boolean }[]
  active: string
  onChange: (id: string) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)

  // Onglet actif ramené dans la partie visible (lien direct vers le dernier
  // onglet sur téléphone). scrollLeft et non scrollIntoView, qui ferait aussi
  // défiler la page.
  useEffect(() => {
    const list = listRef.current
    const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!list || !tab) return
    const listBox = list.getBoundingClientRect()
    const tabBox = tab.getBoundingClientRect()
    if (tabBox.left < listBox.left) list.scrollLeft -= listBox.left - tabBox.left
    else if (tabBox.right > listBox.right) list.scrollLeft += tabBox.right - listBox.right
  }, [active])

  return (
    // Téléphone : défilement horizontal ; écran large : retour à la ligne.
    <div
      ref={listRef}
      role="tablist"
      className="flex gap-0.5 overflow-x-auto rounded-[12px] border border-line bg-sunken p-1 md:flex-wrap md:overflow-x-visible"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-3 py-1.5 text-sm transition-colors ${
            active === tab.id
              ? 'border-line bg-surface font-semibold text-ink shadow-sm'
              : tab.highlight
                ? 'border-transparent font-medium text-amber-700 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-300'
                : 'border-transparent font-medium text-ink-3 hover:text-ink'
          }`}
        >
          {tab.highlight && <span aria-hidden="true">★</span>}
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Bloc d'explication repliable — "à quoi sert cet écran / comment lire ces
 * résultats", affiché sous les onglets. Replié par défaut pour ne pas
 * regonfler la page (l'intérêt des onglets est justement de gagner de la
 * place) ; ouvert au clic pour l'utilisateur qui a besoin du contexte.
 * `<details>` natif : accessible et sans état React à gérer.
 */
export function InfoPanel({ title = 'Comment lire cet écran ?', children }: { title?: string; children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-line bg-surface-2">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-medium text-gray-700 marker:content-none dark:text-gray-300">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-signal-line bg-signal-soft text-[10px] font-bold text-signal">
          ?
        </span>
        {title}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ml-auto h-4 w-4 shrink-0 text-gray-400 transition-transform group-open:rotate-180"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </summary>
      <div className="flex flex-col gap-2 border-t border-gray-200 px-4 py-3 text-sm leading-relaxed text-gray-600 dark:border-gray-800 dark:text-gray-300">
        {children}
      </div>
    </details>
  )
}

/**
 * Aplati les enfants d'un <option> JSX en libellé texte — les templates du
 * type {c.symbol} — {c.name} arrivent en tableau de chaînes/nombres.
 */
function optionLabel(children: ReactNode): string {
  return Children.toArray(children)
    .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
    .join('')
    .trim()
}

/**
 * Liste déroulante avec recherche intégrée (façon Select2) sur TOUTE
 * l'application (demande utilisateur) : ce composant garde l'API du
 * <select> natif (children <option>, onChange avec e.target.value) mais
 * rend un react-select — les 40+ appels existants basculent sans être
 * modifiés. L'<option value=""> devient le placeholder ET rend le champ
 * effaçable (croix) ; sans option vide, pas de croix (une valeur est
 * toujours choisie). Seul e.target.value est fourni au onChange — c'est le
 * seul champ utilisé par l'app (vérifié sur tous les appels le 12/08/2026).
 */
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { value, defaultValue, onChange, disabled, children } = props

  const options: SearchableSelectOption[] = []
  let placeholder = '— Choisir —'
  let hasEmptyOption = false
  Children.forEach(children, (child) => {
    if (!isValidElement(child) || child.type !== 'option') return
    const childProps = child.props as { value?: string | number; children?: ReactNode }
    const optValue = String(childProps.value ?? '')
    const label = optionLabel(childProps.children)
    if (optValue === '') {
      hasEmptyOption = true
      if (label !== '') placeholder = label
    } else {
      options.push({ value: optValue, label })
    }
  })

  // Support du mode non contrôlé (defaultValue) — un seul usage dans l'app,
  // mais autant respecter le contrat du <select> natif.
  const [internalValue, setInternalValue] = useState(defaultValue !== undefined ? String(defaultValue) : '')
  const current = value !== undefined ? String(value) : internalValue
  const selected = options.find((o) => o.value === current) ?? null

  return (
    <ReactSelect<SearchableSelectOption>
      unstyled
      options={options}
      value={selected}
      isDisabled={disabled}
      onChange={(opt) => {
        const v = opt?.value ?? ''
        if (value === undefined) setInternalValue(v)
        // Événement synthétique minimal : seuls target.value est consommé
        // par les appels existants (vérifié) — pas un vrai ChangeEvent.
        onChange?.({ target: { value: v } } as unknown as React.ChangeEvent<HTMLSelectElement>)
      }}
      placeholder={placeholder}
      isClearable={hasEmptyOption}
      noOptionsMessage={() => 'Aucun résultat'}
      classNames={selectClassNames}
    />
  )
}

export interface SearchableSelectOption {
  value: string
  label: string
}

/** Styles partagés Select/SearchableSelect (react-select unstyled + Tailwind, mode sombre compris). */
const selectClassNames = {
  control: ({ isFocused }: { isFocused: boolean }) =>
    `w-full rounded-md border px-3 py-1 text-sm bg-surface dark:bg-surface-2 dark:text-gray-100 ${
      isFocused ? 'border-signal ring-3 ring-signal-soft' : 'border-gray-300 dark:border-gray-700'
    }`,
  placeholder: () => 'text-gray-400 dark:text-gray-500',
  input: () => 'text-sm dark:text-gray-100',
  menu: () => 'mt-1 rounded-md border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800 z-50',
  menuList: () => 'max-h-60 overflow-y-auto py-1',
  option: ({ isFocused, isSelected }: { isFocused: boolean; isSelected: boolean }) =>
    `px-3 py-1.5 text-sm cursor-pointer ${
      isSelected
        ? 'bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white'
        : isFocused
          ? 'bg-gray-100 dark:bg-gray-700 dark:text-gray-100'
          : 'text-gray-700 dark:text-gray-200'
    }`,
  noOptionsMessage: () => 'px-3 py-2 text-sm text-gray-400 dark:text-gray-500',
  clearIndicator: () => 'px-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer',
  dropdownIndicator: () => 'px-1 text-gray-400',
  indicatorSeparator: () => 'hidden',
  singleValue: () => 'dark:text-gray-100',
}

/**
 * Variante à API directe (options en tableau, onChange(value)) — utilisée
 * par les sélecteurs longs déjà migrés (entreprises, secteurs, types).
 */
export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = '— Choisir —',
  isClearable = true,
}: {
  options: SearchableSelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  isClearable?: boolean
}) {
  const selected = options.find((o) => o.value === value) ?? null
  return (
    <ReactSelect<SearchableSelectOption>
      unstyled
      options={options}
      value={selected}
      onChange={(opt) => onChange(opt?.value ?? '')}
      placeholder={placeholder}
      isClearable={isClearable}
      noOptionsMessage={() => 'Aucun résultat'}
      classNames={selectClassNames}
    />
  )
}
