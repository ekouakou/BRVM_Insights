import { ExecutionFlowPanel } from '../../CompanyOrderBook'
import { InfoPanel } from '../../ui'
import type { TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Flux & pression » : titres réellement échangés, relevé par relevé. */
export function FlowTab({ companyId, startDate, endDate }: Pick<TabProps, 'companyId' | 'startDate' | 'endDate'>) {
  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>À quoi sert cet onglet.</strong> Le volume publié par la BRVM pendant la séance est un{' '}
          <strong>cumul</strong> : la différence entre deux relevés (~10 min) donne donc les actions{' '}
          <strong>réellement échangées</strong> dans l'intervalle — des faits, pas des suppositions. Le sens
          (acheteurs ou vendeurs à l'initiative) est en revanche <strong>estimé 🟧</strong> par la direction du
          prix (tick rule) : un prix qui monte pendant l'intervalle suggère une initiative acheteuse, un prix
          qui baisse une initiative vendeuse. Le carnet d'ordres en continu n'est pas public à la BRVM — cet
          onglet montre ce qui est observable (les exécutions), l'onglet « Carnet &amp; liquidité » montre la
          photographie de fin de séance publiée au Bulletin Officiel. La période vient du sélecteur de dates en
          haut de page ; le créneau horaire se règle ci-dessous.
        </p>
      </InfoPanel>
      <ExecutionFlowPanel companyId={companyId} startDate={startDate} endDate={endDate} />
    </div>
  )
}
