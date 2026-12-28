import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MAX_CONCURRENT_CALLS, callApi } from '../lib/apiClient'
import { useProgressiveRows, useRecentPoints } from './useProgressive'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Rows({ items }: { items: number[] }) {
  const rows = useProgressiveRows(items, 100)
  return (
    <>
      <ul>{rows.visible.map((n) => <li key={n}>ligne {n}</li>)}</ul>
      {rows.footer}
    </>
  )
}

function Points({ points }: { points: number[] }) {
  const chart = useRecentPoints(points, 400)
  return (
    <>
      <output>{chart.visible.length} points, du {chart.visible[0]} au {chart.visible.at(-1)}</output>
      {chart.note}
    </>
  )
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

it('tableau : une première tranche, puis le reste à la demande, sans rien perdre', () => {
  render(<Rows items={range(250)} />)
  expect(screen.getAllByRole('listitem')).toHaveLength(100)
  expect(screen.getByText('100 lignes affichées sur 250.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Afficher 100 de plus' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(200)
  // Dernière tranche : le bouton annonce le vrai nombre restant.
  fireEvent.click(screen.getByRole('button', { name: 'Afficher 50 de plus' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(250)
  expect(screen.queryByRole('button')).toBeNull()
})

it('tableau court : tout est affiché, aucun pied', () => {
  render(<Rows items={range(12)} />)
  expect(screen.getAllByRole('listitem')).toHaveLength(12)
  expect(screen.queryByRole('button')).toBeNull()
})

it('graphique : les points les plus récents d’abord, tout sur demande', () => {
  render(<Points points={range(1000)} />)
  expect(screen.getByText('400 points, du 601 au 1000')).toBeTruthy()
  expect(screen.getByText(/400 points les plus récents sur 1000/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'trace tout (plus lent)' }))
  expect(screen.getByText('1000 points, du 1 au 1000')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})

it('serveur : jamais plus de six appels en même temps, les autres attendent leur tour', async () => {
  let running = 0
  let peak = 0
  const release: (() => void)[] = []
  vi.stubGlobal('fetch', vi.fn(() => {
    running++
    peak = Math.max(peak, running)
    return new Promise((resolve) => release.push(() => {
      running--
      resolve(new Response(JSON.stringify({ success: true, data: 1 })))
    }))
  }))
  const calls = range(20).map((n) => callApi('api_test.php', 'x', { n }))
  await Promise.resolve()
  expect(running).toBe(MAX_CONCURRENT_CALLS)
  while (release.length > 0) {
    release.shift()?.()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  expect(await Promise.all(calls)).toHaveLength(20)
  expect(peak).toBe(MAX_CONCURRENT_CALLS)
  // Un appel en échec libère sa place : la file ne se bloque pas.
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('réseau coupé'))))
  await expect(callApi('api_test.php', 'x')).rejects.toThrow('réseau coupé')
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ success: true, data: 'ok' })))))
  expect(await callApi('api_test.php', 'x')).toBe('ok')
})
