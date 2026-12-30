import { expect, test } from 'vitest'
import type { AccountHistory, AccountLine } from './accountLines'
import { highlightsOf, isImportant, trendOf, withRatios } from './accountRatios'

let id = 0
const line = (label: string, values: Record<string, number>, section: AccountLine['section'] = 'resultat'): AccountLine => ({
  id: ++id, label, section, value_kind: 'montant', sort_order: 0,
  values: Object.entries(values).map(([period_end_date, value]) => ({ period_end_date, value, source: 'rapport', source_report_id: 1 })),
})
const history = (...lines: AccountLine[]): AccountHistory => ({ lines, periods: [...new Set(lines.flatMap((l) => l.values.map((v) => v.period_end_date)))].sort(), reports: [] })
const valueOf = (h: AccountHistory, label: string, date: string) => h.lines.find((l) => l.label === label)?.values.find((v) => v.period_end_date === date)?.value
const [Y4, Y5, S6] = ['2024-12-31', '2025-12-31', '2026-06-30']

// Tractafric Motors, SYSCOHADA, chiffres publiés.
const tractafric = history(
  line("Chiffre d'affaires (SYSCOHADA)", { [Y4]: 74676306247, [Y5]: 81126957415, [S6]: 41713827693 }),
  line('Achats de marchandises (SYSCOHADA)', { [Y4]: -59454729978, [Y5]: -65036140518, [S6]: -29864413282 }),
  line('Variation de stocks de marchandises (SYSCOHADA)', { [Y4]: 1542911624, [Y5]: 2049389711, [S6]: -1621079823 }),
  line("Excédent brut d'exploitation (SYSCOHADA)", { [Y4]: 3683900171, [Y5]: 5786739022 }),
  line("Résultat d'exploitation (SYSCOHADA)", { [Y4]: 1775583466, [Y5]: 4240878619 }),
  line('Résultat hors activités ordinaires (SYSCOHADA)', { [Y4]: 1861054906, [Y5]: -17839825 }),
  line('Résultat net (SYSCOHADA)', { [Y4]: 2346711607, [Y5]: 2367384402 }),
  line('Capitaux propres (SYSCOHADA)', { [Y4]: 11283033493, [Y5]: 11530737895 }, 'bilan'),
  line('Emprunts et dettes financières diverses (SYSCOHADA)', { [Y4]: 8000000, [Y5]: 8000000 }, 'bilan'),
  line('Dettes de location acquisition (SYSCOHADA)', { [Y4]: 738050773, [Y5]: 856121065 }, 'bilan'),
  line('Banques et crédits de trésorerie (SYSCOHADA)', { [Y4]: 2540834964, [Y5]: 6287553511 }, 'bilan'),
  line('Total trésorerie-actif (SYSCOHADA)', { [Y4]: 3089915672, [Y5]: 2195986066 }, 'bilan'),
  line('Total actif circulant (SYSCOHADA)', { [Y5]: 39357874090 }, 'bilan'),
  line('Total passif circulant (SYSCOHADA)', { [Y5]: 28090546719 }, 'bilan'),
  line("Flux d'exploitation (SYSCOHADA)", { [Y5]: -1854572074 }, 'flux'),
  line('Résultat net', { '2023-12-31': 2044698000 }),
)

test('ratios calculés pour chaque période, chaque norme à part', () => {
  const h = withRatios(tractafric)
  expect(valueOf(h, 'Marge brute (SYSCOHADA)', Y5)).toBe(18140206608)
  expect(valueOf(h, 'Marge brute (%) (SYSCOHADA)', Y5)).toBe(22.36)
  expect(valueOf(h, 'ROE (%) (SYSCOHADA)', Y5)).toBe(20.53)
  expect(valueOf(h, 'Dette financière nette (SYSCOHADA)', Y5)).toBe(4955688510)
  expect(valueOf(h, 'Dette nette / EBITDA (années) (SYSCOHADA)', Y5)).toBe(0.86)
  expect(valueOf(h, 'Liquidité générale (fois) (SYSCOHADA)', Y5)).toBe(1.21)
  // Les chiffres d'une norme ne complètent jamais l'autre ; un montant absent ne donne pas de ratio.
  expect(h.lines.filter((l) => l.values.some((v) => v.source === 'calcul') && !l.label.endsWith('(SYSCOHADA)'))).toEqual([])
  expect(valueOf(h, 'ROE (%) (SYSCOHADA)', S6)).toBeUndefined()
  expect(new Set(h.lines.map((l) => l.id)).size).toBe(h.lines.length)
})

test('un ratio déjà connu est gardé, seules les périodes vides sont calculées', () => {
  const roe: AccountLine = { id: -1, label: 'ROE (%)', section: 'ratios', value_kind: 'pourcentage', sort_order: 0, values: [{ period_end_date: Y4, value: 12, source: 'fondamentaux', source_report_id: 3 }] }
  const h = withRatios(history(line('Résultat net', { [Y4]: 20, [Y5]: 30 }), line('Capitaux propres', { [Y4]: 100, [Y5]: 100 }), roe))
  expect(h.lines.filter((l) => l.label === 'ROE (%)')).toHaveLength(1)
  // « Marge brute » et « Marge brute (%) » ne se confondent pas, quel que soit leur ordre.
  const gross: AccountLine = { ...roe, id: -2, label: 'Marge brute (%)', values: [{ period_end_date: Y5, value: 40, source: 'fondamentaux', source_report_id: 3 }] }
  const g = withRatios(history(line("Chiffre d'affaires", { [Y4]: 100, [Y5]: 200 }), line('Achats consommés', { [Y4]: -70, [Y5]: -120 }), gross))
  expect([valueOf(g, 'Marge brute', Y4), valueOf(g, 'Marge brute', Y5), valueOf(g, 'Marge brute (%)', Y4), valueOf(g, 'Marge brute (%)', Y5)]).toEqual([30, 80, 30, 40])
  expect(h.lines.find((l) => l.label === 'ROE (%)')!.values.map((v) => [v.value, v.source])).toEqual([[12, 'fondamentaux'], [30, 'calcul']])
})

test('à retenir : dette en hausse, trésorerie consommée, gain exceptionnel de l’année d’avant', () => {
  const found = highlightsOf(withRatios(tractafric), '12-31')!
  expect([found.year, found.norm]).toEqual([2025, 'SYSCOHADA'])
  const texts = (tone: string) => found.items.filter((i) => i.tone === tone).map((i) => i.text.replace(/[\u00a0\u202f]/g, ' '))
  expect(texts('vigilance')).toEqual([
    'L’activité a consommé de la trésorerie (-1,85 Md FCFA) alors que la société est bénéficiaire. Regarde du côté des stocks, des clients et des fournisseurs.',
    'La dette nette atteint 4,96 Md FCFA, soit 43 % des capitaux propres (197 M FCFA un an plus tôt).',
  ])
  expect(texts('bon')).toContain('Résultat d’exploitation +138,8 %, à 4,24 Md FCFA.')
  expect(texts('info').join(' ')).toContain('Le résultat de 2024 comprend 1,86 Md FCFA d’éléments exceptionnels')
})

test('lignes importantes et sens de l’évolution', () => {
  const net = line('Résultat net (SYSCOHADA)', {})
  const debt = line('Dette financière nette', {})
  expect([net, debt, line('Transports', {})].map(isImportant)).toEqual([true, true, false])
  expect([trendOf(net, 12), trendOf(debt, 12), trendOf(debt, -12), trendOf(net, 0.4), trendOf(net, null)]).toEqual(['bon', 'vigilance', 'bon', null, null])
})

test('sans les découverts bancaires, l’absence de dette nette n’est pas affirmée', () => {
  const base = [line('Résultat net', { [Y5]: 10e9 }), line('Trésorerie', { [Y5]: 5e9 }, 'bilan')]
  const debtItem = (...more: AccountLine[]) => highlightsOf(withRatios(history(...base, ...more)), '12-31')!.items.find((i) => i.label === 'Dette financière nette')
  expect(debtItem(line('Dette totale', { [Y5]: 2e9 }, 'bilan'))).toMatchObject({ tone: 'info', text: expect.stringContaining('sans compter d’éventuels découverts') })
  expect(debtItem(line('Découverts bancaires', { [Y5]: 2e9 }, 'bilan'))).toMatchObject({ tone: 'bon' })
})
