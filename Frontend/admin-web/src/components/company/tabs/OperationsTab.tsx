import { Link } from 'react-router-dom'
import { fmt } from '../../../lib/format'
import { ChartAiAnalysis } from '../../ChartAiAnalysis'
import { DividendForecastCard } from '../../DividendForecastCard'
import { Card, ErrorState, InfoPanel, LoadingState } from '../../ui'
import { ACTION_TYPE_LABELS, actionTypeBadgeClass } from '../dashboardFormat'
import type { CompanyDashboardData, TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Opérations sur titres ». */
export function OperationsTab({ companyId, selectedCompany, global }: TabProps & Pick<CompanyDashboardData, 'global'>) {
  const { corporateActionsQuery, corporateActions } = global

  return (
    <div className="flex flex-col gap-4">
      <DividendForecastCard companyId={companyId} symbol={selectedCompany.symbol} />
      <InfoPanel>
        <p>
          Dividendes, augmentations de capital, admissions et assemblées générales concernant cette
          entreprise, extraits par IA des Bulletins Officiels de la Cote déjà traités. Ce calendrier ne
          contient que ce qui a été identifié dans les bulletins déjà extraits — l'absence d'une opération ne
          signifie pas qu'elle n'existe pas, voir la page complète pour extraire les bulletins en attente.
        </p>
        <p>
          Les dividendes et AG peuvent aussi apparaître dans « Annonces BRVM » (annonces officielles scrapées sur
          brvm.org) et dans « Événements » (journal libre) — 3 pipelines d'extraction indépendants, qui peuvent
          afficher une date ou un montant légèrement différent pour le même événement.
        </p>
      </InfoPanel>

      {corporateActionsQuery.isLoading && <LoadingState />}
      {corporateActionsQuery.error && <ErrorState message={(corporateActionsQuery.error as Error).message} />}

      {corporateActionsQuery.data && corporateActions.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Aucune opération sur titres (dividende, augmentation de capital, admission, AG) identifiée pour cette entreprise.
        </p>
      )}

      {corporateActions.length > 0 && (
        <Card>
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
                {corporateActions.map((a) => (
                  <tr key={a.id} className="border-t border-gray-100 align-top dark:border-gray-800">
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{a.event_date ?? '—'}</td>
                    <td className="py-2 pr-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${actionTypeBadgeClass(a.action_type)}`}>
                        {ACTION_TYPE_LABELS[a.action_type] ?? a.action_type}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {a.amount !== null ? `${fmt(a.amount)} ${a.currency}` : '—'}
                    </td>
                    <td className="py-2 pr-3 max-w-md text-gray-600 dark:text-gray-300">{a.description ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ChartAiAnalysis chartType="corporate_actions" parameters={{ company_id: companyId }} data={corporateActions} />
        </Card>
      )}

      <Link to="/corporate-actions" className="text-sm text-gray-700 underline-offset-2 hover:underline dark:text-gray-200">
        Voir le calendrier complet des opérations sur titres →
      </Link>
    </div>
  )
}
