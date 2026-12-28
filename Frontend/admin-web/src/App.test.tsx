import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { setToken } from './lib/apiClient'
import { createQueryClient } from './lib/queryClient'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  localStorage.clear()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(cleanup)

const renderApp = (url: string) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )

it('mauvais mot de passe : affiche le message du serveur et reste sur la connexion', async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false, message: 'Identifiants invalides' }), { status: 401 }))
  renderApp('/login')
  fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'faux' } })
  fireEvent.submit(screen.getByRole('button', { name: 'Se connecter' }).closest('form')!)
  expect(await screen.findByText('Identifiants invalides')).toBeTruthy()
  expect(screen.queryByText(/Session expirée/)).toBeNull()
})

it('adresse inconnue : page 404 avec le menu', async () => {
  setToken('t')
  renderApp('/nimporte-quoi')
  expect(await screen.findByText('Page introuvable')).toBeTruthy()
  expect(screen.getByText('/nimporte-quoi')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Tableau de bord entreprise' })).toBeTruthy()
})
