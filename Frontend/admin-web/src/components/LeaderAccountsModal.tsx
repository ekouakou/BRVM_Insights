import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { LeaderCompany } from '../lib/sectorLeaders'
import { PeriodAccounts } from './PeriodAccounts'
import { ReportContent } from './ReportContent'
import { Button, Modal } from './ui'

/** Les comptes d'une société sans quitter le classement : points à retenir, ratios, et le rapport d'où ils viennent. */
export function LeaderAccountsModal({ company, onClose }: { company: LeaderCompany; onClose: () => void }) {
  const [reportId, setReportId] = useState<number | null>(null)
  const accounts = company.accounts
  if (!accounts) return null
  return (
    <Modal title={`${company.symbol} : comptes publiés`} onClose={onClose}>
      {reportId !== null ? (
        <div className="flex flex-col gap-4">
          <div><Button variant="secondary" onClick={() => setReportId(null)}>Revenir aux comptes</Button></div>
          <ReportContent reportId={reportId} />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <p className="text-sm text-ink-2">
            {company.name}{accounts.norm && `, comptes ${accounts.norm}`}.{' '}
            <Link to={`/company?symbol=${company.symbol}&tab=fondamentaux&vue=comparaison`} className="font-medium text-signal underline-offset-2 hover:underline">
              Voir ou corriger dans Fondamentaux
            </Link>
          </p>
          <PeriodAccounts title={`Exercice ${accounts.annual.label}`} period={accounts.annual} onOpen={setReportId} />
          {accounts.interim && (
            <PeriodAccounts title={`Depuis : ${accounts.interim.label}`} period={accounts.interim} onOpen={setReportId} note="Hors de la note : une partie d’année ne se compare pas à un exercice entier." />
          )}
        </div>
      )}
    </Modal>
  )
}
