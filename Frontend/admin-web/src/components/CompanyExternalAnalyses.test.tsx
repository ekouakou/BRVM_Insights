import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi, uploadFile } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import type { ExternalAnalysis } from '../lib/types'
import { CompanyExternalAnalyses, RankingsExternalAnalyses } from './CompanyExternalAnalyses'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
  uploadFile: vi.fn(),
}))

const stored: ExternalAnalysis = {
  id: 7, company_id: 48, scope: 'entreprise', title: 'Analyse après le T3', analysis_date: '2026-12-20', source: 'Claude', period_start: '2026-10-29', period_end: '2026-12-20',
  summary: 'Valorisation tendue.', has_html: true, html_size: 40, has_markdown: true, markdown_size: 2048, has_pdf: true, pdf_original_name: 'analyse.pdf', pdf_size: 3 * 1024 * 1024,
  created_at: '2026-12-20 10:00:00', updated_at: '2026-12-20 10:00:00', html_content: '<h1>Page collée</h1><script>alert(1)</script>', markdown_content: '# Analyse\n\n| Poste | Valeur |\n|---|---|\n| PNB | 59,3 |',
}
let list: ExternalAnalysis[] = []

function renderScreen() {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <CompanyExternalAnalyses companyId={48} symbol="BBGC" startDate="2026-10-29" endDate="2026-12-28" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  list = [stored]
  vi.mocked(uploadFile).mockReset().mockResolvedValue({} as never)
  vi.mocked(callApi).mockReset().mockImplementation(async (_endpoint, action, params) => {
    if (action === 'list') return list as never
    if (action === 'get') return stored as never
    if (action === 'save') return { ...stored, id: 8, ...(params as object) } as never
    if (action === 'delete') { list = []; return { id: 7 } as never }
    return null as never
  })
})
afterEach(cleanup)

it('historique : la fiche montre ses formats, et se consulte en HTML isolé puis en Markdown', async () => {
  renderScreen()
  expect(await screen.findByText('Analyse après le T3')).toBeTruthy()
  expect(screen.getByText('HTML (40 o) · Markdown (2 Ko) · PDF (3,0 Mo)')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Consulter' }))
  const frame = (await screen.findByTitle('Analyse Analyse après le T3')) as HTMLIFrameElement
  // Page collée : isolée de l'application, scripts coupés tant qu'on ne les autorise pas.
  expect(frame.getAttribute('sandbox')).toBe('')
  expect(frame.getAttribute('srcdoc')).toContain('Page collée')
  fireEvent.click(screen.getByRole('checkbox'))
  expect((screen.getByTitle('Analyse Analyse après le T3') as HTMLIFrameElement).getAttribute('sandbox')).toBe('allow-scripts')

  fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
  expect(await screen.findByRole('cell', { name: '59,3' })).toBeTruthy()
})

it('enregistrement : HTML et Markdown collés, PDF joint dans un second envoi', async () => {
  list = []
  renderScreen()
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer une analyse' }))
  // Rien de collé ni de joint : refusé, rien n'est envoyé.
  fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Ma première analyse' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer dans l’historique' }))
  expect(screen.getByRole('alert').textContent).toContain('Colle au moins le code HTML ou le Markdown')
  expect(vi.mocked(callApi).mock.calls.some((c) => c[1] === 'save')).toBe(false)

  fireEvent.change(screen.getByLabelText(/Code HTML de l'analyse/), { target: { value: '<p>Bonjour</p>' } })
  fireEvent.change(screen.getByLabelText(/Markdown de l'analyse/), { target: { value: '# Bonjour' } })
  const pdf = new File(['%PDF-1.4'], 'analyse.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText(/PDF de l'analyse/), { target: { files: [pdf] } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer dans l’historique' }))

  await waitFor(() => expect(vi.mocked(uploadFile)).toHaveBeenCalled())
  const save = vi.mocked(callApi).mock.calls.find((c) => c[1] === 'save')
  expect(save?.[2]).toMatchObject({ company_id: 48, title: 'Ma première analyse', period_start: '2026-10-29', period_end: '2026-12-28', html_content: '<p>Bonjour</p>', markdown_content: '# Bonjour' })
  expect(vi.mocked(uploadFile).mock.calls[0]).toEqual(['api_company_external_analyses.php', 'upload_pdf', pdf, { id: 8 }])
})

it('PDF refusé par le serveur : on dit que l’analyse est enregistrée mais pas le PDF', async () => {
  list = []
  vi.mocked(uploadFile).mockRejectedValue(new Error('PDF trop volumineux'))
  renderScreen()
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer une analyse' }))
  fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Avec PDF' } })
  fireEvent.change(screen.getByLabelText(/PDF de l'analyse/), { target: { files: [new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' })] } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer dans l’historique' }))
  expect((await screen.findByRole('alert')).textContent).toBe("L'analyse est enregistrée, mais le PDF n'a pas pu être joint : PDF trop volumineux")
})

it('suppression : demandée après confirmation seulement', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  renderScreen()
  fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }))
  expect(vi.mocked(callApi).mock.calls.some((c) => c[1] === 'delete')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }))
  await waitFor(() => expect(screen.queryByText('Analyse après le T3')).toBeNull())
  expect(vi.mocked(callApi).mock.calls.find((c) => c[1] === 'delete')?.[2]).toEqual({ id: 7 })
  confirm.mockRestore()
})

it('écran Classements : la fiche est enregistrée pour toute la cote, sans entreprise', async () => {
  list = []
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RankingsExternalAnalyses startDate="2026-10-29" endDate="2026-12-28" />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer une analyse' }))
  fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Quoi négocier' } })
  fireEvent.change(screen.getByLabelText(/Markdown de l'analyse/), { target: { value: '# Avis' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer dans l’historique' }))
  await waitFor(() => expect(vi.mocked(callApi).mock.calls.some((c) => c[1] === 'save')).toBe(true))
  expect(vi.mocked(callApi).mock.calls.find((c) => c[1] === 'list')?.[2]).toEqual({ scope: 'classements' })
  const saved = vi.mocked(callApi).mock.calls.find((c) => c[1] === 'save')?.[2]
  expect(saved).toMatchObject({ scope: 'classements', title: 'Quoi négocier' })
  expect(saved).not.toHaveProperty('company_id')
})
