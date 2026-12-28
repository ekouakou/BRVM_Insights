import { CompanyAnnouncements } from '../../CompanyAnnouncements'
import { InfoPanel } from '../../ui'
import type { TabProps } from '../hooks/useCompanyDashboard'

/** Onglet « Annonces BRVM ». */
export function AnnouncementsTab({ companyId }: Pick<TabProps, 'companyId'>) {
  return (
    <div className="flex flex-col gap-4">
      <InfoPanel>
        <p>
          <strong>À quoi sert cet onglet.</strong> La BRVM publie les annonces officielles des émetteurs —
          convocations d'assemblées générales, projets de résolution, notations financières, avis de paiement
          de dividendes, communiqués, changements de dirigeants, franchissements de seuil — ainsi que les
          avis du marché et des publications économiques. Cet onglet les découvre automatiquement depuis
          brvm.org, télécharge les PDF, en extrait le texte, peut les <strong>convertir en markdown</strong>
          {' '}propre et les <strong>analyser par IA</strong> (résumé, points clés, dates et montants,
          intérêt pour l'investisseur) — exactement le même pipeline que les rapports financiers et les
          bulletins de cote. Le rattachement à l'entreprise se fait automatiquement depuis la colonne
          « Société » du site (badge « approx. » quand le rapprochement n'est pas certain).
        </p>
        <p>
          <strong>Dividendes et AG peuvent aussi apparaître dans « Opérations sur titres »</strong> (extraits des
          Bulletins Officiels de la Cote) et dans « Événements » (journal libre) — 3 pipelines d'extraction
          indépendants, qui peuvent afficher une date ou un montant légèrement différent pour le même événement.
          En cas d'écart, privilégier l'annonce officielle ci-dessous.
        </p>
      </InfoPanel>
      <CompanyAnnouncements companyId={companyId} />
    </div>
  )
}
