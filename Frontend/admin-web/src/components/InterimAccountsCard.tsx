import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callApi } from '../lib/apiClient'
import { ACCOUNT_LINES_ENDPOINT, formatChange, formatValue, safeHistory, shortReportTitle, type AccountHistory } from '../lib/accountLines'
import { withRatios } from '../lib/accountRatios'
import { interimAccounts, type AccountRow } from '../lib/leaderAccounts'
import { ReportContent } from './ReportContent'
import { Card, Modal } from './ui'

/** Montants et marge nette seulement : les autres ratios n'ont pas de sens sur une partie d'année. */
const shown = (row: AccountRow) => row.kind === 'montant' || row.label === 'Marge nette (%)'

/**
 * Les trimestres et semestres parus depuis le dernier exercice, visibles dès
 * l'ouverture de l'onglet « Fondamentaux » : la vue « Synthèse » ne montre que
 * les rapports analysés, et la comparaison s'ouvre sur l'année entière.
 */
export function InterimAccountsCard({ companyId }: { companyId: number }) {
  const [reportId, setReportId] = useState<number | null>(null)
  // Même clé que la vue « Comparaison N / N-1 » : un chiffre corrigé là-bas l'est ici aussi.
  const query = useQuery({
    queryKey: ['account-lines', companyId],
    queryFn: () => callApi<AccountHistory>(ACCOUNT_LINES_ENDPOINT, 'history', { company_id: companyId }),
  })
  const accounts = useMemo(() => interimAccounts(withRatios(safeHistory(query.data))), [query.data])
  if (!accounts) return null
  const { annual, norm, periods } = accounts
  if (periods.length === 0) {
    return (
      <Card>
        <p className="text-sm text-ink-2">Aucun résultat plus récent que l’exercice {annual} dans l’application : aucun trimestre ni semestre publié depuis n’y est enregistré.</p>
      </Card>
    )
  }
  const labels = [...new Set(periods.flatMap((p) => p.rows.filter(shown).map((row) => row.label)))]

  return (
    <Card title={`Publié depuis l’exercice ${annual}${norm && ` (comptes ${norm})`}`}>
      <p className="mb-3 text-xs text-ink-3">Chiffres cumulés depuis le 1er janvier. L’évolution compare avec la même période un an plus tôt.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead>
            <tr className="border-b border-line align-bottom text-xs text-ink-3">
              <th className="py-2 pr-3 text-left font-medium">Ligne</th>
              {periods.map((p) => (
                <th key={p.end} className="px-2 py-2 font-medium">
                  <span className="block text-[13px] text-ink">{p.label[0].toUpperCase() + p.label.slice(1)}</span>
                  {p.report && (
                    <button type="button" title={`Consulter : ${p.report.title}`} onClick={() => setReportId(p.report!.id)} className="ml-auto block max-w-56 text-right text-signal underline-offset-2 hover:underline">
                      {shortReportTitle(p.report.title)}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {labels.map((label) => (
              <tr key={label}>
                <th scope="row" className="py-1.5 pr-3 text-left font-normal">{label}</th>
                {periods.map((p) => {
                  const row = p.rows.find((r) => r.label === label && shown(r))
                  return (
                    <td key={p.end} className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                      {row ? (
                        <>
                          <span className="font-semibold">{formatValue(row.kind, row.current)}</span>{' '}
                          <span className={`text-xs ${row.trend === 'bon' ? 'text-emerald-600 dark:text-emerald-400' : row.trend === 'vigilance' ? 'text-red-600 dark:text-red-400' : 'text-ink-3'}`}>{formatChange(row.kind, row.change)}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {reportId !== null && (
        <Modal title="Rapport" onClose={() => setReportId(null)}>
          <ReportContent reportId={reportId} />
        </Modal>
      )}
    </Card>
  )
}
