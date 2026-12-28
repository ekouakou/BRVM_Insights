import { useSyncExternalStore } from 'react'
import { dismissToast, getToasts, subscribeToasts } from '../lib/toast'

/** Messages d'erreur globaux. La région reste montée même vide, sinon les lecteurs d'écran ignorent le premier message. */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts)
  return (
    <div aria-live="assertive" className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 shadow-lg dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          <span className="min-w-0 flex-1 break-words">{t.message}</span>
          <button type="button" aria-label="Fermer le message" onClick={() => dismissToast(t.id)} className="shrink-0 leading-none hover:opacity-70">
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}
