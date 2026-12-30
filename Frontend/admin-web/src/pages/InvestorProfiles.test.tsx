import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { callApi } from '../lib/apiClient'
import { createQueryClient } from '../lib/queryClient'
import type { InvestorProfile, InvestorProfilesOverview, ProfileCompanyFigures, ProfileKey, ProfileMatch } from '../lib/investorProfiles'
import { InvestorProfiles } from './InvestorProfiles'

vi.mock('../lib/apiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/apiClient')>()), callApi: vi.fn() }))

const company = (company_id: number, symbol: string): ProfileCompanyFigures => ({
  company_id, symbol, name: `Société ${symbol}`, sector: 'Banques', close_price: 1000, score: 60, liquidity: 'Moyenne', fundamentals: 55, roe: 12, income_growth: 4, revenue_growth: 3,
  debt: null, per: 10, dividend_yield: 6.5, period_end: '2025-12-31', payout: 65, paid_years: 3, dividend_hold: 100, stability: 80, median_turnover: 2_000_000, price: 60, signal: 1, signal_label: 'Achat', rsi: 50, at_limit: false,
})
const match = (company_id: number, rank: number | null, over: Partial<ProfileMatch> = {}): ProfileMatch => ({
  company_id, score: rank === null ? null : 90 - rank * 10, rank, selected: rank === 1, excluded_reason: null, parts: {}, strengths: [], warnings: [], ...over,
})
const profile = (key: ProfileKey, label: string, companies: ProfileMatch[]): InvestorProfile => ({ key, label, goal: `But ${label}`, horizon: '5 ans', risk: 'Faible', weights: { yield: 60, stability: 40 }, rules: ['Condition A'], companies })
const response: InvestorProfilesOverview = {
  session_date: '2026-12-30', computed_at: 1798627775, part_labels: { yield: 'Rendement du dividende', stability: 'Cours stable' }, limits: { picks: 5, per_sector: 2, min_score: 50 },
  companies: [company(1, 'AAA'), company(2, 'BBB'), company(3, 'CCC')],
  profiles: [
    profile('rente', 'Rente', [match(1, 1, { strengths: ['yield'], warnings: ['peu échangée'] }), match(2, 2), match(3, null, { excluded_reason: 'dividende versé 1 année sur 3' })]),
    profile('trading', 'Trading', [match(1, 1)]),
    profile('valeur', 'Bonnes affaires', [match(1, null, { excluded_reason: 'trop chère' })]),
  ],
  changes: [{ id: 1, profile: 'trading', symbol: 'BBB', entered: false, score: null, reason: 'signal de vente', changed_at: 1798627775 }],
}

beforeEach(() => void vi.mocked(callApi).mockResolvedValue(response))
afterEach(() => {
  cleanup()
  localStorage.clear()
})
const show = () => render(<QueryClientProvider client={createQueryClient()}><MemoryRouter><InvestorProfiles /></MemoryRouter></QueryClientProvider>)
const pick = (name: RegExp) => fireEvent.click(within(screen.getByRole('group', { name: 'Choisir un profil' })).getByRole('button', { name }))

it('propose les sociétés du profil, dit pourquoi, et pourquoi les autres sont écartées', async () => {
  show()
  const card = await screen.findByRole('region', { name: 'AAA' })
  expect(card.textContent).toContain('Pourquoi elle : rendement du dividende.')
  expect(card.textContent).toContain('À surveiller : peu échangée.')
  expect(card.textContent).toContain('Proposée aussi pour : Trading.')
  expect(card.textContent).toMatch(/6,5\s%/)
  expect(screen.queryByRole('region', { name: 'BBB' })).toBeNull()
  expect(screen.getByText('Autres sociétés acceptées (1)')).toBeTruthy()
  expect(screen.getByText(/dividende versé 1 année sur 3/)).toBeTruthy()
})

it('le profil choisi change la proposition et se retrouve à la visite suivante', async () => {
  show()
  await screen.findByRole('region', { name: 'Profil Rente' })
  pick(/Trading/)
  expect(screen.getByRole('region', { name: 'Profil Trading' })).toBeTruthy()
  expect(screen.getByText('signal de vente')).toBeTruthy()
  cleanup()
  show()
  expect(await screen.findByRole('region', { name: 'Profil Trading' })).toBeTruthy()
})

it('ne force aucun choix quand rien ne convient', async () => {
  show()
  await screen.findByRole('region', { name: 'Profil Rente' })
  pick(/Bonnes affaires/)
  expect(screen.getByText(/Aucune société ne convient assez bien/)).toBeTruthy()
})
