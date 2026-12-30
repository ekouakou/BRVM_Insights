import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { callApi, uploadFile } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import { Reports } from './Reports'

vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/apiClient')>()),
  callApi: vi.fn(),
  uploadFile: vi.fn(() => Promise.resolve({ id: 7, status: 'success' })),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const report = {
  id: 7, company: { id: 1, symbol: 'BICC', name: 'BICI CI' }, title: 'Exercice 2025', report_type: 'annuel', publish_date: '2026-04-30', file_url: '', text_extracted: true,
  markdown_status: 'success', formatted_markdown: 'Ancienne version',
  extracted_text: 'LIGNE            2024      2025\nVentes          1 000     1 200\nRésultat          100       120',
}

const counts = { total: 1, downloaded: 1, extracted: 1, errors: 0, pending: 0 }
const progress = { by_company: [{ company_id: 1, symbol: 'BICC', name: 'BICI CI', ...counts }], totals: counts }

test('consulter un rapport : reformater sans IA, avec confirmation avant de remplacer la version enregistrée', async () => {
  vi.mocked(callApi).mockImplementation((endpoint, action) =>
    Promise.resolve((endpoint === 'api_reports.php' && action === 'get' ? report : endpoint === 'api_reports.php' && action === 'backfill_progress' ? progress : [report]) as never),
  )
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <Reports />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('cell', { name: 'BICC' }))
  fireEvent.click((await screen.findAllByTitle('Consulter le rapport'))[0])
  expect(await screen.findByText('Ancienne version')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Reformater sans IA' }))
  expect(screen.getByRole('cell', { name: '1 200' })).toBeTruthy()

  // Télécharger l'aperçu, sans l'enregistrer.
  URL.createObjectURL = vi.fn(() => 'blob:test')
  URL.revokeObjectURL = vi.fn()
  let file = ''
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    file = this.download
  })
  expect(screen.queryByRole('button', { name: 'Télécharger le markdown' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Télécharger' }))
  expect(file).toBe('Exercice_2025.md')
  expect(await (vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob).text()).toContain('| Ventes | 1 000 | 1 200 |')

  // Refus : rien n'est remplacé.
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(confirm).toHaveBeenCalledOnce()
  expect(uploadFile).not.toHaveBeenCalled()

  confirm.mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(uploadFile).toHaveBeenCalledWith('api_reports.php', 'upload_markdown', expect.any(File), { id: 7 }))
  expect(await screen.findByText('Ancienne version')).toBeTruthy()
})
