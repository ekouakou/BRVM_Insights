import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { openPdf } from '../lib/files'
import { createQueryClient } from '../lib/queryClient'
import type { ReliabilityIssue } from '../lib/types'
import { DataReliability } from './DataReliability'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
}))

vi.mock('../lib/files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/files')>()),
  openPdf: vi.fn(async () => undefined),
}))

const issue = (over: Partial<ReliabilityIssue>): ReliabilityIssue => ({
  key: 'k', fingerprint: 'f', check: 'c', domain: 'chiffres', severity: 'erreur', title: 'T', detail: 'D', company_id: 1, symbol: 'ABJC', date: '2025-12-31',
  report: null, fields: [], confidence: null, auto: false, action: null, link: null, documents: [], ignored: false, note: null, ...over,
})
const UNIT = issue({
  key: 'unite:1', fingerprint: 'fu', check: 'unite', title: 'Montants en millions', confidence: 'moyenne', auto: true,
  fields: [{ name: 'revenue', label: 'CA', type: 'number', current: 13298, suggested: 13298000000 }],
})
const MISSING = issue({
  key: 'introuvable:2', fingerprint: 'fm', check: 'introuvable', severity: 'alerte', title: 'Montant introuvable', symbol: 'CABC',
  fields: [
    { name: 'total_equity', label: 'Capitaux propres', type: 'number', current: 500, suggested: null },
    { name: 'total_assets', label: 'Total actif', type: 'number', current: 900, suggested: null },
  ],
})
const INDEX = issue({ key: 'indice:1', check: 'indice', domain: 'indices', title: 'Indice en double', symbol: null })
const DISCARDED = issue({ key: 'x:9', check: 'x', title: 'Dividende inhabituel', ignored: true, note: 'confirmé' })
const bulletinAction = (id: number): ReliabilityIssue['action'] => ({
  endpoint: 'api_bulletin_stock_metrics.php', action: 'extract', params: { bulletin_id: id, provider: 'python' }, label: 'Extraire PER et rendement',
})
const BULLETIN_1 = issue({ key: 'bulletin_incomplet:1', check: 'bulletin_incomplet', domain: 'dividendes', severity: 'alerte', title: 'Bulletin non exploité', symbol: null, action: bulletinAction(1) })
const BULLETIN_2 = issue({ key: 'bulletin_incomplet:2', check: 'bulletin_incomplet', domain: 'dividendes', severity: 'alerte', title: 'Bulletin non exploité', symbol: null, action: bulletinAction(2) })

let applyResult = { applied: 1, errors: [] as { key: string; message: string }[] }
beforeEach(() => {
  applyResult = { applied: 1, errors: [] }
  vi.mocked(callApi).mockReset()
  vi.mocked(callApi).mockImplementation(async (_endpoint, action) => {
    if (action === 'scan')
      return {
        domains: [
          { id: 'chiffres', label: 'Chiffres des rapports', checked: 90, faulty: 43, reliable_percent: 52.2 },
          { id: 'indices', label: 'Indices', checked: 10, faulty: 1, reliable_percent: 90 },
        ],
        issues: [UNIT, MISSING, INDEX, DISCARDED],
      } as never
    if (action === 'corrections')
      return [{ id: 7, title: 'ABJC — Unité', summary: [{ label: 'CA', before: 1, after: 1000 }], note: null, username: 'admin', created_at: '2026-12-28', reverted_at: null }] as never
    return (action === 'apply' ? applyResult : null) as never
  })
})
afterEach(cleanup)

const show = (url = '/') =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <DataReliability />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const params = (action: string) => vi.mocked(callApi).mock.calls.filter((c) => c[1] === action).map((c) => c[2])

it("applique les corrections cochées après confirmation, avec l'avertissement de confiance", async () => {
  show()
  fireEvent.click(await screen.findByLabelText('Sélectionner la correction proposée'))
  fireEvent.click(screen.getByRole('button', { name: 'Appliquer les corrections' }))
  expect(params('apply')).toHaveLength(0)
  expect(screen.getByText(/1 proposition\(s\) de confiance moyenne/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }))
  await waitFor(() => expect(params('apply')[0]).toEqual({ items: [{ key: 'unite:1', fingerprint: 'fu', values: { revenue: 13298000000 } }], note: undefined }))
  expect(await screen.findByText(/1 correction\(s\) appliquée\(s\)/)).toBeTruthy()
})

it("une sélection masquée par un filtre n'est pas appliquée", async () => {
  show()
  fireEvent.click(await screen.findByLabelText('Sélectionner la correction proposée'))
  fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'CABC' } })
  expect(screen.queryByRole('button', { name: 'Appliquer les corrections' })).toBeNull()
})

it("saisie manuelle : n'envoie que le champ modifié et garde la fenêtre ouverte en cas de refus", async () => {
  applyResult = { applied: 0, errors: [{ key: 'introuvable:2', message: 'La donnée a changé' }] }
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Montant introuvable/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Corriger' }))
  fireEvent.change(screen.getByLabelText(/Capitaux propres/), { target: { value: '750' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la correction' }))
  expect(await screen.findByText('La donnée a changé')).toBeTruthy()
  expect(params('apply')[0]).toMatchObject({ items: [{ values: { total_equity: 750 } }] })
  expect(screen.getByRole('button', { name: 'Enregistrer la correction' })).toBeTruthy()
})

it('filtre par domaine et sépare les alertes écartées', async () => {
  show('/?domaine=indices')
  expect(await screen.findByText('Indice en double')).toBeTruthy()
  expect(screen.queryByText('Montants en millions')).toBeNull()
  cleanup()
  show('/?tab=ecartees')
  fireEvent.click(await screen.findByRole('button', { name: /Dividende inhabituel/ }))
  expect(screen.getByText('Note : confirmé')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: "Rétablir l'alerte" }))
  await waitFor(() => expect(params('restore')[0]).toEqual({ key: 'x:9' }))
})

it('journal : annule une correction', async () => {
  show('/?tab=journal')
  fireEvent.click(await screen.findByRole('button', { name: 'Annuler la correction' }))
  await waitFor(() => expect(params('undo')[0]).toEqual({ id: 7 }))
})

it('« Traiter tout » exécute en série les actions de tout le groupe', async () => {
  vi.mocked(callApi).mockImplementation(async (_endpoint, action) =>
    (action === 'scan'
      ? { domains: [{ id: 'dividendes', label: 'Dividendes', checked: 2, faulty: 2, reliable_percent: 0 }], issues: [BULLETIN_1, BULLETIN_2] }
      : []) as never,
  )
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Traiter tout (2)' }))
  await waitFor(() => expect(params('extract')).toEqual([{ bulletin_id: 1, provider: 'python' }, { bulletin_id: 2, provider: 'python' }]))
  await waitFor(() => expect(screen.queryByText(/Traitement :/)).toBeNull())
})

it("ouvre chaque document cité par l'alerte", async () => {
  vi.mocked(callApi).mockImplementation(async (_endpoint, action) =>
    (action === 'scan'
      ? {
          domains: [{ id: 'documents', label: 'Documents', checked: 2, faulty: 1, reliable_percent: 50 }],
          issues: [
            issue({
              key: 'doublon:a', check: 'doublon', domain: 'documents', title: 'Document en double',
              documents: [
                { kind: 'report', id: 35, title: 'A', file_url: 'https://www.brvm.org/a.pdf' },
                { kind: 'report', id: 36, title: 'B', file_url: null },
              ],
            }),
          ],
        }
      : []) as never,
  )
  show()
  if (!screen.queryByRole('button', { name: 'Ouvrir le n° 36' })) fireEvent.click(await screen.findByRole('button', { name: /Document en double/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le n° 35' }))
  expect(openPdf).toHaveBeenLastCalledWith('api_reports.php?action=download&id=35', 'https://www.brvm.org/a.pdf')
  fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le n° 36' }))
  expect(openPdf).toHaveBeenLastCalledWith('api_reports.php?action=download&id=36', null)
})

it('division non enregistrée : la famille Historique filtre, et le rapport proposé est envoyé', async () => {
  const SPLIT = issue({
    key: 'bulletin_saut:5', fingerprint: 'fs', check: 'bulletin_saut', domain: 'historique', title: 'Division d’actions non enregistrée ?', symbol: 'SLBC',
    fields: [{ name: 'ratio', label: 'Rapport de division', type: 'number', current: null, suggested: 9.31 }],
  })
  vi.mocked(callApi).mockImplementation(async (_endpoint, action) =>
    (action === 'scan'
      ? {
          domains: [
            { id: 'fraicheur', label: 'Mises à jour', checked: 24, faulty: 4, reliable_percent: 83.3 },
            { id: 'historique', label: 'Historique des bulletins', checked: 100, faulty: 1, reliable_percent: 99 },
          ],
          issues: [SPLIT, issue({ key: 'fraicheur:carnet', domain: 'fraicheur', title: "Carnet d'ordres : pas à jour", symbol: null })],
        }
      : action === 'apply'
        ? { applied: 1, errors: [] }
        : []) as never,
  )
  show('/?domaine=historique')
  fireEvent.click(await screen.findByRole('button', { name: /Division d’actions non enregistrée/ }))
  expect(screen.queryByText("Carnet d'ordres : pas à jour")).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Corriger' }))
  fireEvent.change(screen.getByLabelText(/Rapport de division/), { target: { value: '10' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la correction' }))
  await waitFor(() => expect(params('apply')[0]).toMatchObject({ items: [{ key: 'bulletin_saut:5', values: { ratio: 10 } }] }))
})
