export type SortDir = 'asc' | 'desc'

/**
 * Comparateur générique pour le tri de colonnes de tableau : les valeurs
 * manquantes (null/undefined) finissent toujours en dernier, quel que soit
 * le sens du tri — sinon elles « gagneraient » le tri décroissant par
 * simple absence de donnée (un rendement non calculé n'est pas le meilleur
 * rendement).
 */
export function compareNullable(a: number | string | null | undefined, b: number | string | null | undefined, dir: SortDir): number {
  const aNull = a === null || a === undefined
  const bNull = b === null || b === undefined
  if (aNull && bNull) return 0
  if (aNull) return 1
  if (bNull) return -1
  const cmp = typeof a === 'string' || typeof b === 'string' ? String(a).localeCompare(String(b)) : (a as number) - (b as number)
  return dir === 'asc' ? cmp : -cmp
}
