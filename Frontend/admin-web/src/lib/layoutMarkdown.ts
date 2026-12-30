/**
 * Met en forme en markdown le texte extrait d'un PDF, sans IA. L'extraction
 * garde la mise en page (colonnes alignées par des espaces) : les tableaux se
 * retrouvent à la position des chiffres, les titres à leur casse. Aucun mot
 * ni chiffre n'est ajouté, corrigé ou retiré ; au pire, une ligne est mal rangée.
 * Fonctions pures, testées dans layoutMarkdown.test.ts.
 */

interface Cell {
  start: number
  end: number
  text: string
}
interface Line {
  raw: string
  cells: Cell[]
  /** 'data' : des chiffres en colonnes ; 'header' : des dates ou années seules ; 'text' : plusieurs morceaux sans chiffre ; 'single' ; 'blank'. */
  kind: 'data' | 'header' | 'text' | 'single' | 'blank'
}
interface Column {
  start: number
  end: number
}

const NUMBER = /^[(+\-−–]?\s?(?:\d[\d\s.,·]*|\d+)(?:\s?%|\))*\s?(?:pts?|x)?$/i
const DASH = /^[-−–]+$/
const DATE = /^(?:(?:19|20)\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|(?:T|S)[1-4][\s-]?(?:20)?\d{2}|[a-zéûô]{3,9}\.?[\s-](?:19|20)\d{2})$/i
const MAX_BLANKS_IN_TABLE = 2
const MAX_HEADER_LINES = 6

const isDate = (text: string) => DATE.test(text)
const isValue = (text: string) => !isDate(text) && (NUMBER.test(text) || DASH.test(text))

function toLine(raw: string): Line {
  const cells = [...raw.matchAll(/\S+(?: \S+)*/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }))
  let kind: Line['kind'] = 'text'
  if (cells.length === 0) kind = 'blank'
  else if (cells.some((c) => NUMBER.test(c.text) && !isDate(c.text)) && cells.length > 1) kind = 'data'
  else if (cells.some((c) => isDate(c.text)) && cells.length > 1) kind = 'header'
  else if (cells.length === 1) kind = 'single'
  return { raw, cells, kind }
}

/** « er » imprimé en exposant sort seul, au-dessus de sa ligne : on le remet après son chiffre. */
function joinSuperscripts(lines: string[]): string[] {
  const result: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const marks = [...lines[i].matchAll(/\S+/g)]
    let next = lines[i + 1]
    if (next !== undefined && marks.length > 0 && marks.every((m) => /^(?:er|ère|ere|e|è|ème|eme|nd|nde)$/.test(m[0]))) {
      let ok = true
      for (const mark of marks.reverse()) {
        const at = [0, -1, 1, -2, 2, -3, 3, -4, 4].map((d) => mark.index + d).find((p) => p > 0 && /\d/.test(next![p - 1] ?? '') && /\s|$/.test(next![p] ?? ''))
        if (at === undefined) ok = false
        else next = next.slice(0, at) + mark[0] + next.slice(at)
      }
      if (ok) {
        result.push(next)
        i++
        continue
      }
    }
    result.push(lines[i])
  }
  return result
}

/** Un tableau : de sa première ligne d'en-tête à sa dernière ligne de chiffres. */
interface Block {
  from: number
  firstData: number
  to: number
}

function findTables(lines: Line[]): Block[] {
  const blocks: Block[] = []
  let floor = 0
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].kind !== 'data') continue
    let last = i
    let dataRows = 1
    let blanks = 0
    let gap = 0
    for (let j = i + 1; j < lines.length; j++) {
      const { kind, cells } = lines[j]
      if (kind === 'blank') {
        if (++blanks > MAX_BLANKS_IN_TABLE) break
        continue
      }
      // De nouvelles dates en tête de colonnes : un autre tableau commence.
      if (kind === 'header') break
      if (kind === 'data') {
        last = j
        dataRows++
        blanks = 0
        gap = 0
      } else {
        // Une phrase, ou trop de lignes sans chiffre : le tableau est fini.
        if (++gap > 3 || cells.some((c) => c.text.length > 90)) break
        blanks = 0
      }
    }
    // Une ligne isolée n'est un tableau que si elle aligne plusieurs valeurs.
    if (dataRows < 2 && lines[i].cells.filter((c) => isValue(c.text)).length < 2) continue

    // En-tête : ce qui précède et s'étale en colonnes.
    let from = i
    let empty = 0
    // Un texte seul n'appartient à l'en-tête que s'il est au-dessus des chiffres, pas du libellé.
    const overValues = (cell: Cell) => (cell.start + cell.end) / 2 > (lines[i].cells[1]?.start ?? 0) - 5
    for (let j = i - 1; j >= floor && i - j <= MAX_HEADER_LINES + 3; j--) {
      const line = lines[j]
      if (line.kind === 'blank') {
        if (++empty > 2) break
        continue
      }
      if (line.kind === 'data' || line.cells.some((c) => c.text.length > 90)) break
      // Un long titre en capitales, même centré au-dessus des chiffres, n'est pas un intitulé de colonne.
      if (line.kind === 'single' && (!overValues(line.cells[0]) || (isHeading(line.cells[0].text) && line.cells[0].text.length > 30))) {
        // Le titre du tableau reste au-dessus, sauf si l'en-tête se poursuit sur la ligne suivante, à sa droite.
        const beside = lines[j + 1]
        const continued = beside.kind === 'single' && beside.cells[0].start > line.cells[0].end
        if (isHeading(line.cells[0].text) && !continued && lines.slice(j + 1, i).some((l) => l.kind === 'header' || l.kind === 'text')) break
        const above = lines[j - 1]?.kind
        if (from !== i && !continued && above !== 'text' && above !== 'header') break
      }
      empty = 0
      from = j
    }
    // La fin d'un libellé coupé en deux, sous la dernière ligne de chiffres.
    const tail = lines[last + 1]
    if (tail?.kind === 'single' && /^\p{Ll}/u.test(tail.cells[0].text) && lines[last - 1]?.kind === 'single' && !overValues(tail.cells[0])) last++
    blocks.push({ from, firstData: i, to: last })
    floor = last + 1
    i = last
  }
  return blocks
}

/** Les colonnes : les zones occupées par les lignes de chiffres, séparées par du blanc sur (presque) toute la hauteur. */
function findColumns(rows: Line[]): Column[] {
  const width = Math.max(...rows.map((r) => r.raw.length))
  const used = new Array<number>(width + 1).fill(0)
  for (const row of rows) for (const cell of row.cells) for (let x = cell.start; x < cell.end; x++) used[x]++
  const tolerated = Math.floor(rows.length * 0.06)
  const columns: Column[] = []
  let start = -1
  for (let x = 0; x <= width; x++) {
    const filled = used[x] > tolerated
    if (filled && start < 0) start = x
    if (!filled && start >= 0) {
      columns.push({ start, end: x })
      start = -1
    }
  }
  return columns
}

const overlap = (cell: Column, column: Column) => Math.min(cell.end, column.end) - Math.max(cell.start, column.start)

function nearest(cell: Column, columns: Column[]): number {
  let best = 0
  columns.forEach((column, i) => {
    if (overlap(cell, column) > overlap(cell, columns[best])) best = i
  })
  return best
}

function place(line: Line, columns: Column[]): string[][] {
  const row = columns.map(() => [] as string[])
  const add = (index: number, text: string) => row[index].push(text)
  for (const cell of line.cells) {
    const covered = columns.filter((c) => overlap(cell, c) > 0).length
    if (covered > 1 && NUMBER.test(cell.text)) {
      // Deux nombres séparés d'une seule espace : chaque morceau va dans sa colonne.
      for (const m of cell.text.matchAll(/\S+/g)) add(nearest({ start: cell.start + m.index, end: cell.start + m.index + m[0].length }, columns), m[0])
    } else add(nearest(cell, columns), cell.text)
  }
  return row
}

/** L'en-tête, sur une seule ligne : un intitulé qui chapeaute plusieurs colonnes est répété sur chacune. */
function headerRow(lines: Line[], columns: Column[]): string[][] {
  const header = columns.map(() => [] as string[])
  for (const line of lines) {
    for (const cell of line.cells) {
      const under = columns.map((c, i) => ({ i, share: overlap(cell, c) / (c.end - c.start) })).filter(({ i, share }) => i > 0 && share >= 0.6)
      const targets = under.length > 1 && overlap(cell, columns[0]) <= 0 ? under.map((u) => u.i) : [nearest(cell, columns)]
      // « EXERCICE au EXERCICE au » : le même intitulé au-dessus de chaque colonne, séparé d'une seule espace.
      const text = targets.length > 1 ? cell.text.replace(/^(.+?)(?: \1)+$/, '$1') : cell.text
      for (const i of targets) header[i].push(text)
    }
  }
  return header
}

/**
 * Deux tableaux côte à côte (actif | passif) se touchent parfois : une même
 * colonne contient alors la dernière valeur de gauche puis le libellé de
 * droite. On la coupe en deux quand cela se répète.
 */
function splitGlued(header: string[][], placed: { cells: string[][]; index: number }[]) {
  // « 5621 Provisions réglementées », séparés d'une seule espace.
  const detach = (text: string) => {
    const m = /^(\d[\d\s.,·]*)\s(\p{L}.*)$/u.exec(text)
    return m && isValue(m[1]) ? [m[1], m[2]] : [text]
  }
  const rows = placed.map(({ cells, index }) => ({ index, cells: cells.map((parts, i) => (i > 0 && parts.length > 0 ? [...detach(parts[0]), ...parts.slice(1)] : parts)) }))
  const glued = header.map((_, i) => rows.filter(({ cells }) => cells[i].length > 1 && isValue(cells[i][0]) && !isValue(cells[i][1])).length)
  const cut = (parts: string[], i: number, isLeft: (t: string) => boolean): string[] => {
    if (i === 0 || glued[i] < 2 || glued[i] < rows.length * 0.3) return [parts.join(' ')]
    return [parts.filter(isLeft).join(' '), parts.filter((t) => !isLeft(t)).join(' ')]
  }
  return {
    header: header.flatMap((parts, i) => cut(parts, i, isDate)),
    rows: rows.map(({ cells, index }) => ({ index, cells: cells.flatMap((parts, i) => cut(parts, i, isValue)) })),
  }
}

/** Un signe moins imprimé loin de son nombre forme une colonne de tirets : on le rend au nombre qui suit. */
function joinSigns(header: string[], rows: { cells: string[]; index: number }[]) {
  const signs = header.map((title, i) => {
    if (i === 0 || i === header.length - 1 || title !== '') return false
    const signed = rows.filter(({ cells }) => cells[i] !== '')
    return signed.length > 1 && signed.every(({ cells }) => DASH.test(cells[i]) && NUMBER.test(cells[i + 1]))
  })
  const join = (cells: string[]) => cells.map((c, i) => (signs[i - 1] && cells[i - 1] !== '' ? `${cells[i - 1]} ${c}` : c)).filter((_, i) => !signs[i])
  return { header: join(header), rows: rows.map(({ cells, index }) => ({ index, cells: join(cells) })) }
}

const escape = (text: string) => text.replace(/[\\`*_[\]<>~|]/g, '\\$&')
const tableRow = (cells: string[]) => `| ${cells.map(escape).join(' | ')} |`

/** Libellé sur trois lignes, chiffres au milieu : une seule ligne du tableau. */
function mergeWrapped(rows: { cells: string[]; index: number }[]): string[][] {
  const labelOnly = (r?: { cells: string[] }) => !!r && r.cells[0] !== '' && r.cells.slice(1).every((c) => c === '')
  const result: string[][] = []
  for (let i = 0; i < rows.length; i++) {
    const [a, b, c] = [rows[i], rows[i + 1], rows[i + 2]]
    if (labelOnly(a) && b && b.cells[0] === '' && labelOnly(c) && b.index === a.index + 1 && c.index === b.index + 1) {
      result.push([`${a.cells[0]} ${c.cells[0]}`, ...b.cells.slice(1)])
      i += 2
    } else result.push(a.cells)
  }
  return result
}

function renderTable(lines: Line[], block: Block): string {
  const body = lines.slice(block.firstData, block.to + 1)
  const columns = findColumns(body.filter((l) => l.kind === 'data'))
  if (columns.length < 2) return renderText(lines.slice(block.from, block.to + 1))

  const above = lines.slice(block.from, block.firstData).filter((l) => l.kind !== 'blank')
  // Après la dernière ligne d'en-tête en colonnes, un texte seul (« En millions de FCFA ») est une ligne du tableau.
  let headerEnd = above.length
  while (headerEnd > 0 && above[headerEnd - 1].cells.length === 1 && overlap(above[headerEnd - 1].cells[0], columns[0]) > 0) headerEnd--
  const split = splitGlued(headerRow(above.slice(0, headerEnd), columns), [
    ...above.slice(headerEnd).map((l, i) => ({ cells: place(l, columns), index: -100 + i * 2 })),
    ...body.map((l, index) => ({ cells: place(l, columns), index })).filter(({ index }) => body[index].kind !== 'blank'),
  ])
  const { header, rows } = joinSigns(split.header, split.rows)
  const merged = mergeWrapped(rows)
  const align = header.map((_, i) => {
    const values = merged.map((r) => r[i]).filter((v) => v !== '')
    return i > 0 && values.filter((v) => isValue(v)).length >= values.length / 2 ? '---:' : '---'
  })
  return [tableRow(header), `| ${align.join(' | ')} |`, ...merged.map(tableRow)].join('\n')
}

function isHeading(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length < 4 || text.length > 110 || /[.;,]$/.test(text)) return false
  return letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.8
}

function renderText(lines: Line[]): string {
  const blocks: string[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length === 0) return
    const width = Math.max(...paragraph.map((l) => l.length))
    // Une ligne nettement plus courte que les autres finit une phrase ou un bloc d'adresse : on garde le retour à la ligne.
    blocks.push(paragraph.map((l, i) => escapeStart(escape(l)) + (i === paragraph.length - 1 ? '' : width > 60 && l.length > width * 0.7 ? ' ' : '  \n')).join(''))
    paragraph = []
  }
  for (const line of lines) {
    const text = line.raw.trim().replace(/\s+/g, ' ')
    const bullet = /^[•▪■●➢➤✓\uf0b7\uf0a7\-–]\s+(.+)$/.exec(text)
    if (text === '') flush()
    else if (isHeading(text)) {
      flush()
      blocks.push(`### ${escape(text)}`)
    } else if (bullet) {
      flush()
      blocks.push(`- ${escape(bullet[1])}`)
    } else paragraph.push(text)
  }
  flush()
  return blocks.join('\n\n')
}

/** Un début de ligne que le markdown prendrait pour un titre, une citation ou une liste numérotée. */
const escapeStart = (text: string) => text.replace(/^(#{1,6}\s|[-+]\s|=+$|-{3,}$)/, '\\$1').replace(/^(\d+)([.)])(\s)/, '$1\\$2$3')

export function layoutToMarkdown(text: string): string {
  const pages = text.replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f\u2007]/g, ' ').replace(/\t/g, '    ').split('\f')
  const out: string[] = []
  for (const page of pages) {
    const lines = joinSuperscripts(page.split('\n').map((l) => l.trimEnd())).map(toLine)
    let position = 0
    for (const block of findTables(lines)) {
      out.push(renderText(lines.slice(position, block.from)), renderTable(lines, block))
      position = block.to + 1
    }
    out.push(renderText(lines.slice(position)))
  }
  return out.filter((part) => part !== '').join('\n\n')
}
