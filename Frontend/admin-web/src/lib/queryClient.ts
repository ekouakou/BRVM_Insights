import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { errorMessage, isSessionError, showErrorToast } from './toast'

declare module '@tanstack/react-query' {
  interface Register {
    /** `silentError` : l'écran affiche déjà l'erreur lui-même, pas de message global. */
    queryMeta: { silentError?: boolean }
    mutationMeta: { silentError?: boolean }
  }
}

function notify(error: unknown, meta: { silentError?: boolean } | undefined) {
  if (meta?.silentError || isSessionError(error)) return
  showErrorToast(errorMessage(error))
}

export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => notify(error, query.meta) }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _onMutateResult, mutation) => notify(error, mutation.meta),
    }),
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        // Évite de tout recharger à chaque changement d'écran ou d'onglet ;
        // assez court pour qu'une synchro ou un traitement apparaisse vite.
        staleTime: 30_000,
      },
    },
  })
}
