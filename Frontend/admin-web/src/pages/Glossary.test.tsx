import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { GLOSSARY, GLOSSARY_CATEGORIES } from '../lib/glossary'
import { Glossary } from './Glossary'

afterEach(cleanup)

const show = (path = '/dictionnaire') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Glossary />
    </MemoryRouter>,
  )

it('garde un contenu cohérent : identifiants uniques, familles connues, lecture renseignée', () => {
  const ids = GLOSSARY.map((e) => e.id)
  expect(new Set(ids).size).toBe(ids.length)
  const categories = new Set<string>(GLOSSARY_CATEGORIES.map((c) => c.id))
  for (const entry of GLOSSARY) {
    expect(categories.has(entry.category), entry.id).toBe(true)
    expect(entry.read.length, entry.id).toBeGreaterThan(0)
    expect(entry.id, entry.id).toMatch(/^[a-z0-9-]+$/)
  }
  for (const category of GLOSSARY_CATEGORIES) expect(GLOSSARY.some((e) => e.category === category.id), category.id).toBe(true)
})

it('affiche tous les termes, rangés par famille', () => {
  show()
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(GLOSSARY.length)
  expect(screen.getByRole('heading', { level: 2, name: 'Valorisation' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Analyse technique' })).toBeTruthy()
})

it('retrouve un terme sans accent ni majuscule, et le déplie', () => {
  show()
  fireEvent.change(screen.getByLabelText('Chercher un terme'), { target: { value: 'volatilite' } })
  const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  expect(titles).toEqual(['Volatilité'])
  expect(screen.getByRole('status').textContent).toBe('1 terme trouvé.')
  expect((document.getElementById('volatilite') as HTMLDetailsElement).open).toBe(true)
})

it('retrouve un terme par un autre de ses noms', () => {
  show()
  fireEvent.change(screen.getByLabelText('Chercher un terme'), { target: { value: 'payout' } })
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Taux de distribution'])
})

it('dit quand rien ne correspond', () => {
  show()
  fireEvent.change(screen.getByLabelText('Chercher un terme'), { target: { value: 'zzzz' } })
  expect(screen.getByRole('status').textContent).toBe('Aucun terme ne correspond.')
  expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0)
})

it('filtre par famille', () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Dividende' }))
  const expected = GLOSSARY.filter((e) => e.category === 'dividende').length
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(expected)
  expect(screen.queryByRole('heading', { level: 2, name: 'Valorisation' })).toBeNull()
})

it('ouvre la fiche désignée par le lien, avec sa réponse « bas ou haut »', () => {
  show('/dictionnaire#per')
  const per = document.getElementById('per') as HTMLDetailsElement
  expect(per.open).toBe(true)
  expect(within(per).getByText('Ça dépend')).toBeTruthy()
  expect(within(per).getByText(/Cours de l’action ÷ bénéfice net par action/)).toBeTruthy()
  expect(within(per).getByRole('link', { name: 'Tableau de bord entreprise' }).getAttribute('href')).toBe('/company')
  expect((document.getElementById('rsi') as HTMLDetailsElement).open).toBe(false)
})

it('retrouve un terme du bilan tapé au singulier, avec une apostrophe droite', () => {
  show()
  fireEvent.change(screen.getByLabelText('Chercher un terme'), { target: { value: "dette d'exploitation" } })
  const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  expect(titles).toContain('Dettes d’exploitation')
  const entry = document.getElementById('dettes-exploitation') as HTMLDetailsElement
  expect(within(entry).getByText(/pas encore payées/)).toBeTruthy()
})
