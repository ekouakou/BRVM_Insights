import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from './apiClient'
import { daysAgoIso, todayIso } from './format'
import type { RecentTradingDates } from './types'

/**
 * Période unique de l'application : choisie sur un écran, elle s'applique à
 * tous les autres et reste mémorisée dans le navigateur d'une visite à l'autre.
 */
export interface Period {
  startDate: string
  endDate: string
}

export const PERIOD_STORAGE_KEY = 'brvm_period'

/**
 * Saisie en cours pas encore utilisable (champ vidé, année à moitié tapée,
 * début après la fin). Elle est affichée telle quelle mais jamais mémorisée :
 * quitter l'écran ramène à la dernière période valide.
 */
let draft: string | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

function isDate(value: unknown): value is string {
  // Taper « 2026 » au clavier passe par les années 0002, 0020 et 0202.
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1990' && !Number.isNaN(Date.parse(value))
}

const isValid = (p: Partial<Period> | null) => !!p && isDate(p.startDate) && isDate(p.endDate) && p.startDate <= p.endDate

/** Forme texte (et non objet) : useSyncExternalStore compare les valeurs par identité. */
function getSnapshot(): string | null {
  if (draft !== null) return draft
  const stored = localStorage.getItem(PERIOD_STORAGE_KEY)
  try {
    return stored !== null && isValid(JSON.parse(stored)) ? stored : null
  } catch {
    return null
  }
}

function subscribe(listener: () => void) {
  // « storage » : période changée depuis un autre onglet du navigateur.
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

function changePeriod(change: Partial<Period>, displayed: Period) {
  // Repartir de l'état courant, pas de l'affichage : deux changements dans le
  // même clic (« 1 an » règle le début puis la fin) ne doivent pas s'annuler.
  const snapshot = getSnapshot()
  const current: Period = snapshot ? JSON.parse(snapshot) : displayed
  const next = { startDate: current.startDate, endDate: current.endDate, ...change }
  draft = JSON.stringify(next)
  if (isValid(next)) {
    localStorage.setItem(PERIOD_STORAGE_KEY, draft)
    draft = null
  }
  notify()
}

function discardDraft() {
  if (draft === null) return
  draft = null
  notify()
}

/** Tant qu'aucune période n'a été choisie : les 3 dernières séances réelles. */
export function usePeriod() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)

  // Calendrier de bourse réel (api_quotes.php::getRecentTradingDates()) : un
  // calcul « aujourd'hui - N jours » se trompe dès qu'un jour férié tombe
  // dans la fenêtre. Les 7 jours servent de repli en attendant la réponse.
  const { data: recent } = useQuery({
    queryKey: ['recent-trading-dates'],
    queryFn: () => callApi<RecentTradingDates>('api_quotes.php', 'recent_trading_dates', { count: 3 }),
    enabled: snapshot === null,
  })

  const { startDate, endDate } = useMemo<Period>(() => {
    if (snapshot !== null) return JSON.parse(snapshot)
    if (recent?.start_date) return { startDate: recent.start_date, endDate: recent.end_date ?? todayIso() }
    return { startDate: daysAgoIso(7), endDate: todayIso() }
  }, [snapshot, recent])

  useEffect(() => discardDraft, [])

  const setStartDate = useCallback((value: string) => changePeriod({ startDate: value }, { startDate, endDate }), [startDate, endDate])
  const setEndDate = useCallback((value: string) => changePeriod({ endDate: value }, { startDate, endDate }), [startDate, endDate])

  return { startDate, setStartDate, endDate, setEndDate }
}
