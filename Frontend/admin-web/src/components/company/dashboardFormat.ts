/** Mêmes seuils/couleurs que Quotes.tsx et Backtest.tsx (pas de composant Badge partagé dans ce projet, voir les autres pages). */
export function signalBadgeClass(score: number | null) {
  if (score === null) return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  if (score >= 2) return 'bg-emerald-600 text-white'
  if (score === 1) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
  if (score === 0) return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  if (score === -1) return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  return 'bg-red-600 text-white'
}

/**
 * Rang d'une entreprise sur un critère du classement marché, les entreprises
 * non classables (valeur nulle) étant retirées du décompte plutôt que
 * comptées comme des zéros. Retourne null si l'entreprise elle-même n'est
 * pas classable.
 */
export function rankOnRows<T extends { company_id: number }>(
  rows: T[],
  companyId: number | null,
  value: (r: T) => number | null,
): { value: number; rank: number; total: number } | null {
  const ranked = rows
    .map((r) => ({ r, v: value(r) }))
    .filter((x): x is { r: T; v: number } => x.v !== null)
    .sort((a, b) => b.v - a.v)
  const index = ranked.findIndex((x) => x.r.company_id === companyId)
  if (index < 0) return null
  return { value: ranked[index].v, rank: index + 1, total: ranked.length }
}

/** Date courte JJ/MM pour les libellés du bandeau (2026-08-06 → 06/08). */
export function frDate(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

/** « 1er », « 2e »… pour les rangs affichés dans le bandeau. */
export function ordinal(rank: number) {
  return rank === 1 ? '1er' : `${rank}e`
}

export function verdictBadgeClass(verdict: string | null | undefined) {
  switch (verdict) {
    case 'sous-coté':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
    case 'surcoté':
      return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
    case 'correctement valorisé':
      return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
    default:
      return 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
  }
}

/** Couleurs de remplissage (camembert des verdicts) — mêmes teintes que verdictBadgeClass ci-dessus, en hexadécimal pour Recharts. */
export function verdictColor(verdict: string) {
  switch (verdict) {
    case 'sous-coté':
      return 'var(--chart-positive)'
    case 'surcoté':
      return 'var(--chart-negative)'
    case 'correctement valorisé':
      return '#4f46e5'
    default:
      return 'var(--chart-muted)'
  }
}

export function liquidityBadgeClass(liquidity: string | null) {
  switch (liquidity) {
    case 'Élevée':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
    case 'Moyenne':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    case 'Faible':
      return 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
    default:
      return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  }
}

export const ACTION_TYPE_LABELS: Record<string, string> = {
  dividende: 'Dividende',
  augmentation_capital: 'Augm. capital',
  admission: 'Admission',
  assemblee_generale: 'AG',
  autre: 'Autre',
}

export function actionTypeBadgeClass(type: string): string {
  switch (type) {
    case 'dividende':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
    case 'augmentation_capital':
      return 'bg-gray-200 text-gray-800 dark:bg-gray-800 dark:text-gray-200'
    case 'admission':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
    case 'assemblee_generale':
      return 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
    default:
      return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
  }
}

export function pct(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined) return '—'
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`
}

export function toneFor(n: number | null | undefined): 'default' | 'positive' | 'negative' {
  if (n === null || n === undefined || n === 0) return 'default'
  return n > 0 ? 'positive' : 'negative'
}
