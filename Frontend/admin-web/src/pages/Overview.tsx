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
      <div>
        <h2 className="text-xl font-semibold">Vue d’ensemble du marché</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">Séance du {data.date}</p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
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
