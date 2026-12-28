import { expect, it } from 'vitest'
import { documentBlocks, markdownToBlocks, rawTextToBlocks } from './dossierText'

it('Markdown : titres, tableaux, listes et paragraphes deviennent des blocs', () => {
  const blocks = markdownToBlocks('# Titre du document\n\n## Résultats\n\nLe **chiffre** d’affaires [progresse](https://exemple.test).\n\n| Poste | 2026 | 2025 |\n|---|---:|---:|\n| Chiffre d\'affaires | 467 691 | 451 726 |\n| A \\| B | 1 |\n\n- premier\n- **second**\n\n**Le résultat net**\n\nIl monte.', true)
  expect(blocks).toEqual([
    { type: 'subtitle', text: 'Résultats' },
    { type: 'paragraph', text: 'Le chiffre d’affaires progresse (https://exemple.test).' },
    { type: 'table', headers: ['Poste', '2026', '2025'], rows: [["Chiffre d'affaires", '467 691', '451 726'], ['A | B', '1', '']] },
    { type: 'list', items: ['premier', 'second'] },
    { type: 'subtitle', text: 'Le résultat net' },
    { type: 'paragraph', text: 'Il monte.' },
  ])
})

it('texte brut : les colonnes de chiffres alignées redeviennent un tableau, avec son en-tête', () => {
  const raw = [
    'Rapport du troisième trimestre, activité soutenue sur la période.',
    '',
    '                                                SEPT-25      SEPT-26    V A R I A T I O N        %',
    '',
    '      Produit Net Bancaire                         46,2         59,3            +13,1    + 28%',
    '',
    '      Résultat brut',
    "      d'exploitation",
    '                                                   26,2         34,6            +8,4     + 32%',
    '      Résultat net                                 16,9        23,8           +6,9      + 41%',
    '',
    'Les dépôts atteignent 1 293,9 milliards de FCFA, en hausse de 40 % sur un an.',
  ].join('\n')
  expect(rawTextToBlocks(raw)).toEqual([
    { type: 'paragraph', text: 'Rapport du troisième trimestre, activité soutenue sur la période.' },
    { type: 'table', headers: ['Poste', 'SEPT-25', 'SEPT-26', 'VARIATION', '%'], rows: [['Produit Net Bancaire', '46,2', '59,3', '+13,1', '+ 28%'], ["Résultat brut d'exploitation", '26,2', '34,6', '+8,4', '+ 32%'], ['Résultat net', '16,9', '23,8', '+6,9', '+ 41%']] },
    { type: 'paragraph', text: 'Les dépôts atteignent 1 293,9 milliards de FCFA, en hausse de 40 % sur un an.' },
  ])
})

it('texte brut : de la prose sur deux colonnes ou une ligne chiffrée isolée ne deviennent pas un tableau', () => {
  const blocks = rawTextToBlocks('Environnement et régulation          Marché et concurrence\nContraintes persistantes             Concurrence accrue\n\nCapital social      3 150 000 000 FCFA\n\nSuite du texte.')
  expect(blocks.every((b) => b.type === 'paragraph')).toBe(true)
})

it('document : la mise en forme de l’application passe avant le texte brut', () => {
  expect(documentBlocks({ extracted_text: 'brut', formatted_markdown: '## Mis en forme' })).toEqual({ blocks: [{ type: 'subtitle', text: 'Mis en forme' }], source: 'markdown' })
  expect(documentBlocks({ extracted_text: 'Texte seul.', formatted_markdown: null }).source).toBe('brut')
  expect(documentBlocks({ extracted_text: '   ', formatted_markdown: null })).toEqual({ blocks: [], source: null })
})
