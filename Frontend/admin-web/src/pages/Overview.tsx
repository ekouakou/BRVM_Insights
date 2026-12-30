import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import type { CompanyQuoteRow, MarketOverview } from '../lib/types'
import { Card, ErrorState, LoadingState, StatTile } from '../components/ui'
import { ChartAiAnalysis } from '../components/ChartAiAnalysis'
import { fmt } from '../lib/format'

function VariationBadge({ value }: { value: string | number }) {
  const num = typeof value === 'string' ? parseFloat(value) : value
  const tone = num > 0 ? 'text-emerald-600 dark:text-emerald-400' : num < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'
  return <span className={tone}>{num > 0 ? '+' : ''}{fmt(num)}%</span>
}

// Une entreprise peut apparaître dans plusieurs des 3 listes à la fois
// (ex: forte hausse ET fort volume) — sélection partagée par symbole,
// dédoublonnée naturellement par ce choix de clé.
function toggleSymbol(prev: string[], symbol: string): string[] {
  return prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [...prev, symbol]
}

/**
 * Aperçu compact (top 5, pas de tri/filtre) d'un des 3 classements du jour
 * — le classement complet, sur n'importe quelle période, vit dans
 * Classements (VolumeRanking.tsx) : ne pas réafficher les mêmes tableaux
 * en double ici, juste un coup d'œil + un lien vers le détail.
 */
function TopList({
  title,
  rows,
  valueLabel,
  valueOf,
  selectedSymbols,
  onToggle,
}: {
  title: string
  rows: CompanyQuoteRow[]
  valueLabel: string
  valueOf: (r: CompanyQuoteRow) => string
  selectedSymbols: string[]
  onToggle: (symbol: string) => void
}) {
  return (
    <Card title={title}>
      <div className="flex flex-col gap-1.5">
        {rows.slice(0, 5).map((r) => (
          <label key={r.symbol} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-900">
            <input type="checkbox" checked={selectedSymbols.includes(r.symbol)} onChange={() => onToggle(r.symbol)} />
            <span className="font-medium">{r.symbol}</span>
            <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">{valueLabel} {valueOf(r)}</span>
            <VariationBadge value={r.variation_percent} />
          </label>
        ))}
        {rows.length === 0 && <p className="text-xs text-gray-400 dark:text-gray-500">Aucune donnée.</p>}
      </div>
      <Link to="/volume-ranking" className="mt-3 block text-xs text-gray-500 underline-offset-2 hover:text-gray-700 hover:underline dark:text-gray-400 dark:hover:text-gray-200">
        Voir le classement complet (toute période) →
      </Link>
    </Card>
  )
}

function signedPercent(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value
  return `${num > 0 ? '+' : ''}${fmt(num)} %`
}

function HeroStat({ label, symbol, value, negative = false }: { label: string; symbol: string; value: string; negative?: boolean }) {
  return (
    <div className="rounded-[12px] border border-white/10 bg-white/5 px-4 py-3">
      <div className="text-xs text-[#ecece8]/65">{label}</div>
      <div className="mt-0.5 flex items-baseline justify-between gap-2">
        <span className="font-semibold text-white">{symbol}</span>
        <span className={`font-semibold tabular-nums ${negative ? 'text-[#ff7a6c]' : 'text-[#c6f03a]'}`}>{value}</span>
      </div>
    </div>
  )
}

export function Overview() {
  const [selectedSymbols, setSelectedSymbols] = useState<string[]>([])

  const { data, isLoading, error } = useQuery({
    queryKey: ['market-overview'],
    queryFn: () => callApi<MarketOverview>('api_market.php', 'overview'),
  })

  if (isLoading) return <LoadingState label="Chargement de la vue d’ensemble…" />
  if (error) return <ErrorState message={(error as Error).message} />
  if (!data) return null

  const s = data.statistics

  function filterRows(rows: CompanyQuoteRow[]): CompanyQuoteRow[] {
    return selectedSymbols.length === 0 ? rows : rows.filter((r) => selectedSymbols.includes(r.symbol))
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="hero px-6 py-7 md:px-9 md:py-9">
        <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs font-semibold">
          <span aria-hidden="true" className="h-[7px] w-[7px] rounded-[2px] bg-[#c6f03a]" />
          Séance du {new Date(`${data.date}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
        </span>
        <h2 className="mt-4 text-3xl font-bold leading-tight tracking-tight text-white md:text-4xl">Vue d’ensemble du marché</h2>
        <p className="mt-2 max-w-xl text-[15px] text-[#ecece8]/75">
          {s.gainers_count} titres en hausse, {s.losers_count} en baisse et {s.unchanged_count} inchangés sur {s.total_companies} sociétés cotées.
        </p>
        <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
          {data.top_gainers[0] && <HeroStat label="Plus forte hausse" symbol={data.top_gainers[0].symbol} value={signedPercent(data.top_gainers[0].variation_percent)} />}
          {data.top_losers[0] && <HeroStat negative label="Plus forte baisse" symbol={data.top_losers[0].symbol} value={signedPercent(data.top_losers[0].variation_percent)} />}
          {data.volume_leaders[0] && <HeroStat label="Plus gros volume" symbol={data.volume_leaders[0].symbol} value={`${fmt(data.volume_leaders[0].volume, 0)} titres`} />}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Entreprises cotées" value={s.total_companies} />
        <StatTile label="Hausses" value={s.gainers_count} tone="positive" />
        <StatTile label="Baisses" value={s.losers_count} tone="negative" />
        <StatTile label="Inchangées" value={s.unchanged_count} />
        <StatTile label="Variation moyenne" value={`${fmt(s.avg_variation)}%`} />
        <StatTile label="Volume total" value={fmt(s.total_volume, 0)} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <TopList
          title="Plus fortes hausses (top 5)"
          rows={data.top_gainers}
          valueLabel=""
          valueOf={(r) => fmt(r.close_price)}
          selectedSymbols={selectedSymbols}
          onToggle={(symbol) => setSelectedSymbols((prev) => toggleSymbol(prev, symbol))}
        />
        <TopList
          title="Plus fortes baisses (top 5)"
          rows={data.top_losers}
          valueLabel=""
          valueOf={(r) => fmt(r.close_price)}
          selectedSymbols={selectedSymbols}
          onToggle={(symbol) => setSelectedSymbols((prev) => toggleSymbol(prev, symbol))}
        />
        <TopList
          title="Volumes les plus élevés (top 5)"
          rows={data.volume_leaders}
          valueLabel="vol."
          valueOf={(r) => fmt(r.volume, 0)}
          selectedSymbols={selectedSymbols}
          onToggle={(symbol) => setSelectedSymbols((prev) => toggleSymbol(prev, symbol))}
        />
      </div>

      <p className="text-xs text-gray-500 dark:text-gray-400">
        {selectedSymbols.length > 0
          ? `${selectedSymbols.length} entreprise(s) cochée(s) ci-dessus — l'analyse IA portera sur ce sous-ensemble (statistiques globales toujours incluses).`
          : "Coche des entreprises ci-dessus pour restreindre l'analyse IA à un sous-ensemble (par défaut : résumé de toute la séance)."}
        {selectedSymbols.length > 0 && (
          <button type="button" onClick={() => setSelectedSymbols([])} className="ml-2 text-gray-700 underline-offset-2 underline hover:text-black dark:text-gray-200">
            Tout décocher
          </button>
        )}
      </p>
      <ChartAiAnalysis
        chartType="market_summary"
        parameters={{ date: data.date, selected_symbols: [...selectedSymbols].sort() }}
        data={{
          ...data,
          top_gainers: filterRows(data.top_gainers),
          top_losers: filterRows(data.top_losers),
          volume_leaders: filterRows(data.volume_leaders),
        }}
      />
    </div>
  )
}
