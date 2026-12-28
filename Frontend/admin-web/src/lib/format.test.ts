import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { daysAgoIso, fmt, fmtCompact, todayIso } from './format'

/** toLocaleString('fr-FR') sépare les milliers par une espace insécable étroite. */
const plain = (s: string) => s.replace(/\s/g, ' ')

describe('fmt', () => {
  it('affiche un tiret pour une valeur absente ou illisible', () => {
    expect([fmt(null), fmt(undefined), fmt('abc')]).toEqual(['—', '—', '—'])
  })
  it('formate nombres et chaînes de l’API à la française', () => {
    expect(plain(fmt(1234.567))).toBe('1 234,57')
    expect(plain(fmt('1234.567', 0))).toBe('1 235')
    expect(fmt(0)).toBe('0')
  })
})

it('fmtCompact choisit l’unité, y compris pour les montants négatifs', () => {
  expect([999, 1500, 2_500_000, -3_200_000_000].map(fmtCompact).map(plain)).toEqual(['999', '1,5 K', '2,5 M', '-3,2 Md'])
})

describe('dates', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-02T12:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('todayIso et daysAgoIso traversent les fins de mois', () => {
    expect(todayIso()).toBe('2026-03-02')
    expect(daysAgoIso(3)).toBe('2026-02-27')
  })
})
