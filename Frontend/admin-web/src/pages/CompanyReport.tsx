import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { callApi } from '../lib/apiClient'
import { fmt, daysAgoIso, todayIso } from '../lib/format'
import { triggerDownload } from '../lib/download'
import type {
  Company,
  CorporateActionsListResult,
  FundamentalsRow,
  IndexHistoryPoint,
  MarketIndex,
  OhlcPoint,
  PerformanceRankingRow,
  SectorPerformanceSeries,
  CompanySignal,
  VolumeRankingRow,
} from '../lib/types'
import { Button, Card, ErrorState, HelpTooltip, InfoPanel, Input, LoadingState, SearchableSelect, Select, StatTile } from '../components/ui'

const ACTION_TYPE_LABELS: Record<string, string> = {
  dividende: 'Dividende',
  augmentation_capital: 'Augmentation de capital',
  admission: 'Admission',
  assemblee_generale: 'Assemblée générale',
  autre: 'Autre',
}

/** Place un titre de section dans le PDF, en sautant de page avant s'il ne reste plus assez de place. */
function pdfSectionTitle(doc: jsPDF, y: number, marginX: number, text: string): number {
  if (y > 270) {
    doc.addPage()
    y = 16
  }
  doc.setFontSize(12)
  doc.setTextColor(0)
  doc.text(text, marginX, y)
  return y + 4
}

/** Position Y juste sous le dernier tableau dessiné par jspdf-autotable (non typée par le plugin, d'où le cast). */
function pdfFinalY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 20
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

export function CompanyReport() {
  const [companyId, setCompanyId] = useState<number | null>(null)
  const [startDate, setStartDate] = useState(daysAgoIso(30))
  const [endDate, setEndDate] = useState(todayIso())
  const [benchmarkCode, setBenchmarkCode] = useState('BRVM-COMPOSITE')

  const periodEnabled = !!companyId && startDate <= endDate

  const companiesQuery = useQuery({
    queryKey: ['companies-list'],
    queryFn: () => callApi<Company[]>('api_companies.php', 'list', { per_page: 200, active: 1 }),
  })
  const companies = companiesQuery.data ?? []
  const selectedCompany = companies.find((c) => c.company_id === companyId) ?? null

  const indicesListQuery = useQuery({
    queryKey: ['market-indices-list'],
    queryFn: () => callApi<MarketIndex[]>('api_market.php', 'indices', { sub_action: 'list' }),
  })

  // Cours quotidien (clôture, volume, valeur transigée) sur la période — les
  // deux graphiques du rapport (évolution du cours, volumes/valeurs) en sont
  // directement tirés, pas d'appel séparé par graphique.
  const ohlcQuery = useQuery({
    queryKey: ['company-report-ohlc', companyId, startDate, endDate],
    queryFn: () => callApi<OhlcPoint[]>('api_quotes.php', 'ohlc', { company_id: companyId, start_date: startDate, end_date: endDate }),
    enabled: periodEnabled,
  })

  // Signal technique ACTUEL (aujourd'hui, indépendant de la période choisie
  // ci-dessus) — même lecture que le bandeau du Tableau de bord entreprise.
  const signalQuery = useQuery({
    queryKey: ['company-report-signal', companyId],
    queryFn: () => callApi<CompanySignal>('api_signals.php', 'get', { company_id: companyId }),
    enabled: !!companyId,
    retry: false,
  })

  // Classement marché entier (même action que l'écran Classements), dont on
  // ne garde que la ligne de l'entreprise choisie — fournit la performance
  // sur la période ET le rang au sein du secteur (calculé ci-dessous).
  const performanceRankingQuery = useQuery({
    queryKey: ['company-report-performance-ranking', startDate, endDate],
    queryFn: () => callApi<PerformanceRankingRow[]>('api_quotes.php', 'performance_ranking', { start_date: startDate, end_date: endDate }),
    enabled: periodEnabled,
  })

  const volumeRankingQuery = useQuery({
    queryKey: ['company-report-volume-ranking', startDate, endDate],
    queryFn: () => callApi<VolumeRankingRow[]>('api_quotes.php', 'volume_ranking', { start_date: startDate, end_date: endDate }),
    enabled: periodEnabled,
  })

  const sectorPerformanceQuery = useQuery({
    queryKey: ['company-report-sector-performance', startDate, endDate],
    queryFn: () => callApi<SectorPerformanceSeries[]>('api_quotes.php', 'sector_performance', { start_date: startDate, end_date: endDate }),
    enabled: periodEnabled,
  })

  const benchmarkHistoryQuery = useQuery({
    queryKey: ['company-report-index-history', benchmarkCode, startDate, endDate],
    queryFn: () => callApi<IndexHistoryPoint[]>('api_market.php', 'indices', { sub_action: 'history', code: benchmarkCode, start_date: startDate, end_date: endDate }),
    enabled: periodEnabled,
  })

  // Pas de filtre company_id côté backend (voir Fundamentals.tsx) — liste
  // complète partagée entre tous les écrans grâce au cache react-query.
  const fundamentalsQuery = useQuery({
    queryKey: ['fundamentals-list'],
    queryFn: () => callApi<FundamentalsRow[]>('api_fundamentals.php', 'list', {}),
    enabled: !!companyId,
  })

  const corporateActionsQuery = useQuery({
    queryKey: ['company-report-corporate-actions', companyId],
    queryFn: () => callApi<CorporateActionsListResult>('api_bulletin_corporate_actions.php', 'list', { company_id: companyId }),
    enabled: !!companyId,
  })

  const ohlcRows = ohlcQuery.data ?? []
  const priceChartData = ohlcRows.map((p) => ({ date: p.date, close: Number(p.close) }))
  const volumeChartData = ohlcRows.map((p) => ({ date: p.date, volume: Number(p.volume), turnover: p.turnover !== null && p.turnover !== undefined ? Number(p.turnover) : null }))

  const perfRow = useMemo(
    () => performanceRankingQuery.data?.find((r) => r.company_id === companyId) ?? null,
    [performanceRankingQuery.data, companyId],
  )
  const volumeRow = useMemo(
    () => volumeRankingQuery.data?.find((r) => r.company_id === companyId) ?? null,
    [volumeRankingQuery.data, companyId],
  )
  const fundamentals = useMemo(
    () => fundamentalsQuery.data?.find((r) => r.company_id === companyId) ?? null,
    [fundamentalsQuery.data, companyId],
  )

  // Rang de l'entreprise dans son propre secteur par performance de cours
  // sur la période — recalculé côté front à partir du classement marché
  // entier déjà chargé ci-dessus (même principe que api_screener.php,
  // action 'screen', mais pas de endpoint dédié à un seul company_id).
  const sectorRank = useMemo(() => {
    if (!perfRow?.sector || !performanceRankingQuery.data) return null
    const peers = performanceRankingQuery.data.filter((r) => r.sector === perfRow.sector && r.variation_percent !== null)
    const sorted = [...peers].sort((a, b) => b.variation_percent! - a.variation_percent!)
    const rank = sorted.findIndex((r) => r.company_id === companyId)
    return rank === -1 ? null : { rank: rank + 1, total: sorted.length }
  }, [performanceRankingQuery.data, perfRow, companyId])

  const sectorSeries = useMemo(
    () => sectorPerformanceQuery.data?.find((s) => s.sector_name === perfRow?.sector) ?? null,
    [sectorPerformanceQuery.data, perfRow],
  )
  const sectorVariation = sectorSeries ? periodVariation(sectorSeries.data.map((d) => ({ date: d.date, close: d.index_value }))) : null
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

  const marketCap = volumeRow?.shares_outstanding && ohlcRows.length > 0 ? volumeRow.shares_outstanding * Number(ohlcRows[ohlcRows.length - 1].close) : null

  const recentActions = (corporateActionsQuery.data?.actions ?? [])
    .filter((a) => !a.event_date || (a.event_date >= startDate && a.event_date <= endDate))
    .sort((a, b) => (b.event_date ?? '').localeCompare(a.event_date ?? ''))
    .slice(0, 10)

  function exportMarkdown() {
    if (!selectedCompany) return
    const lines: string[] = []
    lines.push(`# Bulletin & analyse — ${selectedCompany.symbol} (${selectedCompany.name})`)
    lines.push('')
    lines.push(`Période : ${startDate} → ${endDate} — généré le ${todayIso()}`)
    if (selectedCompany.sector_name) lines.push(`Secteur : ${selectedCompany.sector_name}`)
    lines.push('')
    lines.push('## Résumé')
    lines.push('')
    lines.push(`- Dernière clôture de la période : ${fmt(ohlcRows[ohlcRows.length - 1]?.close ?? null, 2)} FCFA`)
    lines.push(`- Variation sur la période : ${perfRow?.variation_percent !== null && perfRow?.variation_percent !== undefined ? `${perfRow.variation_percent > 0 ? '+' : ''}${perfRow.variation_percent.toFixed(2)}%` : '—'}`)
    lines.push(`- Signal technique actuel : ${signalQuery.data?.label ?? '—'} (score ${signalQuery.data?.score ?? '—'})`)
    if (sectorRank) lines.push(`- Rang secteur sur la période : ${sectorRank.rank}/${sectorRank.total}`)
    if (marketCap !== null) lines.push(`- Capitalisation boursière estimée : ${fmt(marketCap, 0)} FCFA`)
    lines.push('')
    lines.push('## Comparaison sur la période')
    lines.push('')
    lines.push('| | Variation |')
    lines.push('|---|---|')
    lines.push(`| ${selectedCompany.symbol} | ${perfRow?.variation_percent !== null && perfRow?.variation_percent !== undefined ? `${perfRow.variation_percent.toFixed(2)}%` : '—'} |`)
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
      lines.push(`| PER | ${fmt(fundamentals.pe_ratio, 2)} |`)
      lines.push(`| Price-to-book | ${fmt(fundamentals.price_to_book, 2)} |`)
      lines.push(`| Dividende par action (FCFA) | ${fmt(fundamentals.dividend_per_share, 2)} |`)
      lines.push(`| Rendement du dividende | ${fundamentals.dividend_yield_percent !== null ? `${fmt(fundamentals.dividend_yield_percent, 2)}%` : '—'} |`)
      lines.push(`| ROE | ${fundamentals.roe_percent !== null ? `${fmt(fundamentals.roe_percent, 2)}%` : '—'} |`)
      lines.push(`| Marge nette | ${fundamentals.net_margin_percent !== null ? `${fmt(fundamentals.net_margin_percent, 2)}%` : '—'} |`)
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

  function exportPdf() {
    if (!selectedCompany) return
    const doc = new jsPDF()
    const marginX = 14
    let y = 18

    doc.setFontSize(16)
    doc.text(`Bulletin & analyse — ${selectedCompany.symbol}`, marginX, y)
    y += 7
    doc.setFontSize(10)
    doc.setTextColor(110)
    doc.text(selectedCompany.name, marginX, y)
    y += 5
    doc.text(`Période : ${startDate} au ${endDate} — généré le ${todayIso()}`, marginX, y)
    y += 5
    if (selectedCompany.sector_name) {
      doc.text(`Secteur : ${selectedCompany.sector_name}`, marginX, y)
      y += 5
    }
    doc.setTextColor(0)
    y += 4

    autoTable(doc, {
      startY: y,
      head: [['Indicateur', 'Valeur']],
      body: [
        ['Dernière clôture de la période', `${fmt(ohlcRows[ohlcRows.length - 1]?.close ?? null, 2)} FCFA`],
        [
          'Variation sur la période',
          perfRow?.variation_percent !== null && perfRow?.variation_percent !== undefined
            ? `${perfRow.variation_percent > 0 ? '+' : ''}${perfRow.variation_percent.toFixed(2)}%`
            : '—',
        ],
        ['Signal technique actuel', `${signalQuery.data?.label ?? '—'} (score ${signalQuery.data?.score ?? '—'})`],
        ...(sectorRank ? ([['Rang secteur sur la période', `${sectorRank.rank}/${sectorRank.total}`]] as string[][]) : []),
        ...(marketCap !== null ? ([['Capitalisation boursière estimée', `${fmt(marketCap, 0)} FCFA`]] as string[][]) : []),
        ['Volume total échangé', fmt(volumeRow?.total_volume ?? null)],
        ['Valeur transigée totale', `${fmt(volumeRow?.total_turnover ?? null)} FCFA`],
        ['Jours cotés', String(volumeRow?.trading_days ?? '—')],
      ],
      theme: 'striped',
      styles: { fontSize: 9 },
      headStyles: { fillColor: [31, 41, 55] },
      margin: { left: marginX, right: marginX },
    })
    y = pdfFinalY(doc) + 10

    y = pdfSectionTitle(doc, y, marginX, 'Comparaison sur la période')
    autoTable(doc, {
      startY: y,
      head: [['', 'Variation']],
      body: [
        [selectedCompany.symbol, perfRow?.variation_percent !== null && perfRow?.variation_percent !== undefined ? `${perfRow.variation_percent.toFixed(2)}%` : '—'],
        [`Secteur (${selectedCompany.sector_name ?? '—'})`, sectorVariation !== null ? `${sectorVariation.toFixed(2)}%` : '—'],
        [benchmarkCode, benchmarkVariation !== null ? `${benchmarkVariation.toFixed(2)}%` : '—'],
      ],
      theme: 'striped',
      styles: { fontSize: 9 },
      headStyles: { fillColor: [31, 41, 55] },
      margin: { left: marginX, right: marginX },
    })
    y = pdfFinalY(doc) + 10

    if (fundamentals) {
      y = pdfSectionTitle(doc, y, marginX, 'Indicateurs fondamentaux')
      autoTable(doc, {
        startY: y,
        head: [['Indicateur', 'Valeur']],
        body: [
          ['PER', fmt(fundamentals.pe_ratio, 2)],
          ['Price-to-book', fmt(fundamentals.price_to_book, 2)],
          ['Dividende par action', `${fmt(fundamentals.dividend_per_share, 2)} FCFA`],
          ['Rendement du dividende', fundamentals.dividend_yield_percent !== null ? `${fmt(fundamentals.dividend_yield_percent, 2)}%` : '—'],
          ['ROE', fundamentals.roe_percent !== null ? `${fmt(fundamentals.roe_percent, 2)}%` : '—'],
          ['Marge nette', fundamentals.net_margin_percent !== null ? `${fmt(fundamentals.net_margin_percent, 2)}%` : '—'],
        ],
        theme: 'striped',
        styles: { fontSize: 9 },
        headStyles: { fillColor: [31, 41, 55] },
        margin: { left: marginX, right: marginX },
      })
      y = pdfFinalY(doc) + 10
    }

    if (recentActions.length > 0) {
      y = pdfSectionTitle(doc, y, marginX, 'Opérations sur titres (période)')
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Type', 'Montant', 'Description']],
        body: recentActions.map((a) => [
          a.event_date ?? '—',
          ACTION_TYPE_LABELS[a.action_type] ?? a.action_type,
          a.amount !== null ? `${fmt(a.amount)} ${a.currency}` : '—',
          a.description ?? '—',
        ]),
        theme: 'striped',
        styles: { fontSize: 8 },
        headStyles: { fillColor: [31, 41, 55] },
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
        return [
          p.date,
          fmt(p.close, 2),
          v !== null ? `${v > 0 ? '+' : ''}${v.toFixed(2)}%` : '—',
          fmt(p.volume),
          p.turnover !== null && p.turnover !== undefined ? fmt(p.turnover) : '—',
        ]
      }),
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [31, 41, 55] },
      margin: { left: marginX, right: marginX },
    })

    doc.save(`bulletin_${selectedCompany.symbol}_${startDate}_${endDate}.pdf`)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Bulletin &amp; analyse entreprise</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Choisis une entreprise et une période pour générer un rapport complet (cours, volumes, comparaison
          sectorielle, fondamentaux, opérations sur titres), exportable en Markdown ou en PDF.
        </p>
      </div>

      <InfoPanel>
        <p>
          <strong>À quoi sert cet écran.</strong> Un bulletin condensé pour UNE entreprise, dans le même esprit
          que le Bulletin Officiel de la Cote de la BRVM (indices, volumes, plus fortes hausses/baisses) mais
          centré sur un seul titre et sur la période de ton choix, pas uniquement la dernière séance. Utile pour
          partager une synthèse ou documenter une décision d'investissement.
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
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex-1 min-w-[240px]">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Entreprise</span>
            <SearchableSelect
              value={companyId !== null ? String(companyId) : ''}
              onChange={(v) => setCompanyId(v ? Number(v) : null)}
              placeholder="Choisir une entreprise…"
              options={companies.map((c) => ({ value: String(c.company_id), label: `${c.symbol} — ${c.name}` }))}
            />
          </label>
          <label className="w-40">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de début</span>
            <Input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="w-40">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Date de fin</span>
            <Input type="date" value={endDate} min={startDate} max={todayIso()} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <label className="w-48">
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Indice de référence</span>
            <Select value={benchmarkCode} onChange={(e) => setBenchmarkCode(e.target.value)}>
              {(indicesListQuery.data ?? []).map((idx) => (
                <option key={idx.code} value={idx.code}>{idx.name}</option>
              ))}
            </Select>
          </label>
        </div>
        {startDate > endDate && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">La date de début doit précéder la date de fin.</p>
        )}
      </Card>

      {!companyId && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Choisis une entreprise pour générer son bulletin.</p>
      )}

      {companyId && selectedCompany && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-lg font-semibold">
                {selectedCompany.symbol} <span className="font-normal text-gray-500 dark:text-gray-400">— {selectedCompany.name}</span>
              </div>
              {selectedCompany.sector_name && <div className="text-xs text-gray-500 dark:text-gray-400">{selectedCompany.sector_name}</div>}
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={exportMarkdown}>Exporter en Markdown</Button>
              <Button onClick={exportPdf}>Exporter en PDF</Button>
            </div>
          </div>

          {(ohlcQuery.isLoading || performanceRankingQuery.isLoading) && <LoadingState label="Chargement du bulletin…" />}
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
              value={<VariationText value={perfRow?.variation_percent ?? null} />}
              tooltip="(dernière clôture − première clôture de la période) ÷ première clôture — ne tient pas compte des dividendes versés pendant la période."
            />
            <StatTile
              label="Signal technique (actuel)"
              value={signalQuery.data?.label ?? '—'}
              tooltip="Lecture technique du jour même (RSI/MACD/tendance/Bollinger), indépendante de la période choisie ci-dessus — pas un conseil d'achat/vente."
            />
            <StatTile
              label="Rang secteur (période)"
              value={sectorRank ? `${sectorRank.rank}/${sectorRank.total}` : '—'}
              tooltip="Position dans son secteur par performance de cours sur la période choisie (1 = la meilleure performance du secteur)."
            />
          </div>

          {priceChartData.length > 1 && (
            <Card title="Évolution du cours">
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={priceChartData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-gray-800" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={30} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={60} tickFormatter={(v: number) => fmt(v, 0)} />
                  <Tooltip formatter={(value) => [`${fmt(value as number, 2)} FCFA`, 'Clôture']} />
                  <Line type="monotone" dataKey="close" stroke="var(--chart-1)" dot={false} strokeWidth={2} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          )}

          {volumeChartData.length > 1 && (
            <Card title="Volumes et valeurs transigées">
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
                    <td className="py-1.5 text-right tabular-nums"><VariationText value={perfRow?.variation_percent ?? null} /></td>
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
                <StatTile label="PER" value={fmt(fundamentals.pe_ratio, 2)} tooltip="Cours / bénéfice par action." />
                <StatTile label="Price-to-book" value={fmt(fundamentals.price_to_book, 2)} tooltip="Cours / valeur comptable par action." />
                <StatTile label="Dividende / action" value={`${fmt(fundamentals.dividend_per_share, 2)} FCFA`} />
                <StatTile
                  label="Rendement dividende"
                  value={fundamentals.dividend_yield_percent !== null ? `${fmt(fundamentals.dividend_yield_percent, 2)}%` : '—'}
                />
                <StatTile label="ROE" value={fundamentals.roe_percent !== null ? `${fmt(fundamentals.roe_percent, 2)}%` : '—'} />
                <StatTile label="Marge nette" value={fundamentals.net_margin_percent !== null ? `${fmt(fundamentals.net_margin_percent, 2)}%` : '—'} />
              </div>
              <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                Extraits par IA du rapport financier « {fundamentals.source_report_title} »
                {fundamentals.source_publish_date ? ` (${fundamentals.source_publish_date})` : ''} — voir la page Fondamentaux pour le détail complet.
              </p>
            </Card>
          )}
          {!fundamentals && companyId && !fundamentalsQuery.isLoading && (
            <p className="text-sm text-gray-500 dark:text-gray-400">Aucun rapport financier analysé pour cette entreprise — pas d'indicateurs fondamentaux disponibles.</p>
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
                    {[...ohlcRows].reverse().map((p) => {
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
              </div>
              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{ohlcRows.length} séance(s) — ordre du plus récent au plus ancien.</p>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
