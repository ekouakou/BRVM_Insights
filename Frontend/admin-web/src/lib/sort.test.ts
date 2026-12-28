import { expect, it } from 'vitest'
import { compareNullable, type SortDir } from './sort'

const sorted = <T extends number | string | null | undefined>(values: T[], dir: SortDir) => [...values].sort((a, b) => compareNullable(a, b, dir))

it('trie les nombres numériquement, pas alphabétiquement', () => {
  expect(sorted([10, 9, 100], 'asc')).toEqual([9, 10, 100])
  expect(sorted([10, 9, 100], 'desc')).toEqual([100, 10, 9])
})
it('place les valeurs manquantes en dernier dans les deux sens', () => {
  expect(sorted([null, 2, 0], 'asc')).toEqual([0, 2, null])
  expect(sorted([null, 2, 0], 'desc')).toEqual([2, 0, null])
  expect(compareNullable(null, undefined, 'asc')).toBe(0)
})
it('trie les chaînes en tenant compte des accents', () => {
  expect(sorted(['Zeta', 'École', 'Alpha'], 'asc')).toEqual(['Alpha', 'École', 'Zeta'])
})
