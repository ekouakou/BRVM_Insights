import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import type { PortfolioNetPerformance } from '../lib/types'
import { pct, toneFor } from './company/dashboardFormat'
import { NumberField } from './NumberField'
import { QueryState } from './QueryState'
import { Card, StatTile } from './ui'

const fcfa = (n: number) => `${fmt(n, 0)} FCFA`

/** Ce que rapporteraient les positions achetées si elles étaient vendues au dernier cours, tout compris. */
export function PortfolioPerformanceCard() {
  const [feePercent, setFeePercent] = useState(1.2)
  const [taxPercent, setTaxPercent] = useState(0)
  const query = useQuery({
    queryKey: ['portfolio-team', 'performance', feePercent, taxPercent],
    queryFn: () =>
      callApi<PortfolioNetPerformance>('api_portfolio.php', 'performance', {
        fee_percent: feePercent,
        capital_gain_tax_percent: taxPercent,
      }),
  })
  const data = query.data

  return (
    <Card title="Performance nette de mes titres achetés">
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        Si tout était vendu au dernier cours : frais d'achat et de vente déduits, dividendes nets ajoutés depuis la date
        d'achat, impôt sur la plus-value éventuel retiré. Remplace les 1,2 % par le tarif de ta SGI. Après une division
        d'actions, saisis ta quantité et ton prix d'achat d'aujourd'hui, pas ceux d'avant la division.
      </p>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <NumberField label="Frais par ordre (%)" value={feePercent} onChange={setFeePercent} min={0} max={10} />
        <NumberField label="Impôt sur la plus-value (%)" value={taxPercent} onChange={setTaxPercent} min={0} max={50} className="w-48" />
      </div>
      <QueryState query={query} loadingLabel="Calcul de la performance…" />
      {data && data.positions.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Aucun titre « Acheté » avec une quantité et un prix : les titres simulés ne sont pas comptés.
        </p>
      )}
      {data && data.positions.length > 0 && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Gain net" value={fcfa(data.totals.net_gain)} tone={toneFor(data.totals.net_gain)} />
            <StatTile label="Performance nette" value={pct(data.totals.net_return_percent)} tone={toneFor(data.totals.net_return_percent)} />
            <StatTile label="Dividendes reçus" value={fcfa(data.totals.dividends)} />
            <StatTile label="Frais et impôt" value={fcfa(data.totals.fees + data.totals.tax)} />
          </div>
          {data.benchmark ? (
            <p className="mb-4 text-sm">
              Le même argent placé aux mêmes dates dans l'indice BRVM Composite Total Return (dividendes compris) aurait fait{' '}
              <strong>{pct(data.benchmark.index_return_percent)}</strong>, contre{' '}
              <strong>{pct(data.benchmark.portfolio_return_percent)}</strong> pour tes titres. L'indice ne paie pas de frais.
            </p>
          ) : (
            <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
              Comparaison avec l'indice impossible : date d'achat absente ou antérieure à l'historique de l'indice.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
                  <th className="pb-2 pr-3">Titre</th>
                  <th className="pb-2 pr-3">Achat</th>
                  <th className="pb-2 pr-3 text-right">Investi</th>
                  <th className="pb-2 pr-3 text-right">Dividendes</th>
                  <th className="pb-2 pr-3 text-right">Gain net</th>
                  <th className="pb-2 pr-3 text-right">Net</th>
                  <th className="pb-2 pr-3 text-right">Cours seul</th>
                  <th className="pb-2 pr-3 text-right">Indice</th>
                  <th className="pb-2 text-right">Cours d'équilibre</th>
                </tr>
              </thead>
              <tbody>
                {data.positions.map((p, i) => (
                  <tr key={i} className="border-t border-gray-100 dark:border-gray-800">
                    <td className="py-2 pr-3 font-medium" title={p.name}>{p.symbol}</td>
                    <td className="whitespace-nowrap py-2 pr-3">{p.purchase_date ?? 'Date inconnue'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmt(p.invested, 0)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmt(p.dividends, 0)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmt(p.net_gain, 0)}</td>
                    <td className={`py-2 pr-3 text-right font-medium tabular-nums ${p.net_return_percent > 0 ? 'text-emerald-600 dark:text-emerald-400' : p.net_return_percent < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{pct(p.net_return_percent)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{pct(p.price_return_percent)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{pct(p.index_return_percent)}</td>
                    <td className="py-2 text-right tabular-nums" title="Cours à partir duquel vendre ne fait rien perdre">{fmt(p.break_even_price, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  )
}
