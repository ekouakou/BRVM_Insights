import { describe, expect, it } from 'vitest'
import { frDate, ordinal, pct, rankOnRows, signalBadgeClass, toneFor } from './dashboardFormat'
import { isTabId, TABS } from './dashboardTabs'

describe('rankOnRows', () => {
  const rows = [{ company_id: 1, v: 5 }, { company_id: 2, v: null }, { company_id: 3, v: 9 }, { company_id: 4, v: 0 }]
  it('classe par valeur décroissante sans compter les non classables', () => {
    expect(rankOnRows(rows, 1, (r) => r.v)).toEqual({ value: 5, rank: 2, total: 3 })
    expect(rankOnRows(rows, 4, (r) => r.v)).toEqual({ value: 0, rank: 3, total: 3 })
  })
  it('renvoie null si l’entreprise n’est pas classable', () => {
    expect(rankOnRows(rows, 2, (r) => r.v)).toBeNull()
    expect(rankOnRows(rows, null, (r) => r.v)).toBeNull()
  })
})

it('formats du bandeau', () => {
  expect(frDate('2026-08-06')).toBe('06/08')
  expect([ordinal(1), ordinal(2)]).toEqual(['1er', '2e'])
  expect([pct(null), pct(1.234), pct(-2, 0), pct(0)]).toEqual(['—', '+1.23%', '-2%', '0.00%'])
  expect([toneFor(null), toneFor(0), toneFor(1), toneFor(-1)]).toEqual(['default', 'default', 'positive', 'negative'])
  expect(new Set([null, 2, 1, -1, -2].map(signalBadgeClass)).size).toBe(5)
})

it('isTabId n’accepte que les onglets existants', () => {
  expect(TABS.every((t) => isTabId(t.id))).toBe(true)
  expect([isTabId(null), isTabId(''), isTabId('inconnu')]).toEqual([false, false, false])
})
