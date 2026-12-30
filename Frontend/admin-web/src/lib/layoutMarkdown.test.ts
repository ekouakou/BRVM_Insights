import { expect, test } from 'vitest'
import { layoutToMarkdown } from './layoutMarkdown'

const text = (...lines: string[]) => lines.join('\n')

test('tableau : colonnes retrouvées par position, intitulé répété, titre et phrases à part', () => {
  const md = layoutToMarkdown(
    text(
      'RAPPORT D’ACTIVITÉ AU 1er TRIMESTRE 2026',
      '',
      '                                                                 Variation 2026 vs 2025',
      'BILAN SOCIAL                       31/03/2025     31/03/2026      Valeur            %',
      'En millions de FCFA',
      'Crédits nets à la clientèle           547 784        523 300     -24 484       -4,47%',
      'Dépôts de la clientèle                870 535        996 392     125 857       14,46%',
      '',
      '',
      '',
      'II. COMMENTAIRES',
      'Les ressources de la clientèle augmentent de 14,5% au premier trimestre 2026, comparé au',
      'premier trimestre 2025.',
    ),
  )
  expect(md).toBe(
    text(
      '### RAPPORT D’ACTIVITÉ AU 1er TRIMESTRE 2026',
      '',
      '| BILAN SOCIAL | 31/03/2025 | 31/03/2026 | Variation 2026 vs 2025 Valeur | Variation 2026 vs 2025 % |',
      '| --- | ---: | ---: | ---: | ---: |',
      '| En millions de FCFA |  |  |  |  |',
      '| Crédits nets à la clientèle | 547 784 | 523 300 | -24 484 | -4,47% |',
      '| Dépôts de la clientèle | 870 535 | 996 392 | 125 857 | 14,46% |',
      '',
      '### II. COMMENTAIRES',
      '',
      'Les ressources de la clientèle augmentent de 14,5% au premier trimestre 2026, comparé au premier trimestre 2025.',
    ),
  )
})

/** Les libellés du passif commencent une seule espace après les chiffres de l'actif. */
const side = (a: string, a1: string, a2: string, p: string, p1: string, p2: string) =>
  a.padEnd(20) + a1.padStart(10) + a2.padStart(12) + ' ' + p.padEnd(26) + p1.padStart(10) + p2.padStart(12)

test('actif et passif côte à côte : la valeur et le libellé collés sont séparés', () => {
  const md = layoutToMarkdown(
    text(
      side('ACTIF', '2024', '2025', 'PASSIF', '2024', '2025'),
      side('Caisse', '38 368', '40 349', 'Dettes', '10 611', '31 099'),
      side('Créances clients', '138 038', '84 990', 'Provisions réglementées', '160', '160'),
      side('Autres actifs', '21 066', '18 784', 'Primes liées au capital', '2 429', '2 429'),
      side('TOTAL', '865 432', '1 020 004', 'TOTAL', '865 432', '1 020 004'),
    ),
  )
  expect(md).toContain('| Créances clients | 138 038 | 84 990 | Provisions réglementées | 160 | 160 |')
  expect(md).toContain('| TOTAL | 865 432 | 1 020 004 | TOTAL | 865 432 | 1 020 004 |')
})

test('libellé coupé, signe moins isolé et « er » en exposant', () => {
  const wrapped = layoutToMarkdown(text('Ventes                 100      200', 'Résultat des activités', '                        11      368', 'ordinaires avant impôt'))
  expect(wrapped).toContain('| Résultat des activités ordinaires avant impôt | 11 | 368 |')
  const signed = layoutToMarkdown(text('Produits            1 037      629', 'Charges       -       563      341', 'Risque        -       103       62'))
  expect(signed).toContain('| Charges | - 563 | 341 |')
  expect(layoutToMarkdown(text('                er', 'Hausse au 1 trimestre 2024.').replace('                er', '           er'))).toBe('Hausse au 1er trimestre 2024.')
})

test('un texte sans tableau reste du texte ; les signes du markdown sont neutralisés', () => {
  expect(layoutToMarkdown('Prix *net* de l’action\n\n• Hausse du CA\n\f2) Suite | fin')).toBe('Prix \\*net\\* de l’action\n\n- Hausse du CA\n\n2\\) Suite \\| fin')
  expect(layoutToMarkdown('')).toBe('')
})

test('un intitulé imprimé au-dessus de chaque colonne n’est écrit qu’une fois par colonne', () => {
  const md = layoutToMarkdown(
    text(
      '                 EXERCICE au EXERCICE au EXERCICE au',
      'ACTIFS            31/12/2023  31/12/2022  31/12/2021',
      'Stocks            23 607 160  27 771 065  18 041 507',
      'Clients           10 536 313   6 789 445   5 688 331',
    ),
  )
  expect(md).toContain('| ACTIFS | EXERCICE au 31/12/2023 | EXERCICE au 31/12/2022 | EXERCICE au 31/12/2021 |')
})
