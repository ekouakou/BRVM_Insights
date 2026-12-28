import { useMemo, useRef, useState } from 'react'
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
// jsPDF/jspdf-autotable/html2canvas-pro ne sont utilisés que par exportPdf()
// — importés dynamiquement à l'intérieur de cette fonction pour rester dans
// un chunk séparé, chargé seulement au clic sur le bouton d'export plutôt
// qu'alourdissant le chargement initial du Tableau de bord. Le fork -pro
// (pas le html2canvas original) est nécessaire : Tailwind v4 génère ses
// couleurs en oklch()/color-mix(), que html2canvas d'origine ne sait pas
// parser (il lève une erreur silencieuse côté console, le bouton semble
// alors ne « rien faire »).
import type jsPDF from 'jspdf'
import type { CellHookData } from 'jspdf-autotable'
import { fmt, fmtCompact, todayIso } from '../../../lib/format'
import { triggerDownload } from '../../../lib/download'
import { useCompanyKeyFigures } from '../../../lib/useCompanyKeyFigures'
import { Button, Card, ErrorState, HelpTooltip, InfoPanel, LoadingState, Select, StatTile } from '../../ui'
import { ACTION_TYPE_LABELS } from '../dashboardFormat'
import { useProgressiveRows } from '../../useProgressive'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

// Palette du rapport PDF — navy proche du bandeau du Bulletin Officiel de
// la Cote (cohérence visuelle avec le document que ce rapport imite),
// vert/rouge pour les variations, ambre pour signaler une valeur estimée.
const PDF_NAVY: [number, number, number] = [15, 35, 75]
const PDF_NAVY_LIGHT: [number, number, number] = [235, 240, 249]
const PDF_GREEN: [number, number, number] = [5, 122, 85]
const PDF_RED: [number, number, number] = [185, 28, 28]
const PDF_GRAY: [number, number, number] = [107, 114, 128]

/**
 * `toLocaleString('fr-FR')` sépare les milliers par une espace fine
 * insécable (U+202F) — absente de l'encodage WinAnsi des polices standard
 * de jsPDF, ce qui faisait apparaître un « / » à la place (glyphe de
 * repli erroné). On la remplace par une espace classique, toujours lisible.
 */
function pdfSafe(s: string): string {
  return s.replace(/[\u202F\u00A0\u2009\u2007]/g, ' ')
}

function pdfRow(cells: (string | number)[]): string[] {
  return cells.map((c) => pdfSafe(String(c)))
}

/** Place un titre de section dans le PDF, en sautant de page avant s'il ne reste plus assez de place. */
function pdfSectionTitle(doc: jsPDF, y: number, marginX: number, text: string): number {
  if (y > 268) {
    doc.addPage()
    y = 20
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...PDF_NAVY)
  doc.text(pdfSafe(text), marginX, y)
  doc.setDrawColor(...PDF_NAVY)
  doc.setLineWidth(0.4)
  doc.line(marginX, y + 1.5, marginX + 182, y + 1.5)
  doc.setFont('helvetica', 'normal')
  return y + 8
}

/** Position Y juste sous le dernier tableau dessiné par jspdf-autotable (non typée par le plugin, d'où le cast). */
function pdfFinalY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 20
}

/** Styles communs des tableaux du rapport — bandeau navy, lignes alternées, cellule colorée si la valeur commence par +/-. */
const pdfTableTheme = {
  theme: 'striped' as const,
  styles: { fontSize: 9, cellPadding: 2.5, textColor: [31, 41, 55] as [number, number, number] },
  headStyles: { fillColor: PDF_NAVY, textColor: 255, fontStyle: 'bold' as const },
  alternateRowStyles: { fillColor: PDF_NAVY_LIGHT },
  didParseCell: (data: CellHookData) => {
    if (data.section !== 'body') return
    const text = data.cell.text.join(' ').trim()
    if (/^\+/.test(text)) data.cell.styles.textColor = PDF_GREEN
    else if (/^-\d/.test(text)) data.cell.styles.textColor = PDF_RED
  },
}

/** Variation en % entre le premier et le dernier point d'une série de clôtures — même méthode que performance_ranking (api_quotes.php), pour que secteur/indice/entreprise soient comparables sur une base identique. */
function periodVariation(points: { date: string; close: number | null }[]): number | null {
  const sorted = [...points].filter((p) => p.close !== null).sort((a, b) => a.date.localeCompare(b.date))
  if (sorted.length < 2) return null
  const first = sorted[0].close!
  const last = sorted[sorted.length - 1].close!
  if (first === 0) return null
  return ((last - first) / first) * 100
}

function VariationText({ value, digits = 2 }: { value: number | null; digits?: number }) {
  if (value === null) return <span className="text-gray-400 dark:text-gray-500">—</span>
  return (
    <span className={value > 0 ? 'text-emerald-600 dark:text-emerald-400' : value < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'}>
      {value > 0 ? '+' : ''}{value.toFixed(digits)}%
    </span>
  )
}

type Ratio = { value: number; estimated: boolean } | null

/** Rend un Ratio en texte brut (export Markdown/PDF) — « (estimé) » quand il ne vient pas directement du rapport financier. */
function ratioText(ratio: Ratio, digits = 2, suffix = ''): string {
  if (!ratio) return '—'
  return `${ratio.value.toFixed(digits)}${suffix}${ratio.estimated ? ' (estimé)' : ''}`
}

/** Tuile d'un ratio fondamental — badge 🟧 quand la valeur est estimée par BRVM Insights plutôt qu'extraite telle quelle du rapport financier (voir `definition` pour le calcul exact). */
function RatioStat({ label, ratio, digits = 2, suffix = '', definition }: { label: string; ratio: Ratio; digits?: number; suffix?: string; definition: string }) {
  return (
    <StatTile
      label={label}
      tooltip={definition}
      value={
        ratio ? (
          <span className="inline-flex items-center gap-1">
            {ratio.value.toFixed(digits)}{suffix}
            {ratio.estimated && (
              <span
                className="cursor-help text-sm"
                title="Estimé par BRVM Insights à partir du cours actuel de la période (le rapport financier analysé ne fournissait pas directement cette donnée)."
              >
                🟧
              </span>
            )}
          </span>
        ) : (
          '—'
        )
      }
    />
  )
}

/**
 * Onglet « Bulletin & export » : condense tout ce que les autres onglets
 * ont déjà chargé pour cette entreprise (cours, signal, performance/rang,
 * fondamentaux, opérations sur titres, secteur — voir banner/quotes/global/
 * market ci-dessous) en un bulletin exportable, dans l'esprit du Bulletin
 * Officiel de la Cote de la BRVM mais centré sur CE titre. Ne refait AUCUN
 * appel réseau déjà couvert par un autre onglet — seuls l'indice de
 * référence et les volumes/capitalisation de la période sont propres à cet
 * onglet (voir useBulletinData).
 */
export function BulletinTab({
  companyId,
  selectedCompany,
  startDate,
  endDate,
  banner,
  quotes,
  global,
  market,
  bulletin,
}: TabProps & Pick<CompanyDashboardData, 'banner' | 'quotes' | 'global' | 'market' | 'bulletin'>) {
  // PER et rendement net officiels du dernier bulletin BRVM : la même source que le carrousel et le bandeau.
  const official = useCompanyKeyFigures().get(companyId)
  const priceChartRef = useRef<HTMLDivElement>(null)
  const volumeChartRef = useRef<HTMLDivElement>(null)
  const netIncomeChartRef = useRef<HTMLDivElement>(null)
  const [pdfExporting, setPdfExporting] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)

  const { benchmarkCode, setBenchmarkCode, indicesListQuery, benchmarkHistoryQuery, volumeRankingQuery } = bulletin
  const { signalQuery, marketPerfQuery } = banner
  const { ohlcQuery } = quotes
  const { fundamentals, fundamentalsQuery, corporateActionsQuery, corporateActions } = global
  const { screenerRow, companySectorSeries } = market

  const ohlcRows = useMemo(() => ohlcQuery.data ?? [], [ohlcQuery.data])
  const priceChartData = ohlcRows.map((p) => ({ date: p.date, close: Number(p.close) }))
  const volumeChartData = ohlcRows.map((p) => ({ date: p.date, volume: Number(p.volume), turnover: p.turnover !== null && p.turnover !== undefined ? Number(p.turnover) : null }))

  const perfRow = useMemo(
    () => marketPerfQuery.data?.find((r) => r.company_id === companyId) ?? null,
    [marketPerfQuery.data, companyId],
  )
  const volumeRow = useMemo(
    () => volumeRankingQuery.data?.find((r) => r.company_id === companyId) ?? null,
    [volumeRankingQuery.data, companyId],
  )

  const sectorRank = screenerRow?.sector_rank !== null && screenerRow?.sector_rank !== undefined
    ? { rank: screenerRow.sector_rank, total: screenerRow.sector_size ?? 0 }
    : null

  const sectorVariation = companySectorSeries ? periodVariation(companySectorSeries.data.map((d) => ({ date: d.date, close: d.index_value }))) : null
  const benchmarkVariation = benchmarkHistoryQuery.data
    ? periodVariation(benchmarkHistoryQuery.data.map((d) => ({ date: d.date, close: d.close !== null ? Number(d.close) : null })))
    : null

  const bestWorstSession = useMemo(() => {
    const withVariation = (ohlcQuery.data ?? []).filter((p) => p.variation_percent !== null && p.variation_percent !== undefined)
    if (withVariation.length === 0) return null
    const best = withVariation.reduce((a, b) => (Number(b.variation_percent) > Number(a.variation_percent) ? b : a))
    const worst = withVariation.reduce((a, b) => (Number(b.variation_percent) < Number(a.variation_percent) ? b : a))
    return { best, worst }
  }, [ohlcQuery.data])

  // Tableau des séances, du plus récent au plus ancien, par tranches (l'export PDF et Markdown garde tout).
  const recentQuotes = useMemo(() => [...ohlcRows].reverse(), [ohlcRows])
  const quoteRows = useProgressiveRows(recentQuotes, 100)

  const marketCap = volumeRow?.shares_outstanding && ohlcRows.length > 0 ? volumeRow.shares_outstanding * Number(ohlcRows[ohlcRows.length - 1].close) : null
  const currentPrice = ohlcRows.length > 0 ? Number(ohlcRows[ohlcRows.length - 1].close) : null

  // Ratios fondamentaux : priorité à la valeur déjà calculée par le rapport
  // financier analysé (cohérente avec market_price à sa propre date, voir
  // FundamentalsRow côté types) ; à défaut, estimation ici à partir du cours
  // ACTUEL de la période choisie (badge 🟧) plutôt que d'afficher un simple
  // « — » quand le rapport ne fournissait pas la donnée. `estimated` indique
  // laquelle des deux sources est utilisée.
  const perRatio = useMemo(() => {
    // Le PER officiel du bulletin BRVM d'abord : c'est celui du carrousel et du bandeau.
    if (official?.per != null) return { value: official.per, estimated: false }
    if (!fundamentals) return null
    if (fundamentals.pe_ratio !== null) return { value: fundamentals.pe_ratio, estimated: false }
    if (currentPrice !== null && fundamentals.net_income !== null && volumeRow?.shares_outstanding) {
      const eps = fundamentals.net_income / volumeRow.shares_outstanding
      if (eps > 0) return { value: currentPrice / eps, estimated: true }
    }
    return null
  }, [official, fundamentals, currentPrice, volumeRow])

  const pbRatio = useMemo(() => {
    if (!fundamentals) return null
    if (fundamentals.price_to_book !== null) return { value: fundamentals.price_to_book, estimated: false }
    const bvps = fundamentals.book_value_per_share ?? (fundamentals.total_equity && volumeRow?.shares_outstanding ? fundamentals.total_equity / volumeRow.shares_outstanding : null)
    if (currentPrice !== null && bvps !== null && bvps > 0) return { value: currentPrice / bvps, estimated: true }
    return null
  }, [fundamentals, currentPrice, volumeRow])

  const dividendPerShare = useMemo(() => {
    if (!fundamentals) return null
    if (fundamentals.dividend_per_share !== null) return { value: fundamentals.dividend_per_share, estimated: false }
    const history = [...(fundamentals.combined_dividend_history ?? [])].sort((a, b) => b.date.localeCompare(a.date))
    return history.length > 0 ? { value: history[0].value, estimated: true } : null
  }, [fundamentals])

  const dividendYield = useMemo(() => {
    if (official?.yield_percent != null) return { value: official.yield_percent, estimated: false }
    if (!fundamentals) return null
    if (fundamentals.dividend_yield_percent !== null) return { value: fundamentals.dividend_yield_percent, estimated: false }
    if (currentPrice !== null && currentPrice > 0 && dividendPerShare) {
      return { value: (dividendPerShare.value / currentPrice) * 100, estimated: true }
    }
    return null
  }, [official, fundamentals, currentPrice, dividendPerShare])

  const roe = useMemo(() => {
    if (!fundamentals) return null
    if (fundamentals.roe_percent !== null) return { value: fundamentals.roe_percent, estimated: false }
    if (fundamentals.net_income !== null && fundamentals.total_equity) {
      return { value: (fundamentals.net_income / fundamentals.total_equity) * 100, estimated: true }
    }
    return null
  }, [fundamentals])

  // Bénéfice net par année (un point = un rapport analysé, pas forcément
  // annuel) : regroupé par année civile de clôture, le rapport le plus
  // RÉCENT de chaque année l'emporte (évite de sommer un rapport annuel
  // avec une donnée intermédiaire qui couvrirait une partie du même
  // exercice). Croissance = variation par rapport à l'année précédente.
  const netIncomeByYear = useMemo(() => {
    if (!fundamentals || fundamentals.net_income_history.length === 0) return []
    const byYear = new Map<string, { value: number; date: string; report_title: string }>()
    for (const p of [...fundamentals.net_income_history].sort((a, b) => a.date.localeCompare(b.date))) {
      byYear.set(p.date.slice(0, 4), { value: p.value, date: p.date, report_title: p.report_title })
    }
    const years = [...byYear.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    return years.map(([year, point], i) => {
      const prevValue = i > 0 ? years[i - 1][1].value : null
      const growthPercent = prevValue !== null && prevValue !== 0 ? ((point.value - prevValue) / Math.abs(prevValue)) * 100 : null
      return { year, net_income: point.value, growthPercent, date: point.date, report_title: point.report_title }
    })
  }, [fundamentals])

  const recentActions = corporateActions
    .filter((a) => !a.event_date || (a.event_date >= startDate && a.event_date <= endDate))
    .sort((a, b) => (b.event_date ?? '').localeCompare(a.event_date ?? ''))
    .slice(0, 10)

  function exportMarkdown() {
    const lines: string[] = []
    lines.push(`# Bulletin & analyse — ${selectedCompany.symbol} (${selectedCompany.name})`)
    lines.push('')
    lines.push(`Période : ${startDate} → ${endDate} — généré le ${todayIso()}`)
    if (selectedCompany.sector_name) lines.push(`Secteur : ${selectedCompany.sector_name}`)
    lines.push('')
    lines.push('## Résumé')
    lines.push('')
    lines.push(`- Dernière clôture de la période : ${fmt(ohlcRows[ohlcRows.length - 1]?.close ?? null, 2)} FCFA`)
    lines.push(`- Variation sur la période : ${perfRow?.net_return_percent !== null && perfRow?.net_return_percent !== undefined ? `${perfRow.net_return_percent > 0 ? '+' : ''}${perfRow.net_return_percent.toFixed(2)}%` : '—'}`)
    lines.push(`- Signal technique actuel : ${signalQuery.data?.label ?? '—'} (score ${signalQuery.data?.score ?? '—'})`)
    if (sectorRank) lines.push(`- Rang secteur sur la période : ${sectorRank.rank}/${sectorRank.total}`)
    if (marketCap !== null) lines.push(`- Capitalisation boursière estimée : ${fmt(marketCap, 0)} FCFA`)
    lines.push('')
    lines.push('## Comparaison sur la période')
    lines.push('')
    lines.push('| | Variation |')
    lines.push('|---|---|')
    lines.push(`| ${selectedCompany.symbol} | ${perfRow?.net_return_percent !== null && perfRow?.net_return_percent !== undefined ? `${perfRow.net_return_percent.toFixed(2)}%` : '—'} |`)
    lines.push(`| Secteur (${selectedCompany.sector_name ?? '—'}) | ${sectorVariation !== null ? `${sectorVariation.toFixed(2)}%` : '—'} |`)
    lines.push(`| ${benchmarkCode} | ${benchmarkVariation !== null ? `${benchmarkVariation.toFixed(2)}%` : '—'} |`)
    lines.push('')
    lines.push('## Statistiques de la période')
    lines.push('')
    lines.push('| Indicateur | Valeur |')
    lines.push('|---|---|')
    lines.push(`| Volume total échangé | ${fmt(volumeRow?.total_volume ?? null)} |`)
    lines.push(`| Valeur transigée totale (FCFA) | ${fmt(volumeRow?.total_turnover ?? null)} |`)
    lines.push(`| Jours cotés | ${volumeRow?.trading_days ?? '—'} |`)
    if (bestWorstSession) {
      lines.push(`| Meilleure séance | ${bestWorstSession.best.date} (${Number(bestWorstSession.best.variation_percent).toFixed(2)}%) |`)
      lines.push(`| Pire séance | ${bestWorstSession.worst.date} (${Number(bestWorstSession.worst.variation_percent).toFixed(2)}%) |`)
    }
    lines.push('')
    if (fundamentals) {
      lines.push('## Indicateurs fondamentaux')
      lines.push('')
      lines.push('| Indicateur | Valeur |')
      lines.push('|---|---|')
      lines.push(`| PER | ${ratioText(perRatio)} |`)
      lines.push(`| Price-to-book | ${ratioText(pbRatio)} |`)
      lines.push(`| Dividende par action | ${ratioText(dividendPerShare, 2, ' FCFA')} |`)
      lines.push(`| Rendement du dividende | ${ratioText(dividendYield, 2, '%')} |`)
      lines.push(`| ROE | ${ratioText(roe, 2, '%')} |`)
      lines.push(`| Marge nette | ${fundamentals.net_margin_percent !== null ? `${fmt(fundamentals.net_margin_percent, 2)}%` : '—'} |`)
      lines.push('')
      lines.push('_(estimé) = calculé par BRVM Insights à partir du cours actuel de la période, le rapport financier ne fournissait pas directement cette donnée._')
      lines.push('')
    }
    if (netIncomeByYear.length > 0) {
      lines.push('## Bénéfices et croissance par année')
      lines.push('')
      lines.push('| Année | Bénéfice net (FCFA) | Croissance |')
      lines.push('|---|---|---|')
      for (const p of netIncomeByYear) {
        lines.push(`| ${p.year} | ${fmt(p.net_income, 0)} | ${p.growthPercent !== null ? `${p.growthPercent > 0 ? '+' : ''}${p.growthPercent.toFixed(1)}%` : '—'} |`)
      }
      lines.push('')
    }
    if (recentActions.length > 0) {
      lines.push('## Opérations sur titres (période)')
      lines.push('')
      lines.push('| Date | Type | Montant | Description |')
      lines.push('|---|---|---|---|')
      for (const a of recentActions) {
        lines.push(`| ${a.event_date ?? '—'} | ${ACTION_TYPE_LABELS[a.action_type] ?? a.action_type} | ${a.amount !== null ? `${fmt(a.amount)} ${a.currency}` : '—'} | ${(a.description ?? '—').replace(/\|/g, '/')} |`)
      }
      lines.push('')
    }
    lines.push('## Historique des cotations de la période')
    lines.push('')
    lines.push('| Date | Clôture | Variation | Volume | Valeur transigée |')
    lines.push('|---|---|---|---|---|')
    for (const p of ohlcRows) {
      const v = p.variation_percent !== null && p.variation_percent !== undefined ? Number(p.variation_percent) : null
      lines.push(`| ${p.date} | ${fmt(p.close, 2)} | ${v !== null ? `${v > 0 ? '+' : ''}${v.toFixed(2)}%` : '—'} | ${fmt(p.volume)} | ${p.turnover !== null && p.turnover !== undefined ? fmt(p.turnover) : '—'} |`)
    }
    lines.push('')
    lines.push('---')
    lines.push('_Rapport généré automatiquement depuis BRVM Insights — ne constitue pas un conseil d\'investissement._')

    triggerDownload(`bulletin_${selectedCompany.symbol}_${startDate}_${endDate}.md`, lines.join('\n'), 'text/markdown;charset=utf-8;')
  }

  async function exportPdf() {
    setPdfError(null)
    setPdfExporting(true)
    try {
      const [{ default: jsPDFCtor }, { default: autoTable }, { default: html2canvas }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
        import('html2canvas-pro'),
      ])
      const doc = new jsPDFCtor()
      doc.setProperties({ title: `Bulletin ${selectedCompany.symbol} ${startDate} au ${endDate}`, author: 'BRVM Insights' })
      const marginX = 14
      const contentWidth = 182
      let y = 18

      // Bandeau d'en-tête coloré — même esprit que les encarts du Bulletin
      // Officiel de la Cote, avec symbole/nom/période en évidence.
      doc.setFillColor(...PDF_NAVY)
      doc.rect(0, 0, 210, 32, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(18)
      doc.text(pdfSafe(`${selectedCompany.symbol}`), marginX, 14)
      doc.setFontSize(10)
      doc.setFont('helvetica', 'normal')
      doc.text(pdfSafe(selectedCompany.name), marginX, 20)
      doc.text(pdfSafe(`Période : ${startDate} au ${endDate}${selectedCompany.sector_name ? `  •  Secteur : ${selectedCompany.sector_name}` : ''}`), marginX, 26)
      doc.setFontSize(8)
      doc.setTextColor(210, 218, 235)
      doc.text(pdfSafe(`Bulletin & analyse entreprise — généré le ${todayIso()}`), 210 - marginX, 26, { align: 'right' })
      doc.setTextColor(0, 0, 0)
      doc.setFont('helvetica', 'normal')
      y = 40

      y = pdfSectionTitle(doc, y, marginX, 'Résumé de la période')
      autoTable(doc, {
        startY: y,
        head: [['Indicateur', 'Valeur']],
        body: [
          pdfRow(['Dernière clôture de la période', `${fmt(ohlcRows[ohlcRows.length - 1]?.close ?? null, 2)} FCFA`]),
          pdfRow([
            'Variation sur la période',
            perfRow?.net_return_percent !== null && perfRow?.net_return_percent !== undefined
              ? `${perfRow.net_return_percent > 0 ? '+' : ''}${perfRow.net_return_percent.toFixed(2)}%`
              : '—',
          ]),
          pdfRow(['Signal technique actuel', `${signalQuery.data?.label ?? '—'} (score ${signalQuery.data?.score ?? '—'})`]),
          ...(sectorRank ? [pdfRow(['Rang secteur sur la période', `${sectorRank.rank}/${sectorRank.total}`])] : []),
          ...(marketCap !== null ? [pdfRow(['Capitalisation boursière estimée', `${fmt(marketCap, 0)} FCFA`])] : []),
          pdfRow(['Volume total échangé', fmt(volumeRow?.total_volume ?? null)]),
          pdfRow(['Valeur transigée totale', `${fmt(volumeRow?.total_turnover ?? null)} FCFA`]),
          pdfRow(['Jours cotés', String(volumeRow?.trading_days ?? '—')]),
        ],
        ...pdfTableTheme,
        margin: { left: marginX, right: marginX },
      })
      y = pdfFinalY(doc) + 10

      // Graphiques — capturés depuis l'écran (html2canvas) puis insérés comme
      // image : jsPDF ne sait pas dessiner un SVG recharts directement.
      for (const [ref, title] of [
        [priceChartRef, 'Évolution du cours'],
        [volumeChartRef, 'Volumes et valeurs transigées'],
      ] as const) {
        if (!ref.current) continue
        y = pdfSectionTitle(doc, y, marginX, title)
        const canvas = await html2canvas(ref.current, { backgroundColor: '#ffffff', scale: 2, logging: false })
        const imgData = canvas.toDataURL('image/png')
        const imgHeight = (canvas.height / canvas.width) * contentWidth
        if (y + imgHeight > 282) {
          doc.addPage()
          y = 20
        }
        doc.addImage(imgData, 'PNG', marginX, y, contentWidth, imgHeight)
        y += imgHeight + 10
      }

      y = pdfSectionTitle(doc, y, marginX, 'Comparaison sur la période')
      autoTable(doc, {
        startY: y,
        head: [['', 'Variation']],
        body: [
          pdfRow([selectedCompany.symbol, perfRow?.net_return_percent !== null && perfRow?.net_return_percent !== undefined ? `${perfRow.net_return_percent.toFixed(2)}%` : '—']),
          pdfRow([`Secteur (${selectedCompany.sector_name ?? '—'})`, sectorVariation !== null ? `${sectorVariation.toFixed(2)}%` : '—']),
          pdfRow([benchmarkCode, benchmarkVariation !== null ? `${benchmarkVariation.toFixed(2)}%` : '—']),
        ],
        ...pdfTableTheme,
        margin: { left: marginX, right: marginX },
      })
      y = pdfFinalY(doc) + 10

      if (fundamentals) {
        y = pdfSectionTitle(doc, y, marginX, 'Indicateurs fondamentaux')
        autoTable(doc, {
          startY: y,
          head: [['Indicateur', 'Valeur']],
          body: [
            pdfRow(['PER (Price Earnings Ratio)', ratioText(perRatio)]),
            pdfRow(['Price-to-book', ratioText(pbRatio)]),
            pdfRow(['Dividende par action', ratioText(dividendPerShare, 2, ' FCFA')]),
            pdfRow(['Rendement du dividende', ratioText(dividendYield, 2, '%')]),
            pdfRow(['ROE (Return on Equity)', ratioText(roe, 2, '%')]),
            pdfRow(['Marge nette', fundamentals.net_margin_percent !== null ? `${fmt(fundamentals.net_margin_percent, 2)}%` : '—']),
          ],
          ...pdfTableTheme,
          margin: { left: marginX, right: marginX },
        })
        y = pdfFinalY(doc) + 6
        doc.setFontSize(7.5)
        doc.setTextColor(...PDF_GRAY)
        doc.text(
          pdfSafe('PER = cours ÷ bénéfice par action. Price-to-book = cours ÷ valeur comptable par action. « (estimé) » = calculé par BRVM Insights à partir du cours actuel, le rapport financier ne le fournissait pas directement.'),
          marginX,
          y,
          { maxWidth: contentWidth },
        )
        doc.setTextColor(0, 0, 0)
        y += 10

        if (netIncomeByYear.length >= 2 && netIncomeChartRef.current) {
          y = pdfSectionTitle(doc, y, marginX, 'Bénéfices et croissance par année')
          const canvas = await html2canvas(netIncomeChartRef.current, { backgroundColor: '#ffffff', scale: 2, logging: false })
          const imgData = canvas.toDataURL('image/png')
          const imgHeight = (canvas.height / canvas.width) * contentWidth
          if (y + imgHeight > 282) {
            doc.addPage()
            y = 20
          }
          doc.addImage(imgData, 'PNG', marginX, y, contentWidth, imgHeight)
          y += imgHeight + 10
        }
      }

      if (recentActions.length > 0) {
        y = pdfSectionTitle(doc, y, marginX, 'Opérations sur titres (période)')
        autoTable(doc, {
          startY: y,
          head: [['Date', 'Type', 'Montant', 'Description']],
          body: recentActions.map((a) =>
            pdfRow([
              a.event_date ?? '—',
              ACTION_TYPE_LABELS[a.action_type] ?? a.action_type,
              a.amount !== null ? `${fmt(a.amount)} ${a.currency}` : '—',
              a.description ?? '—',
            ]),
          ),
          ...pdfTableTheme,
          styles: { ...pdfTableTheme.styles, fontSize: 8 },
          margin: { left: marginX, right: marginX },
        })
        y = pdfFinalY(doc) + 10
      }

      // Tableau complet des cotations de la période — peut s'étaler sur
      // plusieurs pages, autoTable gère la pagination automatiquement.
      y = pdfSectionTitle(doc, y, marginX, 'Historique des cotations de la période')
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Clôture', 'Variation', 'Volume', 'Valeur transigée']],
        body: ohlcRows.map((p) => {
          const v = p.variation_percent !== null && p.variation_percent !== undefined ? Number(p.variation_percent) : null
          return pdfRow([
            p.date,
            fmt(p.close, 2),
            v !== null ? `${v > 0 ? '+' : ''}${v.toFixed(2)}%` : '—',
            fmt(p.volume),
            p.turnover !== null && p.turnover !== undefined ? fmt(p.turnover) : '—',
          ])
        }),
        ...pdfTableTheme,
        styles: { ...pdfTableTheme.styles, fontSize: 8 },
        margin: { left: marginX, right: marginX },
      })

      // Pied de page sur chaque page : pagination + rappel que ce n'est pas un conseil d'investissement.
      const pageCount = doc.getNumberOfPages()
      for (let page = 1; page <= pageCount; page++) {
        doc.setPage(page)
        doc.setFontSize(7.5)
        doc.setTextColor(...PDF_GRAY)
        doc.text('BRVM Insights — ne constitue pas un conseil d\'investissement', marginX, 291)
        doc.text(`Page ${page} / ${pageCount}`, 210 - marginX, 291, { align: 'right' })
      }

      doc.save(`bulletin_${selectedCompany.symbol}_${startDate}_${endDate}.pdf`)
    } catch (err) {
      console.error('Échec de la génération du PDF', err)
      setPdfError(err instanceof Error ? err.message : 'Échec de la génération du PDF (voir la console du navigateur pour le détail).')
    } finally {
      setPdfExporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>À quoi sert cet onglet.</strong> Condense tout ce que les autres onglets de ce tableau de bord
          savent déjà sur {selectedCompany.symbol} (cours, signal, rang secteur, fondamentaux, opérations sur
          titres) en un bulletin exportable, dans le même esprit que le Bulletin Officiel de la Cote de la BRVM
          mais centré sur ce seul titre et sur la période choisie en haut de page. Utile pour partager une
          synthèse ou documenter une décision d'investissement.
        </p>
        <p>
          <strong>Indice de référence.</strong> Sert à juger si le titre a fait mieux ou moins bien que le marché
          sur la période — par défaut BRVM-COMPOSITE (l'ensemble du marché), change-le pour comparer à BRVM-30 ou
          BRVM-PRESTIGE selon ce qui te semble le plus pertinent pour ce titre.
        </p>
        <p>
          <strong>Limites.</strong> Les variations ne tiennent pas compte des dividendes versés pendant la
          période. Le signal technique est une lecture du jour même (indépendante des dates choisies), pas une
          prédiction ni un conseil d'achat/vente.
        </p>
      </InfoPanel>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="w-48">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Indice de référence</span>
            <Select value={benchmarkCode} onChange={(e) => setBenchmarkCode(e.target.value)}>
              {(indicesListQuery.data ?? []).map((idx) => (
                <option key={idx.code} value={idx.code}>{idx.name}</option>
              ))}
            </Select>
          </label>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={exportMarkdown}>Exporter en Markdown</Button>
            <Button onClick={exportPdf} disabled={pdfExporting}>{pdfExporting ? 'Génération du PDF…' : 'Exporter en PDF'}</Button>
          </div>
        </div>
      </Card>

      {pdfError && <ErrorState message={`Export PDF échoué : ${pdfError}`} />}

      {(ohlcQuery.isLoading || marketPerfQuery.isLoading) && <LoadingState label="Chargement du bulletin…" />}
      {ohlcQuery.error && <ErrorState message={(ohlcQuery.error as Error).message} />}
      {ohlcQuery.data && ohlcRows.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucune cotation pour cette entreprise sur la période choisie.</p>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatTile
          label="Dernière clôture (période)"
          value={ohlcRows.length > 0 ? `${fmt(ohlcRows[ohlcRows.length - 1].close, 2)} FCFA` : '—'}
          tooltip="Cours de clôture à la dernière séance de la période choisie."
        />
        <StatTile
          label="Variation période"
          value={<VariationText value={perfRow?.net_return_percent ?? null} />}
          tooltip="(dernière clôture − première clôture de la période) ÷ première clôture — ne tient pas compte des dividendes versés pendant la période. Même calcul que l'écran Classements."
        />
        <StatTile
          label="Signal technique (actuel)"
          value={signalQuery.data?.label ?? '—'}
          tooltip="Lecture technique du jour même (RSI/MACD/tendance/Bollinger), indépendante de la période choisie ci-dessus — pas un conseil d'achat/vente."
        />
        <StatTile
          label="Rang secteur (période)"
          value={sectorRank ? `${sectorRank.rank}/${sectorRank.total}` : '—'}
          tooltip="Position dans son secteur par performance de cours sur la période choisie (1 = la meilleure performance du secteur). Même source que l'onglet Classement."
        />
      </div>

      {priceChartData.length > 1 && (
        <Card title="Évolution du cours">
          <div ref={priceChartRef} className="bg-white dark:bg-gray-950">
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={priceChartData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => fmt(v, 0)} />
                <Tooltip formatter={(value) => [`${fmt(value as number, 2)} FCFA`, 'Clôture']} />
                <Line type="monotone" dataKey="close" stroke="var(--chart-1)" dot={false} strokeWidth={2} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {volumeChartData.length > 1 && (
        <Card title="Volumes et valeurs transigées">
          <div ref={volumeChartRef} className="bg-white dark:bg-gray-950">
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={volumeChartData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                <YAxis yAxisId="volume" tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => fmt(v, 0)} />
                <YAxis yAxisId="turnover" orientation="right" tick={{ fontSize: 11 }} width={70} tickFormatter={(v: number) => fmt(v, 0)} />
                <Tooltip formatter={(value, name) => [fmt(value as number, 0), name === 'volume' ? 'Volume' : 'Valeur transigée (FCFA)']} />
                <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'volume' ? 'Volume' : 'Valeur transigée')} />
                <Bar yAxisId="volume" dataKey="volume" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                <Line yAxisId="turnover" type="monotone" dataKey="turnover" stroke="var(--chart-2)" dot={false} strokeWidth={2} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      <Card title="Statistiques de la période">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <tbody>
              <tr className="border-b border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">
                  Capitalisation boursière estimée
                  <HelpTooltip className="ml-1" text="Dernière clôture de la période × actions en circulation (donnée BRVM scrapée ponctuellement) — une estimation, pas un flottant réellement disponible à l'achat." />
                </td>
                <td className="py-1.5 text-right tabular-nums font-medium">{marketCap !== null ? `${fmt(marketCap, 0)} FCFA` : '—'}</td>
              </tr>
              <tr className="border-b border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">Volume total échangé</td>
                <td className="py-1.5 text-right tabular-nums">{fmt(volumeRow?.total_volume ?? null)}</td>
              </tr>
              <tr className="border-b border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">Valeur transigée totale</td>
                <td className="py-1.5 text-right tabular-nums">{fmt(volumeRow?.total_turnover ?? null)} FCFA</td>
              </tr>
              <tr className="border-b border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">Jours cotés sur la période</td>
                <td className="py-1.5 text-right tabular-nums">{volumeRow?.trading_days ?? '—'}</td>
              </tr>
              {bestWorstSession && (
                <>
                  <tr className="border-b border-gray-100 dark:border-gray-800">
                    <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">Meilleure séance</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {bestWorstSession.best.date} (<VariationText value={Number(bestWorstSession.best.variation_percent)} />)
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">Pire séance</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {bestWorstSession.worst.date} (<VariationText value={Number(bestWorstSession.worst.variation_percent)} />)
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Comparaison sur la période">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                <th className="pb-2 pr-3"></th>
                <th className="pb-2 text-right">Variation</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 font-medium">{selectedCompany.symbol}</td>
                <td className="py-1.5 text-right tabular-nums"><VariationText value={perfRow?.net_return_percent ?? null} /></td>
              </tr>
              <tr className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-300">Secteur ({selectedCompany.sector_name ?? '—'})</td>
                <td className="py-1.5 text-right tabular-nums"><VariationText value={sectorVariation} /></td>
              </tr>
              <tr className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5 pr-3 text-gray-600 dark:text-gray-300">{benchmarkCode}</td>
                <td className="py-1.5 text-right tabular-nums"><VariationText value={benchmarkVariation} /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {fundamentals && (
        <Card title="Indicateurs fondamentaux">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <RatioStat
              label="PER"
              ratio={perRatio}
              definition="Price Earnings Ratio : cours de l'action ÷ bénéfice net par action. Indique combien d'années de bénéfice actuel représentent le prix payé pour l'action. Un PER élevé peut signifier soit une survalorisation, soit de fortes attentes de croissance future ; un PER bas peut signifier une sous-valorisation ou des doutes sur la pérennité des bénéfices — se compare surtout entre entreprises d'un même secteur. PER officiel du dernier bulletin BRVM (le même que dans le carrousel) ; à défaut, valeur du rapport financier, sinon estimée ici (cours actuel ÷ [bénéfice net ÷ actions en circulation])."
            />
            <RatioStat
              label="Price-to-book"
              ratio={pbRatio}
              definition="Cours de l'action ÷ valeur comptable par action (capitaux propres ÷ actions en circulation). Proche de 1 : le marché valorise l'entreprise à peu près à sa valeur comptable. Au-dessus de 1 : il anticipe une création de valeur future. En dessous : il doute de la valeur réelle des actifs ou anticipe des difficultés."
            />
            <RatioStat
              label="Dividende / action"
              ratio={dividendPerShare}
              suffix=" FCFA"
              definition="Montant versé par action lors du dernier dividende connu — rapport financier ou Bulletin Officiel de la Cote, la source la plus récente des deux."
            />
            <RatioStat
              label="Rendement dividende"
              ratio={dividendYield}
              suffix="%"
              definition="Dividende par action ÷ cours de l'action × 100 — le rendement « cash » immédiat d'une action à son cours actuel, indépendamment de l'évolution future de ce cours. Rendement net officiel du dernier bulletin BRVM (le même que dans le carrousel) ; à défaut, valeur du rapport financier ou estimation."
            />
            <RatioStat
              label="ROE"
              ratio={roe}
              suffix="%"
              definition="Return on Equity : bénéfice net ÷ capitaux propres × 100 — la rentabilité dégagée sur l'argent des actionnaires. Un ROE élevé est généralement positif, mais peut aussi signaler un fort endettement (capitaux propres réduits) plutôt qu'une vraie efficacité opérationnelle — à croiser avec le ratio dette/capitaux propres."
            />
            <RatioStat
              label="Marge nette"
              ratio={fundamentals.net_margin_percent !== null ? { value: fundamentals.net_margin_percent, estimated: false } : null}
              suffix="%"
              definition="Bénéfice net ÷ chiffre d'affaires × 100 — part du chiffre d'affaires qui reste en bénéfice après toutes les charges."
            />
          </div>
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
            Extraits par IA du rapport financier « {fundamentals.source_report_title} »
            {fundamentals.source_publish_date ? ` (${fundamentals.source_publish_date})` : ''} — voir l'onglet Fondamentaux pour le détail complet.
            {' '}L'icône 🟧 signale une valeur estimée par BRVM Insights (cours actuel de la période) plutôt qu'extraite telle quelle du rapport.
          </p>
        </Card>
      )}
      {!fundamentals && !fundamentalsQuery.isLoading && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucun rapport financier analysé pour cette entreprise — pas d'indicateurs fondamentaux disponibles.</p>
      )}

      {netIncomeByYear.length > 0 && (
        <Card title="Bénéfices et croissance par année">
          {netIncomeByYear.length < 2 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Un seul exercice disponible dans les rapports analysés — pas assez d'historique pour calculer une croissance d'une année sur l'autre.
            </p>
          ) : (
            <>
              <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                Barres : bénéfice net (résultat net) de l'exercice, en vert s'il est positif, en rouge en cas de
                perte. Courbe : croissance par rapport à l'exercice précédent, en % — (bénéfice de l'année −
                bénéfice de l'année précédente) ÷ |bénéfice de l'année précédente|. Un seul point par année
                civile : si plusieurs rapports couvrent la même année, le plus récent est retenu.
              </p>
              <div ref={netIncomeChartRef} className="bg-white dark:bg-gray-950">
                <ResponsiveContainer width="100%" height={280}>
                  <ComposedChart data={netIncomeByYear} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="amount" tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => fmtCompact(v)} />
                    <YAxis yAxisId="growth" orientation="right" tick={{ fontSize: 11 }} width={55} tickFormatter={(v: number) => `${v}%`} />
                    <ReferenceLine yAxisId="amount" y={0} stroke="var(--chart-muted)" />
                    <Tooltip
                      formatter={(value, name) => {
                        if (name === 'net_income') return [`${fmtCompact(value as number)} FCFA`, 'Bénéfice net']
                        return [value === null ? '—' : `${(value as number) > 0 ? '+' : ''}${(value as number).toFixed(1)}%`, 'Croissance']
                      }}
                      labelFormatter={(year) => {
                        const point = netIncomeByYear.find((p) => p.year === year)
                        return point ? `${year} (${point.report_title}, ${point.date})` : String(year)
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'net_income' ? 'Bénéfice net' : 'Croissance annuelle')} />
                    <Bar yAxisId="amount" dataKey="net_income" name="net_income" radius={[3, 3, 0, 0]}>
                      {netIncomeByYear.map((p) => (
                        <Cell key={p.year} fill={p.net_income >= 0 ? 'var(--chart-positive)' : 'var(--chart-negative)'} />
                      ))}
                    </Bar>
                    <Line yAxisId="growth" type="monotone" dataKey="growthPercent" name="growthPercent" stroke="var(--chart-2)" strokeWidth={2} dot connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </Card>
      )}

      {recentActions.length > 0 && (
        <Card title="Opérations sur titres (période)">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <th className="pb-2 pr-3">Date</th>
                  <th className="pb-2 pr-3">Type</th>
                  <th className="pb-2 pr-3 text-right">Montant</th>
                  <th className="pb-2 pr-3">Description</th>
                </tr>
              </thead>
              <tbody>
                {recentActions.map((a) => (
                  <tr key={a.id} className="border-t border-gray-100 dark:border-gray-800 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{a.event_date ?? '—'}</td>
                    <td className="py-2 pr-3">{ACTION_TYPE_LABELS[a.action_type] ?? a.action_type}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{a.amount !== null ? `${fmt(a.amount)} ${a.currency}` : '—'}</td>
                    <td className="py-2 pr-3 max-w-md text-gray-600 dark:text-gray-300">{a.description ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {corporateActionsQuery.isLoading && recentActions.length === 0 && <LoadingState label="Chargement des opérations sur titres…" />}

      {ohlcRows.length > 0 && (
        <Card title="Historique des cotations de la période">
          <div className="max-h-96 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-white dark:bg-gray-950">
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <th className="pb-2 pr-3">Date</th>
                  <th className="pb-2 pr-3 text-right">Clôture</th>
                  <th className="pb-2 pr-3 text-right">Variation</th>
                  <th className="pb-2 pr-3 text-right">Volume</th>
                  <th className="pb-2 text-right">Valeur transigée</th>
                </tr>
              </thead>
              <tbody>
                {quoteRows.visible.map((p) => {
                  const v = p.variation_percent !== null && p.variation_percent !== undefined ? Number(p.variation_percent) : null
                  return (
                    <tr key={p.date} className="border-t border-gray-100 dark:border-gray-800">
                      <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">{p.date}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(p.close, 2)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums"><VariationText value={v} /></td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(p.volume)}</td>
                      <td className="py-1.5 text-right tabular-nums">{p.turnover !== null && p.turnover !== undefined ? fmt(p.turnover) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {quoteRows.footer}
          </div>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{ohlcRows.length} séance(s) — ordre du plus récent au plus ancien.</p>
        </Card>
      )}
    </div>
  )
}
