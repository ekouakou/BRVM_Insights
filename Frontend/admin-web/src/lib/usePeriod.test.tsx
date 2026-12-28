import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Indices } from '../pages/Indices'
import { VolumeRanking } from '../pages/VolumeRanking'
import { callApi } from './apiClient'
import { createQueryClient } from './queryClient'
import { PERIOD_STORAGE_KEY, usePeriod } from './usePeriod'

vi.mock('./apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./apiClient')>()),
  callApi: vi.fn(),
}))

const DEFAULT = { startDate: '2026-11-02', endDate: '2026-11-04' }

beforeEach(() => {
  localStorage.clear()
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation((_endpoint, action) =>
    action === 'recent_trading_dates'
      ? Promise.resolve({ dates: [], start_date: DEFAULT.startDate, end_date: DEFAULT.endDate } as never)
      : new Promise(() => {}),
  )
})
afterEach(cleanup)

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={createQueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)
const open = () => renderHook(() => usePeriod(), { wrapper })
const stored = () => JSON.parse(localStorage.getItem(PERIOD_STORAGE_KEY) ?? 'null')

it('sans choix : les dernières séances réelles, sans rien mémoriser', async () => {
  const { result } = open()
  await waitFor(() => expect(result.current).toMatchObject(DEFAULT))
  expect(stored()).toBeNull()
})

it('une période choisie se retrouve sur un autre écran et après rechargement', async () => {
  const first = open()
  await waitFor(() => expect(first.result.current).toMatchObject(DEFAULT))
  act(() => first.result.current.setStartDate('2026-10-01'))
  expect(first.result.current).toMatchObject({ startDate: '2026-10-01', endDate: DEFAULT.endDate })
  first.unmount()

  vi.mocked(callApi).mockClear()
  const second = open()
  expect(second.result.current).toMatchObject({ startDate: '2026-10-01', endDate: DEFAULT.endDate })
  // La période par défaut n'est même pas demandée : elle ne peut pas écraser le choix.
  expect(callApi).not.toHaveBeenCalled()
})

it('deux changements dans le même clic sont tous les deux gardés', () => {
  const { result } = open()
  act(() => {
    result.current.setStartDate('2025-01-01')
    result.current.setEndDate('2025-12-31')
  })
  expect(stored()).toEqual({ startDate: '2025-01-01', endDate: '2025-12-31' })
})

it('une saisie incomplète reste affichée mais n’est pas transmise aux autres écrans', () => {
  const valid = { startDate: '2026-01-01', endDate: '2026-06-30' }
  localStorage.setItem(PERIOD_STORAGE_KEY, JSON.stringify(valid))
  for (const incomplete of ['', '0202-01-01', '2026-07-01']) {
    const { result, unmount } = open()
    act(() => result.current.setStartDate(incomplete))
    expect(result.current.startDate).toBe(incomplete)
    expect(stored()).toEqual(valid)
    unmount()
    const next = open()
    expect(next.result.current).toMatchObject(valid)
    next.unmount()
  }
})

it.each(['pas du json', '{}', 'null', '{"startDate":"2026-02-01","endDate":"2026-01-01"}'])('valeur mémorisée inutilisable ignorée : %s', async (value) => {
  localStorage.setItem(PERIOD_STORAGE_KEY, value)
  const { result } = open()
  await waitFor(() => expect(result.current).toMatchObject(DEFAULT))
})

it('d’un vrai écran à l’autre : Classements puis Indices', async () => {
  const dates = () => [...document.querySelectorAll<HTMLInputElement>('input[type=date]')].map((i) => i.value)
  const first = render(<VolumeRanking />, { wrapper })
  await waitFor(() => expect(dates()).toEqual([DEFAULT.startDate, DEFAULT.endDate]))
  fireEvent.change(screen.getByLabelText(/début/i), { target: { value: '2026-03-02' } })
  first.unmount()
  render(<Indices />, { wrapper })
  expect(dates()).toEqual(['2026-03-02', DEFAULT.endDate])
})
