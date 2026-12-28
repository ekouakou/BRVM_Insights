import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import { fmt } from '../lib/format'
import type { CompanySectorFactorsData, SectorFactor } from '../lib/types'
import { pct } from './company/dashboardFormat'
import { FactorChart, FactorRole, NewsLink, NewsList, ObservedLink, PressureBadge } from './MarketFactorParts'
import { QueryState } from './QueryState'
import { Card, Table } from './ui'

function frDate(iso: string | null) {
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'
}

/** Niveau actuel d'un facteur, avec sa date : un prix du mois dernier ne se lit pas comme un cours du jour. */
function level(f: SectorFactor) {
  if (f.last_value === null) return '—'
  const when = f.frequency === 'decision' ? `depuis le ${frDate(f.last_date)}` : f.frequency === 'mensuel' ? `moyenne de ${f.last_date?.slice(5, 7)}/${f.last_date?.slice(0, 4)}` : `le ${frDate(f.last_date)}`
  return `${fmt(f.last_value)} ${f.unit} (${when})`
}

/** Mouvement récent, dans l'unité qui compte : points pour un taux, FCFA pour une matière première. */
function movement(f: SectorFactor) {
  if (f.frequency === 'decision') {
    if (f.change_3m_points === null) return 'Mouvement récent inconnu'
    if (f.change_3m_points === 0) return 'Inchangé depuis 3 mois'
    return `${f.change_3m_points > 0 ? '+' : ''}${fmt(f.change_3m_points)} point en 3 mois`
  }
  const inXof = f.category === 'matiere_premiere'
  return `${pct(inXof ? f.change_3m_xof_percent : f.change_3m_percent, 1)} en 3 mois, ${pct(inXof ? f.change_12m_xof_percent : f.change_12m_percent, 1)} en 12 mois${inXof ? ' (en FCFA)' : ''}`
}

/**
 * Facteurs de marché du secteur d'activité d'une société : ce qui pèse sur
 * tout son métier, ce qui pèse sur ses concurrentes cotées, et la presse du secteur.
 */
export function CompanySectorFactors({ companyId }: { companyId: number }) {
  const query = useQuery({
    queryKey: ['company-sector-factors', companyId],
    queryFn: () => callApi<CompanySectorFactorsData>('api_market_factors.php', 'sector', { company_id: companyId }),
  })
  const [selectedCode, setSelectedCode] = useState<string | null>(null)
  const data = query.data
  if (!data) return <QueryState query={query} title="Facteurs du secteur" />

  if (!data.sector) {
    return (
      <Card title="Facteurs du secteur d'activité">
        <p className="text-sm text-gray-500 dark:text-gray-400">Cette société n'est rangée dans aucun secteur : aucun facteur de secteur à afficher.</p>
      </Card>
    )
  }

  const charted = data.factors.filter((f) => f.series.length > 1)
  const selected = charted.find((f) => f.code === selectedCode) ?? charted[0] ?? null
  const peerExposures = data.exposures.filter((e) => e.company_id !== companyId)
  const others = data.peers.filter((p) => p.company_id !== companyId)

  return (
    <>
      <Card title={`Ce qui pèse sur le secteur ${data.sector.name}`}>
        {data.factors.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Aucun facteur enregistré pour ce secteur.</p>
        ) : (
          <>
            <Table headers={['Facteur', 'Touche le secteur par', 'Niveau', 'Mouvement récent', 'Effet sur le secteur', 'Presse']}>
              {data.factors.map((f) => (
                <tr key={f.code} className="align-top">
                  <td className="px-3 py-2">
                    {f.series.length > 1 ? (
                      <button type="button" className="text-left font-medium underline-offset-2 hover:underline" aria-pressed={selected?.code === f.code} onClick={() => setSelectedCode(f.code)}>
                        {f.name}
                      </button>
                    ) : (
                      <span className="font-medium">{f.name}</span>
                    )}
                    <span className="mt-1 block max-w-xl text-xs text-gray-600 dark:text-gray-300">{f.rationale}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2"><FactorRole role={f.role} /></td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{level(f)}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{movement(f)}</td>
                  <td className="px-3 py-2"><PressureBadge pressure={f.pressure} /></td>
                  <td className="px-3 py-2"><NewsLink filter="factor" value={f.code} count={f.news_count} /></td>
                </tr>
              ))}
            </Table>
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              « Vent porteur » ou « vent contraire » compare le mouvement des trois derniers mois au sens attendu pour le secteur ;
              « à surveiller » signale un mouvement dont l'effet dépend de la société. Clique sur un facteur pour voir sa courbe ;
              toutes les statistiques sont sur l'écran <Link to="/market-factors?tab=historique" className="underline">Facteurs de marché</Link>.
            </p>
          </>
        )}
      </Card>

      {selected && <FactorChart factor={selected} />}

      <Card title={`Autres sociétés cotées du secteur ${data.sector.name}`}>
        {others.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Aucune autre société cotée dans ce secteur.</p>
        ) : (
          <>
            <p className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {others.map((p) => (
                <Link key={p.company_id} to={`/company?symbol=${p.symbol}&tab=facteurs`} className="underline underline-offset-2" title={p.name}>
                  {p.symbol}
                </Link>
              ))}
            </p>
            {peerExposures.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Aucune de ces sociétés n'a de matière première suivie en propre : elles subissent surtout les facteurs du secteur ci-dessus.</p>
            ) : (
              <Table headers={['Société', 'Facteur propre', 'Par', 'En 3 mois (FCFA)', 'Pression', 'Observé sur le cours']}>
                {peerExposures.map((e) => (
                  <tr key={`${e.company_id}-${e.factor_code}`}>
                    <td className="px-3 py-2">
                      <Link to={`/company?symbol=${e.symbol}&tab=facteurs`} className="font-medium underline-offset-2 hover:underline" title={e.company_name}>{e.symbol}</Link>
                    </td>
                    <td className="px-3 py-2" title={e.rationale}>{e.factor_name}</td>
                    <td className="whitespace-nowrap px-3 py-2"><FactorRole role={e.role} /></td>
                    <td className="px-3 py-2 tabular-nums">{pct(e.change_3m_percent, 1)}</td>
                    <td className="px-3 py-2"><PressureBadge pressure={e.pressure} /></td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-300"><ObservedLink exposure={e} /></td>
                  </tr>
                ))}
              </Table>
            )}
          </>
        )}
      </Card>

      <Card title={`Presse du secteur ${data.sector.name}`}>
        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">Articles sur une société du secteur ou sur l'un de ses facteurs, les plus récents d'abord.</p>
        <NewsList items={data.news} emptyLabel="Aucun article relevé pour ce secteur." />
      </Card>
    </>
  )
}
