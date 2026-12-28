import { ApiError } from './apiClient'

export interface Toast {
  id: number
  message: string
}

/** Un même message n'est pas réaffiché pendant ce délai (requêtes parallèles, rafraîchissement périodique). */
const DEDUPE_MS = 30_000
const VISIBLE_MS = 10_000

let toasts: Toast[] = []
let nextId = 1
const lastShown = new Map<string, number>()
const listeners = new Set<() => void>()

function publish(next: Toast[]) {
  toasts = next
  listeners.forEach((listener) => listener())
}

export const getToasts = () => toasts

export function subscribeToasts(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function dismissToast(id: number) {
  publish(toasts.filter((t) => t.id !== id))
}

export function showErrorToast(message: string, { dedupe = true }: { dedupe?: boolean } = {}) {
  if (toasts.some((t) => t.message === message)) return
  const now = Date.now()
  if (dedupe && now - (lastShown.get(message) ?? -Infinity) < DEDUPE_MS) return
  lastShown.set(message, now)
  const id = nextId++
  publish([...toasts, { id, message }].slice(-4))
  setTimeout(() => dismissToast(id), VISIBLE_MS)
}

/** Message lisible : fetch() ne donne qu'un « Failed to fetch » anglais quand le serveur ne répond pas. */
export function errorMessage(error: unknown): string {
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) {
    return 'Serveur injoignable — vérifie ta connexion, puis réessaie.'
  }
  return error instanceof Error && error.message ? error.message : 'Erreur inconnue'
}

/** Vrai pour un 401 : la redirection vers la page de connexion suffit. */
export function isSessionError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

/** Erreur d'une action déclenchée par un clic : toujours affichée, même répétée. */
export function reportActionError(error: unknown) {
  if (!isSessionError(error)) showErrorToast(errorMessage(error), { dedupe: false })
}
