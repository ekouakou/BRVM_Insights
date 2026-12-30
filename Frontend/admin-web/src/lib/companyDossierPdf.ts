import type jsPDF from 'jspdf'
import type { CompanyDossier } from './companyDossier'
import type { DossierBlock } from './dossierModel'

const NAVY: [number, number, number] = [15, 35, 75]
const NAVY_LIGHT: [number, number, number] = [235, 240, 249]
const GRAY: [number, number, number] = [107, 114, 128]
const TEXT: [number, number, number] = [31, 41, 55]
const MARGIN = 14
/** Largeur utile et bas de la zone de texte, selon l'orientation de la page A4. */
const PORTRAIT = { page: 210, width: 182, bottom: 280, footer: 290 }
const LANDSCAPE = { page: 297, width: 269, bottom: 194, footer: 203 }

/**
 * Les polices standard de jsPDF (WinAnsi) n'ont ni espaces fines ni flèches :
 * sans remplacement, elles sortent sous forme de caractères parasites.
 */
function safe(value: string): string {
  return value
    .replace(/[\u202F\u00A0\u2009\u2007]/g, ' ')
    .replace(/→/g, '>')
    .replace(/[▲▼●]/g, '')
    .replace(/[≥]/g, '>=')
    .replace(/[≤]/g, '<=')
    .replace(/−/g, '-')
    .replace(/\t/g, '  ')
    // Les textes de rapports contiennent des ligatures et des symboles que la police du PDF ne connaît pas :
    // on les ramène à leur forme simple, et ce qui reste inconnu est retiré plutôt qu'affiché en charabia.
    .normalize('NFKC')
    .replace(/[^\n\r\x20-\x7E\u00A0-\u00FF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, '')
}

function finalY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 20
}

/** Courbe des clôtures, tracée directement dans le PDF : pas de capture d'écran, donc nette à l'impression. */
function drawPriceChart(doc: jsPDF, closes: CompanyDossier['closes'], y: number, pageWidth: number, title: string): number {
  if (closes.length < 2) return y
  const height = 50
  const left = MARGIN + 16
  const width = pageWidth - 16
  const values = closes.map((p) => p.close)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...NAVY)
  doc.text(safe(title), MARGIN, y)
  y += 4

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(...GRAY)
  doc.setDrawColor(220, 224, 230)
  doc.setLineWidth(0.1)
  for (let i = 0; i <= 4; i++) {
    const lineY = y + (height * i) / 4
    doc.line(left, lineY, left + width, lineY)
    doc.text(safe(Math.round(max - (range * i) / 4).toLocaleString('fr-FR')), left - 2, lineY + 1, { align: 'right' })
  }
  doc.text(closes[0].date, left, y + height + 4)
  doc.text(closes[closes.length - 1].date, left + width, y + height + 4, { align: 'right' })

  doc.setDrawColor(...NAVY)
  doc.setLineWidth(0.4)
  const x = (i: number) => left + (width * i) / (closes.length - 1)
  const py = (value: number) => y + height - ((value - min) / range) * height
  for (let i = 1; i < closes.length; i++) doc.line(x(i - 1), py(values[i - 1]), x(i), py(values[i]))
  return y + height + 10
}

const BARS_HEIGHT = 62

/** Barres empilées : la première série en bas, nom écrit dans le morceau quand il y tient. */
function drawBars(doc: jsPDF, block: Extract<DossierBlock, { type: 'bars' }>, y: number, width: number): number {
  const height = 40
  const left = MARGIN + 8
  const plot = width - 8
  const max = Math.max(1, ...block.bars.map((bar) => bar.values.reduce((a, b) => a + b, 0)))
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...TEXT)
  doc.text(safe(block.title), MARGIN, y)
  y += 4

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  let x = MARGIN
  for (const { name, fill } of block.series) {
    doc.setFillColor(...fill)
    doc.rect(x, y - 2, 2.4, 2.4, 'F')
    doc.setTextColor(...TEXT)
    doc.text(safe(name), x + 3.4, y)
    x += doc.getTextWidth(safe(name)) + 8
  }
  y += 4

  doc.setDrawColor(220, 224, 230)
  doc.setLineWidth(0.1)
  const step = Math.max(1, Math.ceil(max / 4))
  for (let tick = 0; tick <= max; tick += step) {
    const lineY = y + height - (tick / max) * height
    doc.line(left, lineY, left + plot, lineY)
    doc.setTextColor(...GRAY)
    doc.text(String(tick), left - 1.5, lineY + 0.9, { align: 'right' })
  }

  const slot = plot / block.bars.length
  const barWidth = Math.min(22, slot * 0.8)
  // Trop de barres pour écrire toutes les dates : une sur deux, sur trois…
  const labelEvery = Math.ceil(13 / slot)
  block.bars.forEach((bar, index) => {
    const barX = left + slot * index + (slot - barWidth) / 2
    let top = y + height
    bar.values.forEach((value, i) => {
      if (value <= 0) return
      const { name, fill, ink } = block.series[i]
      const size = (value / max) * height
      top -= size
      doc.setFillColor(...fill)
      doc.setDrawColor(255, 255, 255)
      doc.setLineWidth(0.4)
      doc.rect(barX, top, barWidth, size, 'FD')
      if (size >= 3.4 && doc.getTextWidth(safe(name)) + 1.5 <= barWidth) {
        doc.setTextColor(...ink)
        doc.text(safe(name), barX + barWidth / 2, top + size / 2 + 0.9, { align: 'center' })
      }
    })
    if (index % labelEvery === 0) {
      doc.setTextColor(...GRAY)
      doc.text(safe(bar.label), barX + barWidth / 2, y + height + 4, { align: 'center' })
    }
  })
  return y + height + 9
}

/** Rend le dossier en PDF A4. Les bibliothèques sont chargées ici, au clic, pour ne pas alourdir le tableau de bord. */
/** Rend la main au navigateur : sans cela, un dossier de 2 000 pages fige l'onglet (« la page ne répond pas »). */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
/** Blocs mis en page entre deux pauses. */
const BLOCKS_PER_SLICE = 40

/** @param onProgress appelé avec l'avancement de la mise en page, de 0 à 1 */
export async function companyDossierToPdf(dossier: CompanyDossier, onProgress?: (ratio: number) => void): Promise<Blob> {
  const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const { page: PAGE, width: WIDTH, bottom: BOTTOM, footer: FOOTER } = dossier.landscape ? LANDSCAPE : PORTRAIT
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: dossier.landscape ? 'landscape' : 'portrait', compress: true })
  doc.setProperties({ title: dossier.label ? `${dossier.symbol} — ${dossier.label}` : `Dossier ${dossier.symbol} du ${dossier.startDate} au ${dossier.endDate}`, author: 'BRVM Insights' })
  let y = 0

  const ensureSpace = (needed: number) => {
    if (y + needed > BOTTOM) {
      doc.addPage()
      y = 18
    }
  }
  const writeText = (value: string, size: number, style: 'normal' | 'bold' | 'italic', color: [number, number, number], indent = 0) => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
    const lineHeight = size * 0.45
    for (const line of doc.splitTextToSize(safe(value), WIDTH - indent) as string[]) {
      ensureSpace(lineHeight)
      doc.text(line, MARGIN + indent, y)
      y += lineHeight
    }
  }

  // Bandeau de titre.
  doc.setFillColor(...NAVY)
  doc.rect(0, 0, PAGE, 30, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.setTextColor(255, 255, 255)
  doc.text(safe(dossier.symbol), MARGIN, 14)
  doc.setFontSize(11)
  doc.setFont('helvetica', 'normal')
  doc.text(doc.splitTextToSize(safe(dossier.name), WIDTH)[0] as string, MARGIN, 22)
  y = 38
  for (const line of dossier.meta) writeText(line, 9, 'normal', GRAY)
  y += 4

  y = drawPriceChart(doc, dossier.closes, y, WIDTH, dossier.closesTitle ?? 'Cours de clôture sur la période (FCFA)')

  writeText('Sommaire', 12, 'bold', NAVY)
  y += 1
  dossier.sections.forEach((section, index) => writeText(`${index + 1}. ${section.title}`, 9, 'normal', TEXT, 2))

  const totalBlocks = dossier.sections.reduce((sum, section) => sum + section.blocks.length, 0) || 1
  let doneBlocks = 0
  for (const [index, section] of dossier.sections.entries()) {
    y += 6
    ensureSpace(38)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.setTextColor(...NAVY)
    doc.text(doc.splitTextToSize(safe(`${index + 1}. ${section.title}`), WIDTH) as string[], MARGIN, y)
    y += 1.8
    doc.setDrawColor(...NAVY)
    doc.setLineWidth(0.4)
    doc.line(MARGIN, y, MARGIN + WIDTH, y)
    y += 6

    for (const block of section.blocks) {
      if (++doneBlocks % BLOCKS_PER_SLICE === 0) {
        onProgress?.(doneBlocks / totalBlocks)
        await breathe()
      }
      if ((block.type === 'paragraph' || block.type === 'subtitle') && block.markdownOnly) continue
      if (block.type === 'paragraph') {
        writeText(block.text, 9, 'normal', TEXT)
        y += 2.5
      } else if (block.type === 'subtitle') {
        y += 1.5
        // Haut de page demandé, sauf si l'on y est déjà.
        if (block.newPage && y > 20) ensureSpace(BOTTOM)
        ensureSpace(26)
        writeText(block.text, 10.5, 'bold', NAVY)
        y += 1.5
      } else if (block.type === 'list') {
        for (const item of block.items) writeText(`-  ${item}`, 9, 'normal', TEXT, 2)
        y += 2.5
      } else if (block.type === 'bars') {
        if (block.bars.length === 0) continue
        ensureSpace(BARS_HEIGHT)
        y = drawBars(doc, block, y, WIDTH)
      } else if (block.rows.length > 0) {
        ensureSpace(18)
        // Tableaux larges : police réduite.
        const wide = block.headers.length > 5
        // Une adresse web ne se coupe pas : affichée en entier, elle écrase les autres colonnes.
        // Elle devient un mot cliquable ; l'adresse complète reste dans la version Markdown.
        const isLink = (value: string) => /^https?:\/\//.test(value)
        // Tableaux de détail très longs : le PDF en montre le début, le Markdown garde tout.
        const rows = block.pdfMaxRows && block.rows.length > block.pdfMaxRows ? block.rows.slice(0, block.pdfMaxRows) : block.rows
        // Colonnes courtes (dates, nombres) : jamais coupées en deux lignes.
        const columnStyles: Record<number, { cellWidth: 'wrap' }> = {}
        block.headers.forEach((header, column) => {
          const longest = Math.max(header.length, ...rows.map((row) => (isLink(row[column] ?? '') ? 6 : (row[column] ?? '').length)))
          if (longest <= 14) columnStyles[column] = { cellWidth: 'wrap' }
        })
        autoTable(doc, {
          startY: y,
          margin: { left: MARGIN, right: MARGIN, top: 18, bottom: 16 },
          head: [block.headers.map(safe)],
          body: rows.map((row) => row.map((cell) => (isLink(cell) ? 'Ouvrir' : safe(cell)))),
          theme: 'striped',
          styles: { fontSize: block.dense ? 6.5 : wide ? 7 : 8.5, cellPadding: block.dense ? { vertical: 0.33, horizontal: 0.9 } : wide ? 1.4 : 2, textColor: TEXT, overflow: 'linebreak' },
          headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: NAVY_LIGHT },
          columnStyles,
          didParseCell: (data) => {
            if (data.section === 'body' && isLink(rows[data.row.index]?.[data.column.index] ?? '')) data.cell.styles.textColor = [37, 99, 235]
          },
          didDrawCell: (data) => {
            const url = data.section === 'body' ? rows[data.row.index]?.[data.column.index] : undefined
            if (url && isLink(url)) doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url })
          },
        })
        y = finalY(doc) + 5
        if (rows.length < block.rows.length) {
          writeText(`Les ${rows.length} premières lignes sur ${block.rows.length}. Le tableau complet est dans la version Markdown du dossier.`, 8, 'italic', GRAY)
          y += 2.5
        }
      }
    }
  }

  // Pied de page : après coup, une fois le nombre de pages connu.
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...GRAY)
    doc.text(safe(`${dossier.symbol} — ${dossier.label ?? `dossier du ${dossier.startDate} au ${dossier.endDate}`} — BRVM Insights, ${dossier.generatedOn}`), MARGIN, FOOTER)
    doc.text(`${page} / ${pages}`, MARGIN + WIDTH, FOOTER, { align: 'right' })
  }
  return doc.output('blob')
}
