/**
 * Formatage partagé — avant ce fichier, `fmt`/`nf`/`todayIso`/`daysAgoIso`
 * étaient redéfinis à l'identique dans une quinzaine de pages/composants,
 * avec une divergence réelle sur le nombre de décimales par défaut de
 * `fmt` (2 ici, 0 là) qui faisait afficher le même chiffre différemment
 * selon l'écran. Le défaut canonique ici (2) est celui de la majorité des
 * anciennes définitions ; les quelques appels qui comptaient sur un défaut
 * de 0 passent maintenant `0` explicitement, sans changement visuel.
 */

export const nf = new Intl.NumberFormat('fr-FR')

export function fmt(n: number | string | null | undefined, digits = 2): string {
  if (n === null || n === undefined) return '—'
  const num = typeof n === 'string' ? parseFloat(n) : n
  if (Number.isNaN(num)) return '—'
  return num.toLocaleString('fr-FR', { maximumFractionDigits: digits })
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function daysAgoIso(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return d.toISOString().slice(0, 10)
}

/** Formate un montant en unité compacte (Md/M/K) — utile pour des séries qui vont du million au milliard (CA, résultat net...) sur un même axe. */
export function fmtCompact(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Md`
  if (abs >= 1_000_000) return `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  if (abs >= 1_000) return `${(n / 1_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} K`
  return n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
}
