import { useState, type ReactNode } from 'react'

/**
 * Affichage par tranches. Un tableau de 2 000 lignes ou un graphique de
 * 5 000 points fige le navigateur alors que l'œil n'en lit qu'une fraction :
 * on montre une première tranche, le reste vient à la demande. Rien n'est
 * retiré des données, seul l'affichage est progressif.
 */

const linkClass = 'underline underline-offset-2 hover:text-gray-900 dark:hover:text-gray-100'

/**
 * Lignes d'un tableau, par tranches de `pageSize`. `footer` est le pied à
 * placer sous le tableau (null quand tout est déjà affiché).
 */
export function useProgressiveRows<T>(items: T[], pageSize = 100): { visible: T[]; footer: ReactNode } {
  const [shown, setShown] = useState(pageSize)
  const count = Math.min(shown, items.length)
  const visible = count === items.length ? items : items.slice(0, count)
  const footer =
    count < items.length ? (
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <span>{count} lignes affichées sur {items.length}.</span>
        <button type="button" className={linkClass} onClick={() => setShown(count + pageSize)}>Afficher {Math.min(pageSize, items.length - count)} de plus</button>
        <button type="button" className={linkClass} onClick={() => setShown(items.length)}>Tout afficher</button>
      </p>
    ) : null
  return { visible, footer }
}

/**
 * Points d'un graphique : au-delà de `max`, seuls les plus récents sont
 * tracés (les données arrivent du plus ancien au plus récent). `note` le dit
 * et propose de tout tracer ; null quand tout est déjà là.
 */
export function useRecentPoints<T>(points: T[], max = 500): { visible: T[]; note: ReactNode } {
  const [all, setAll] = useState(false)
  if (all || points.length <= max) return { visible: points, note: null }
  return {
    visible: points.slice(points.length - max),
    note: (
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <span>Graphique limité aux {max} points les plus récents sur {points.length}. Réduis la période pour zoomer, ou</span>
        <button type="button" className={linkClass} onClick={() => setAll(true)}>trace tout (plus lent)</button>
      </p>
    ),
  }
}
