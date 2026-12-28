import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '../components/Toaster'
import { ApiError } from './apiClient'
import { createQueryClient } from './queryClient'
import { dismissToast, getToasts } from './toast'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  getToasts().forEach((t) => dismissToast(t.id))
  vi.advanceTimersByTime(60_000)
  vi.useRealTimers()
})

const fail = (client: ReturnType<typeof createQueryClient>, key: string, error: Error, meta?: { silentError: boolean }) =>
  act(() => client.fetchQuery({ queryKey: [key], queryFn: () => Promise.reject(error), meta }).catch(() => {}))

it('affiche une erreur de chargement une seule fois, et permet de la fermer', async () => {
  const client = createQueryClient()
  render(<Toaster />)
  await fail(client, 'a', new Error('Base indisponible'))
  await fail(client, 'b', new Error('Base indisponible'))
  expect(screen.getAllByText('Base indisponible')).toHaveLength(1)
  fireEvent.click(screen.getByLabelText('Fermer le message'))
  expect(screen.queryByText('Base indisponible')).toBeNull()
  // Rafraîchissement périodique en échec : pas de réaffichage immédiat.
  await fail(client, 'a', new Error('Base indisponible'))
  expect(getToasts()).toHaveLength(0)
})

it('ignore les 401 et les requêtes marquées silentError', async () => {
  const client = createQueryClient()
  await fail(client, 'a', new ApiError('Session expirée', 401))
  await fail(client, 'b', new Error('Déjà affichée'), { silentError: true })
  expect(getToasts()).toHaveLength(0)
})

it('traduit une panne réseau et couvre les mutations', async () => {
  const client = createQueryClient()
  const mutation = client.getMutationCache().build(client, { mutationFn: () => Promise.reject(new TypeError('Failed to fetch')) })
  await act(() => mutation.execute(undefined).catch(() => {}))
  expect(getToasts()[0].message).toMatch('Serveur injoignable')
})
