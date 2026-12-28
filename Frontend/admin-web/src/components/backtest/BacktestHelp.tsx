import type { ReactNode } from 'react'
import { InfoPanel } from '../ui'

export function BacktestHelp({ children }: { children?: ReactNode }) {
  return (
    <InfoPanel>
      <p>
        <strong>À quoi sert cet écran.</strong> Répond à la question « si j'avais suivi mécaniquement cette règle
        depuis le début de la période, qu'est-ce que ça aurait donné, comparé à si j'avais simplement acheté et
        gardé le titre ? ». C'est une synthèse purement mécanique d'une règle simple sur des données passées —{' '}
        <strong>pas un conseil en investissement</strong>, et une performance passée ne garantit jamais une
        performance future.
      </p>
      <p>
        <strong>Conditions d'exécution.</strong> Le signal est connu à la clôture : l'ordre part à la séance
        suivante, au cours d'ouverture. Les frais sont comptés à l'achat et à la vente. Un ordre attend quand le
        titre ne s'échange pas, ou quand il est bloqué à sa limite de ±7,5 % du mauvais côté. Il n'absorbe que la
        part du volume du jour que tu indiques. Les dividendes nets sont ajoutés tant que le titre est détenu.
        « Acheter et garder » subit exactement les mêmes conditions (sans frais de revente à la fin).
      </p>
      <p>
        <strong>Frais.</strong> 1,2 % par ordre est une hypothèse : remplace-la par le tarif de ta SGI.
      </p>
      {children}
      <p>
        <strong>Règle « Signal composite ».</strong> Entre en position quand le score composite du jour (même
        calcul que l'écran Signaux techniques) atteint le seuil d'achat choisi, sort quand
        il retombe au seuil de vente ou en-dessous.
      </p>
      <p>
        <strong>Règle « Golden/death cross ».</strong> Entre en position au croisement haussier de la paire de
        moyennes mobiles choisie (la rapide passe au-dessus de la lente), sort au croisement baissier (l'inverse)
        — même détection que les points colorés déjà affichés sur le graphe de cours du Tableau de bord entreprise.
      </p>
      <p>
        <strong>Courbe et tableau.</strong> La courbe d'équity part de 100 au premier jour simulé pour les deux
        approches (stratégie et acheter-garder), ce qui permet de comparer directement leur performance relative.
        Le tableau des opérations liste chaque position ouverte puis fermée, avec son rendement individuel.
      </p>
    </InfoPanel>
  )
}
