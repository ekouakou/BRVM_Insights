import { paragraph, subtitle, table } from './dossierModel'
import type { DossierBlock } from './dossierModel'

/**
 * Mise en forme du texte d'un document (rapport, annonce, analyse collée)
 * en blocs du dossier : titres, paragraphes, listes et surtout TABLEAUX.
 *
 * Deux sources :
 *  - le Markdown déjà mis en forme par l'application (formatted_markdown) :
 *    ses tableaux sont repris tels quels ;
 *  - le texte brut tiré du PDF : les colonnes y sont séparées par plusieurs
 *    espaces, ce qui permet de reconstituer les tableaux de chiffres.
 */

/** Sépare une ligne de tableau Markdown en cellules (« \| » reste une barre dans la cellule). */
function markdownRow(line: string): string[] {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/)
  return cells.map((cell) => inline(cell.replace(/\\\|/g, '|')))
}

/** Retire la mise en forme en ligne (gras, italique, code, liens) : le dossier est rendu en texte simple. */
function inline(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .trim()
}

const isTableSeparator = (line: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-')

/** Convertit du Markdown en blocs du dossier. `skipTitle` : le premier titre de niveau 1 répète celui du document. */
export function markdownToBlocks(markdown: string, skipTitle = false): DossierBlock[] {
  const blocks: DossierBlock[] = []
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  let text: string[] = []
  let items: string[] = []
  let titleSkipped = !skipTitle
  const flush = (): void => {
    if (text.length > 0) blocks.push(paragraph(text.join('\n')))
    if (items.length > 0) blocks.push({ type: 'list', items })
    text = []
    items = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    if (trimmed === '' || /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flush()
      continue
    }
    if (/^```/.test(trimmed)) continue
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (heading) {
      flush()
      if (heading[1].length === 1 && !titleSkipped) titleSkipped = true
      else blocks.push(subtitle(inline(heading[2].replace(/#+\s*$/, ''))))
      continue
    }
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      flush()
      const headers = markdownRow(trimmed)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        const cells = markdownRow(lines[i])
        rows.push(headers.map((_, column) => cells[column] ?? ''))
        i++
      }
      i--
      if (rows.length > 0) blocks.push(table(headers.map((h, column) => h || `Colonne ${column + 1}`), rows))
      else blocks.push(paragraph(headers.join(' — ')))
      continue
    }
    const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(trimmed)
    if (item) {
      if (text.length > 0) flush()
      items.push(inline(item[1]))
      continue
    }
    // Ligne entièrement en gras : c'est un intertitre.
    const bold = /^(\*\*|__)(.+)\1:?$/.exec(trimmed)
    if (bold && bold[2].length <= 120) {
      flush()
      blocks.push(subtitle(inline(bold[2])))
      continue
    }
    if (items.length > 0) flush()
    text.push(inline(trimmed.replace(/^>\s?/, '')))
  }
  flush()
  return blocks
}

/** Une cellule de chiffres : 46,2 · 1 293,9 · +39% · (4,6) · -20,0 · 12.5 % · n.s. · — */
const NUMERIC = /^[+\-−–(]?\s?\d[\d  .,']*\)?\s?(%|pts?|pbs?|x|M|Mds?|FCFA|F ?CFA|XOF|MFCFA)?$|^(-|–|—|n\.?[sd]\.?|n\/a|na)$/i

/** Découpe une ligne du texte brut en cellules, là où le PDF d'origine alignait des colonnes (2 espaces ou plus). */
function cellsOf(line: string): string[] {
  return line.trim().split(/\s{2,}|\t+/).map((cell) => cell.trim()).filter((cell) => cell !== '')
}

function isDataRow(cells: string[]): boolean {
  if (cells.length < 2) return false
  const numeric = cells.filter((cell) => NUMERIC.test(cell)).length
  // Au moins un chiffre, et les chiffres dominent hors libellé : sinon c'est de la prose sur deux colonnes.
  return numeric >= 1 && numeric >= cells.length - 1
}

/** Texte de titres étirés par la mise en page (« V A R I A T I O N ») ramené à des mots. */
function squeeze(value: string): string {
  const tokens = value.trim().split(/\s+/)
  const letters = tokens.join('').length
  return tokens.length >= 3 && letters / tokens.length <= 2.2 && !/\d/.test(value) ? tokens.join('') : value
}

const tidyLine = (line: string): string => line.replace(/[ \t ]+/g, ' ').trim()

/** Convertit le texte brut d'un PDF en blocs : paragraphes, et tableaux là où des colonnes de chiffres sont alignées. */
export function rawTextToBlocks(raw: string): DossierBlock[] {
  const blocks: DossierBlock[] = []
  const lines = raw.replace(/\r\n?/g, '\n').replace(/\f/g, '\n').split('\n')
  let text: string[] = []
  // Les mêmes lignes, avant nettoyage : l'espacement d'origine sert à retrouver les colonnes d'un en-tête.
  let textRaw: string[] = []
  const pushText = (line: string): void => {
    text.push(tidyLine(line))
    textRaw.push(line)
  }
  const flushText = (): void => {
    const joined = text.join('\n').replace(/\n{3,}/g, '\n\n').trim()
    if (joined !== '') blocks.push(paragraph(joined))
    text = []
    textRaw = []
  }

  let i = 0
  while (i < lines.length) {
    const cells = cellsOf(lines[i])
    if (!isDataRow(cells)) {
      pushText(lines[i])
      i++
      continue
    }
    // Début d'un tableau : on avale les lignes de chiffres qui suivent, en tolérant les lignes vides
    // et les libellés coupés sur plusieurs lignes (rattachés à la ligne de chiffres suivante).
    const rows: string[][] = []
    let pendingLabel: string[] = []
    let j = i
    let gap = 0
    while (j < lines.length) {
      const current = cellsOf(lines[j])
      if (current.length === 0) {
        gap++
        if (gap > 4) break
        j++
        continue
      }
      if (isDataRow(current)) {
        // Ligne faite uniquement de chiffres : son libellé est sur les lignes juste au-dessus.
        const onlyNumbers = current.every((cell) => NUMERIC.test(cell))
        if (onlyNumbers && pendingLabel.length > 0) rows.push([pendingLabel.join(' '), ...current])
        else if (onlyNumbers) rows.push(['', ...current])
        else rows.push([squeeze(current[0]), ...current.slice(1)])
        pendingLabel = []
        gap = 0
        j++
        continue
      }
      // Libellé seul, court, possiblement suivi d'une ligne de chiffres.
      if (current.length === 1 && current[0].length <= 60 && pendingLabel.length < 3) {
        pendingLabel.push(current[0])
        gap = 0
        j++
        continue
      }
      break
    }
    if (rows.length < 2) {
      // Une seule ligne « chiffrée » : ce n'est pas un tableau.
      for (let k = i; k < j; k++) pushText(lines[k])
      i = j
      continue
    }

    const width = Math.max(...rows.map((row) => row.length))
    // En-tête : la dernière ligne de texte avant le tableau, si elle est elle-même découpée en colonnes.
    let headers: string[] | null = null
    for (let back = text.length - 1; back >= 0 && back >= text.length - 6; back--) {
      if (text[back] === '') continue
      const candidate = cellsOf(textRaw[back]).map(squeeze)
      if (candidate.length >= width - 1 && candidate.length <= width && candidate.length >= 2) {
        headers = candidate.length === width ? candidate : ['Poste', ...candidate]
        text.splice(back, 1)
        textRaw.splice(back, 1)
      }
      break
    }
    flushText()
    const finalHeaders = (headers ?? ['Poste', ...Array.from({ length: width - 1 }, (_, n) => `Valeur ${n + 1}`)]).slice(0, width)
    while (finalHeaders.length < width) finalHeaders.push(`Valeur ${finalHeaders.length}`)
    blocks.push(table(finalHeaders, rows.map((row) => [...row, ...Array.from({ length: width - row.length }, () => '')])))
    // Libellés restés sans chiffres : ils n'appartiennent pas au tableau, on les rend au texte.
    for (const label of pendingLabel) pushText(label)
    i = j
  }
  flushText()
  return blocks
}

/** Le meilleur rendu disponible pour un document : la mise en forme de l'application si elle existe, sinon le texte brut restructuré. */
export function documentBlocks(document: { extracted_text?: string | null; formatted_markdown?: string | null }): { blocks: DossierBlock[]; source: 'markdown' | 'brut' | null } {
  const markdown = document.formatted_markdown?.trim()
  if (markdown) return { blocks: markdownToBlocks(markdown, true), source: 'markdown' }
  const raw = document.extracted_text ?? ''
  if (raw.trim() === '') return { blocks: [], source: null }
  return { blocks: rawTextToBlocks(raw), source: 'brut' }
}
