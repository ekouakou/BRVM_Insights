import { expect, it, vi } from 'vitest'
import { downloadCsv } from './csv'
import { triggerDownload } from './download'

vi.mock('./download', () => ({ triggerDownload: vi.fn() }))

it('produit un CSV lisible par Excel FR, avec échappement', () => {
  downloadCsv('cours.csv', ['Société', 'Cours'], [['Dupont; "Fils"', 12.5], ['Ligne\nbis', null], ['Zéro', 0]])
  expect(triggerDownload).toHaveBeenCalledExactlyOnceWith(
    'cours.csv',
    '\uFEFFSociété;Cours\r\n"Dupont; ""Fils""";12.5\r\n"Ligne\nbis";\r\nZéro;0',
    'text/csv;charset=utf-8;',
  )
})
