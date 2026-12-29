import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/apiClient'
import { nf } from '../lib/format'
import type { DividendForecast, DividendForecastResult } from '../lib/types'
import { Card, ErrorState, LoadingState, StatTile, Table } from './ui'

function frDate(iso: string | null | undefined) {
  if (!iso) return '—'
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

function frShort(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

const fmtF = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${nf.format(Math.round(v))} F`)

function statusBadge(status: DividendForecast['status']) {
  const base = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium'
  switch (status) {
    case 'annonce':
      return <span className={`${base} bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300`}>Annoncé</span>
    case 'attendu_bientot':
      return <span className={`${base} bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300`}>Attendu bientôt</span>
    case 'en_retard':
      return <span className={`${base} bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300`}>En retard</span>
    default:
      return <span className={`${base} bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300`}>À venir</span>
  }
}

function confidenceLabel(f: DividendForecast) {
  if (f.confidence === 'regulier') {
    return `Régulier (${f.years_count} ans, ±${Math.round(f.spread_days / 2)} j)`
  }
  if (f.confidence === 'modere') {
    return `Modéré (${f.years_count} ans, écart ${f.spread_days} j)`
  }
  return '1 seul historique'
}

/**
 * Calendrier prévisionnel de paiement de dividende basé sur l'historique
 * (jour médian des versements passés). En mode fiche entreprise (companyId > 0),
 * affiche le détail de la société ; sans companyId, affiche le calendrier du marché.
 */
export function DividendForecastCard({ companyId, symbol }: { companyId?: number; symbol?: string }) {
  const query = useQuery({
    queryKey: ['dividend-forecast-calendar', companyId ?? 0],
    queryFn: () =>
      callApi<DividendForecastResult>('api_dividends.php', 'forecast_calendar', companyId ? { company_id: companyId } : {}),
  })

  if (query.isLoading) return <LoadingState label="Calcul du calendrier prévisionnel des dividendes…" />
  if (query.error) return <ErrorState message={(query.error as Error).message} />
  if (!query.data) return null

  const { forecasts, coverage } = query.data

  if (companyId) {
    const f = forecasts[0]
    return (
      <Card title={`Calendrier prévisionnel des dividendes — ${symbol ?? ''}`}>
        {!f ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Aucun dividende historique trouvé pour cette entreprise dans les {coverage.bulletins_processed} bulletins
            traités. Impossible d'estimer une date de paiement pour l'instant.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Estimation basée sur la date médiane des {f.payments_count} versement(s) historique(s) connu(s)
              {f.status === 'annonce' ? ' (un versement à venir est déjà annoncé dans les bulletins).' : '.'}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile
                label={f.status === 'annonce' ? 'Prochain paiement annoncé' : 'Prochain paiement estimé'}
                value={frDate(f.estimated_date)}
                tooltip={`Fenêtre historique : ${frShort(f.window_start)} → ${frShort(f.window_end)}`}
              />
              <StatTile
                label="Montant de référence"
                value={fmtF(f.announced_amount ?? f.last_amount)}
                tooltip={`Moyenne historique : ${fmtF(f.avg_amount)}`}
              />
              <StatTile
                label="Rendement estimé"
                value={f.estimated_yield_percent !== null ? `${f.estimated_yield_percent}%` : '—'}
                tone={f.estimated_yield_percent !== null && f.estimated_yield_percent >= 5 ? 'positive' : 'default'}
              />
              <StatTile label="Régularité" value={confidenceLabel(f)} />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600 dark:text-gray-300">
              <span>Statut :</span>
              {statusBadge(f.status)}
              {f.status !== 'annonce' && (
                <span>
                  Fenêtre habituelle : <strong>{frDate(f.window_start)}</strong> → <strong>{frDate(f.window_end)}</strong>
                </span>
              )}
              <span>· Dernier versement : {frDate(f.last_date)} ({fmtF(f.last_amount)})</span>
            </div>

            {f.history.length > 0 && (
              <Table headers={['Date de paiement', 'Montant net / action', 'Note']}>
                {f.history.map((h) => (
                  <tr key={`${h.event_date}-${h.amount}`}>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{frDate(h.event_date)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">{fmtF(h.amount)}</td>
                    <td className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">{h.description ?? '—'}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        )}
      </Card>
    )
  }

  return (
    <Card title={`Calendrier prévisionnel des dividendes (${forecasts.length} sociétés)`}>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        Dates estimées à partir de la médiane des versements historiques de chaque société (couverture : {coverage.bulletins_processed} bulletins).
        Les versements déjà annoncés dans les bulletins sont marqués « Annoncé ».
      </p>
      {forecasts.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Aucun dividende historique disponible.</p>
      ) : (
        <div className="max-h-[32rem] overflow-y-auto">
          <Table headers={['Société', 'Paiement estimé', 'Fenêtre', 'Statut', 'Dernier montant', 'Rdt est.', 'Régularité']}>
            {forecasts.map((f) => (
              <tr key={f.company_id}>
                <td className="px-3 py-2">
                  <Link to={`/company?symbol=${f.symbol}&tab=operations`} className="font-medium underline-offset-2 hover:underline" title={f.name}>
                    {f.symbol}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">
                  {f.status === 'annonce' ? frDate(f.estimated_date) : `~${frDate(f.estimated_date)}`}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                  {f.status === 'annonce' ? 'Date confirmée' : `${frShort(f.window_start)} → ${frShort(f.window_end)}`}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{statusBadge(f.status)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtF(f.announced_amount ?? f.last_amount)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                  {f.estimated_yield_percent !== null ? `${f.estimated_yield_percent}%` : '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-gray-500 dark:text-gray-400">{confidenceLabel(f)}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </Card>
  )
}
