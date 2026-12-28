import { expect, it } from 'vitest'
import { companyDossierToMarkdown } from './companyDossier'
import { buildRankingsDossier, rankingsFileName } from './rankingsDossier'
import { rankingsPrompt } from './rankingsPrompt'
import { amplitude, beyondChance, buildSeries, exposureReading, factorTrends, followUps, hourShares, marketLink, marketWeekdays, missingSessions, ranksBy, sessionMeans, volumeSpikes } from './rankingsStats'
import type { RankingsDaily } from './rankingsStats'

const quote = (company_id: number, date: string, close: number, variation_percent: number, volume: number) => ({ company_id, date, open: close, close, variation_percent, volume, turnover: volume * close })
const empty: RankingsDaily = { quotes: [], flow: [], hourly: [], book: [], indices: [], dividends: [], splits: [], meetings: [], holidays: [], companies: [], index_series: [], factors: [], factor_values: [], rate_before: [], company_factors: [], sector_factors: [], valuation: [], news: [] }
// 7, 8 et 9 décembre 2026 : lundi, mardi, mercredi.
const daily: RankingsDaily = {
  ...empty,
  quotes: [
    quote(1, '2026-12-07', 100, 0, 10), quote(2, '2026-12-07', 200, 1, 50),
    quote(1, '2026-12-08', 107, 7, 30), quote(2, '2026-12-08', 190, -5, 5),
    quote(1, '2026-12-09', 110, 2.8, 0), quote(2, '2026-12-09', 190, 3, 8),
  ],
  flow: [{ company_id: 1, date: '2026-12-08', executed_volume: 30, buy_volume: 15, sell_volume: 5, executed_value: 3000, buy_value: 1500, sell_value: 500, low_seen: 99, high_seen: 108 }],
  hourly: [
    { company_id: 1, hour: null, executed_volume: 10, buy_volume: 0, sell_volume: 0, executed_value: 1000, buy_value: 0, sell_value: 0, days: 1 },
    { company_id: 1, hour: 10, executed_volume: 30, buy_volume: 15, sell_volume: 5, executed_value: 3000, buy_value: 1500, sell_value: 500, days: 1 },
  ],
  dividends: [{ company_id: 2, date: '2026-12-08', net_amount: 12.5 }],
  companies: [{ company_id: 1, symbol: 'AAA', name: 'Alpha', sector_id: 1, sector: 'Banque' }, { company_id: 2, symbol: 'BBB', name: 'Bravo', sector_id: null, sector: null }],
}
const names = [{ company_id: 1, symbol: 'AAA', name: 'Alpha', sector: 'Banque' }, { company_id: 2, symbol: 'BBB', name: 'Bravo', sector: null }]
const volume = names.map((n) => ({ ...n, shares_outstanding: 1000, total_volume: 40, total_turnover: 4000, trading_days: 3, turnover_percent: 4, shares_remaining_estimate: 960, fully_rotated: false }))

it('chaque séance porte ses trois classements : performance, volume, pression', () => {
  const md = companyDossierToMarkdown(buildRankingsDossier({ daily, volume }, '2026-12-07', '2026-12-09'))
  const day = md.slice(md.indexOf('### Mardi 2026-12-08'), md.indexOf('### Lundi 2026-12-07'))
  expect(day).toContain('| 1 | 1 | AAA | 107 | 107 | +7 % | +7 % | 99 | 108 | 30 | 3 210 | 75 % | 25 % | — | — | — |')
  expect(day).toContain('| 2 | 2 | BBB | 190 | 190 | -5 % | -5 % |')
  // Aucun échange ce jour-là : pas de rang par volume.
  expect(md.slice(md.indexOf('### Mercredi 2026-12-09'))).toContain('| 2 | — | AAA |')
  expect(md).toContain('| 2026-12-08 | +7 | -5 |')
  expect(md).toContain('| 2026-12-08 | BBB | Paiement de dividende | 12,5 FCFA nets par action |')
})

it('rubrique absente et variation incohérente : dites dans les limites', () => {
  const dossier = buildRankingsDossier({ daily, volume }, '2026-12-07', '2026-12-09', ['Liquidité et pression : panne'])
  const md = companyDossierToMarkdown(dossier)
  expect(dossier.sections.some((s) => s.title === 'Classement par liquidité et pression')).toBe(false)
  expect(md).toContain('Rubrique non chargée. Liquidité et pression : panne')
  // 190 → 190 fait 0 %, la variation publiée dit +3 %.
  expect(md).toContain('Variations à vérifier (1)')
  expect(md).toContain('| 2026-12-09 | BBB | 190 | 190 | +3 % | 0 % |')
})

it('lendemains, série en cours et heures', () => {
  const [a] = buildSeries(daily)
  expect(a.streak).toBe(2)
  expect(a.idle).toBe(1)
  // Un seul lendemain de hausse : le 9 après le 8.
  expect(followUps(a)[0]).toEqual({ count: 1, average: 2.8, upShare: 100 })
  expect(hourShares(daily.hourly).market.map((h) => [h.hour, h.share, h.buyShare])).toEqual([[10, 75, 75], [null, 25, null]])
  expect([...ranksBy([{ company_id: 1, v: 3 }, { company_id: 2, v: null }, { company_id: 3, v: 1 }], (r) => r.v, true)]).toEqual([[3, 1], [1, 2]])
})

it('volume inhabituel : comparé aux vingt séances d’avant, avec la suite', () => {
  const quotes = Array.from({ length: 28 }, (_, i) => quote(1, `2026-11-${String(i + 1).padStart(2, '0')}`, i < 25 ? 100 : 110, i === 21 ? 4 : 0, i === 20 ? 35 : 10))
  const [series] = buildSeries({ ...empty, quotes })
  const spikes = volumeSpikes(series)
  expect(spikes).toHaveLength(1)
  expect(spikes[0]).toMatchObject({ date: '2026-11-21', multiple: 3.5, next: 4 })
  expect(spikes[0].later).toBeCloseTo(10)
})

it('séances absentes : jours ouvrés seulement, hors fermetures connues', () => {
  expect(missingSessions(['2026-12-23', '2026-12-29'], [{ date: '2026-12-25' }])).toEqual(['2026-12-24', '2026-12-28'])
})

it('nom de fichier', () => expect(rankingsFileName('2026-06-01', '2026-12-28', 'pdf')).toBe('classements_BRVM_2026-06-01_2026-12-28.pdf'))

it('le prompt ouvre le document et demande les trois fichiers', () => {
  const dossier = buildRankingsDossier({ daily, volume }, '2026-12-07', '2026-12-09')
  expect(dossier.sections[0].title).toBe('Consigne d’analyse (prompt)')
  const md = companyDossierToMarkdown(dossier)
  expect(md).toContain('période du 2026-12-07 au 2026-12-09')
  for (const format of ['HTML', 'PDF au format A4', 'Markdown']) expect(rankingsPrompt('a', 'b')).toContain(format)
})

it('heures et pression en valeur : une action à bas prix ne fait pas le marché à elle seule', () => {
  const sums = (executed_volume: number, executed_value: number, buy: number) => ({ executed_volume, buy_volume: 0, sell_volume: 0, executed_value, buy_value: executed_value * buy, sell_value: executed_value * (1 - buy), days: 1 })
  // 10 h : un million de titres à 1 FCFA, tous vendus ; 11 h : cent titres à 90 000 FCFA, tous achetés.
  const { market } = hourShares([{ company_id: 1, hour: 10, ...sums(1_000_000, 1_000_000, 0) }, { company_id: 2, hour: 11, ...sums(100, 9_000_000, 1) }])
  expect(market.map((h) => [h.hour, h.share, h.buyShare])).toEqual([[10, 10, 0], [11, 90, 100]])
})

it('jour de la semaine : compté en séances, astérisque seulement au-delà du hasard', () => {
  // Deux entreprises qui bougent ensemble sur six semaines : six lundis, pas douze.
  const quotes = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 9, 5 + Math.floor(i / 5) * 7 + (i % 5))).toISOString().slice(0, 10)
    const variation = i % 5 === 0 ? 2 + (i % 2) * 0.1 : (i % 3) - 1
    return [quote(1, date, 100, variation, 10), quote(2, date, 100, variation, 10)]
  }).flat()
  const means = sessionMeans(buildSeries({ ...empty, quotes }))
  const days = marketWeekdays(means, (iso) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7)
  expect(days[0]).toMatchObject({ count: 6, notable: true })
  expect(days[0].average).toBeCloseTo(2.05)
  expect(days[2].notable).toBe(false)
  expect(beyondChance([1, -1, 1, -1], 0)).toBe(false)
})

it('amplitude face aux frais, bêta et facteurs', () => {
  const closes = [100, 101, 100, 104, 100, 106, 100]
  const [series] = buildSeries({ ...empty, quotes: closes.map((close, i) => quote(1, `2026-11-0${i + 1}`, close, i === 0 ? 0 : (close / closes[i - 1] - 1) * 100, 10)) })
  const a = amplitude(series, 2.4)
  expect(a.one).toBeCloseTo(3.9, 1)
  // Sur 5 séances : 100 > 106 (+6 %) dépasse le coût, 101 > 100 (-1 %) non.
  expect(a.fiveBeyondCost).toBe(50)
  expect(marketLink(series, new Map()).beta).toBeNull()

  const factors = [{ factor_id: 1, code: 'CACAO', name: 'Cacao', category: 'matiere_premiere' as const, unit: 'USD/kg', frequency: 'mensuel' as const, source_name: 'x' }]
  const factor_values = [{ factor_id: 1, date: '2026-06-01', value: 8 }, { factor_id: 1, date: '2026-08-01', value: 5 }, { factor_id: 1, date: '2026-11-01', value: 6 }]
  const trend = factorTrends({ ...empty, factors, factor_values }, '2026-06-15').get(1)!
  expect(trend.overPeriod).toBeCloseTo(-25)
  expect(trend.over3Months).toBeCloseTo(20)
  expect(trend.over12Months).toBeNull()
  expect([exposureReading(20, -1), exposureReading(20, 1), exposureReading(3, 1), exposureReading(20, 0), exposureReading(null, 1)]).toEqual(['Vent contraire', 'Vent porteur', 'Stable', 'À surveiller', 'Inconnu'])
})
