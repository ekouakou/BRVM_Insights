import type { UseQueryResult } from '@tanstack/react-query'
import { errorMessage } from '../lib/toast'
import { LoadingState } from './ui'

/**
 * État d'une requête : chargement, ou erreur avec bouton « Réessayer ».
 * Rend null une fois les données présentes (ou la requête désactivée).
 * `title` dit quelle donnée manque quand plusieurs requêtes cohabitent.
 */
export function QueryState({
  query,
  title,
  loadingLabel,
}: {
  query: Pick<UseQueryResult, 'isLoading' | 'isFetching' | 'error' | 'refetch'>
  title?: string
  loadingLabel?: string
}) {
  if (query.isLoading) return <LoadingState label={loadingLabel} />
  if (!query.error) return null
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
    >
      <span>
        {title && <strong>{title} : </strong>}
        {errorMessage(query.error)}
      </span>
      <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="font-medium underline disabled:opacity-50">
        {query.isFetching ? 'Nouvel essai…' : 'Réessayer'}
      </button>
    </div>
  )
}
