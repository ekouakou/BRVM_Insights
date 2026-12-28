/**
 * Guides d'étude par type d'entreprise. Un guide est rattaché à une
 * étiquette du catalogue par son code (table company_tags, migration 045).
 * Contenu fixe, rédigé pour un investisseur à la BRVM : il dit quoi regarder,
 * dans quel ordre, et où l'on se trompe le plus souvent.
 */

export interface GuideIndicator {
  label: string
  /** Fiche du dictionnaire (src/lib/glossary.ts) qui explique l'indicateur. */
  glossaryId?: string
  /** Ce qu'on en attend pour ce type de société. */
  hint: string
}

export interface StudyGuide {
  /** L'idée en deux phrases : ce qui fait gagner ou perdre de l'argent sur ce type de valeur. */
  essence: string
  /** À quoi on reconnaît une société de ce type. */
  recognize: string[]
  /** Les questions à se poser, dans l'ordre. */
  study: string[]
  indicators: GuideIndicator[]
  /** Quand s'y intéresser. */
  buy: string[]
  /** Quand s'en méfier ou alléger. */
  sell: string[]
  traps: string[]
  /** Ce qui est propre à la BRVM. */
  brvm: string
}

export const TAG_FAMILIES = [
  { id: 'profil', label: 'Profil économique', intro: 'Comment les bénéfices se comportent dans le temps : c’est ce qui décide de la méthode d’étude.' },
  { id: 'metier', label: 'Métier', intro: 'Ce que le métier impose de regarder en plus.' },
  { id: 'bourse', label: 'Comportement en bourse', intro: 'Ce qui tient au titre lui-même, pas à l’entreprise.' },
  { id: 'perso', label: 'Mes étiquettes', intro: 'Tes propres classements. Ils n’ont pas de guide d’étude.' },
] as const

export type TagFamilyId = (typeof TAG_FAMILIES)[number]['id']

export const STUDY_GUIDES: Record<string, StudyGuide> = {
  cyclique: {
    essence:
      'Les bénéfices d’une cyclique suivent un cycle qu’elle ne maîtrise pas : cours d’une matière première, conjoncture, commandes du BTP. On gagne en achetant quand tout va mal et que le cycle se retourne, pas quand les résultats sont au plus haut.',
    recognize: [
      'Des bénéfices qui doublent une année et fondent la suivante, sans que la société ait changé.',
      'Un chiffre d’affaires qui dépend d’un prix mondial ou du niveau d’activité du pays.',
      'Un dividende irrégulier, généreux en haut de cycle et coupé en bas.',
    ],
    study: [
      'Quel est le moteur du cycle (caoutchouc, huile de palme, coton, fret, ciment) et où en est-il : en haut, en bas, en train de tourner ?',
      'Que gagne la société sur un cycle entier ? Fais la moyenne des bénéfices sur 5 à 7 ans, pas seulement la dernière année.',
      'Tient-elle le bas de cycle ? Regarde la dette et la trésorerie de la dernière mauvaise année.',
      'Ses coûts sont-ils fixes (plantations, usines) ? Plus ils le sont, plus le bénéfice amplifie les variations de prix.',
      'Le cours de l’action a-t-il déjà anticipé le retournement ?',
    ],
    indicators: [
      { label: 'PER', glossaryId: 'per', hint: 'À lire à l’envers : un PER très bas signale souvent un sommet de cycle, un PER très élevé ou absent un creux.' },
      { label: 'Bénéfice normalisé', glossaryId: 'benefice-normalise', hint: 'La moyenne de plusieurs années est la seule base de valorisation sérieuse.' },
      { label: 'Cours / actif net', glossaryId: 'pb', hint: 'Plus fiable que le PER en bas de cycle : sous 1, le marché n’y croit plus.' },
      { label: 'Endettement net', glossaryId: 'endettement', hint: 'Faible, sinon le creux peut être fatal.' },
      { label: 'Cours des matières premières', glossaryId: 'matieres-premieres', hint: 'Il bouge avant les résultats : c’est ton signal avancé.' },
      { label: 'Baisse maximale', glossaryId: 'drawdown', hint: 'Des chutes de 40 à 60 % sont normales : dimensionne ta position en conséquence.' },
    ],
    buy: [
      'Le prix de la matière a beaucoup baissé et commence à se stabiliser ou à remonter.',
      'Les résultats sont mauvais, le dividende vient d’être coupé, plus personne n’en veut.',
      'Le bilan montre que la société passera le creux sans augmenter son capital.',
    ],
    sell: [
      'Bénéfices records, PER très bas, presse enthousiaste : c’est le haut du cycle.',
      'Le prix de la matière se retourne à la baisse alors que le cours de l’action n’a pas encore réagi.',
      'La société lance de gros investissements au sommet du cycle.',
    ],
    traps: [
      'Acheter parce que le PER est bas. Sur une cyclique, c’est le signe que les bénéfices sont à leur maximum.',
      'Prolonger la meilleure année comme si elle était normale.',
      'Compter sur le dividende de l’an dernier.',
    ],
    brvm: 'À la BRVM, les cycliques sont surtout les agro-industries (caoutchouc, huile de palme, sucre, coton), le transport et la logistique portuaire, et les industriels liés au BTP. Leurs résultats arrivent avec plusieurs mois de retard sur les prix mondiaux : l’écran Facteurs de marché te donne ce temps d’avance.',
  },

  defensive: {
    essence:
      'Une défensive vend ce dont on ne se passe pas : ses résultats bougent peu, en bonne comme en mauvaise année. On la détient pour la régularité, et le risque principal est de la payer trop cher.',
    recognize: [
      'Des ventes et des marges stables d’une année à l’autre.',
      'Un dividende versé chaque année, rarement réduit.',
      'Un cours qui baisse moins que le marché pendant les corrections.',
    ],
    study: [
      'La demande est-elle vraiment captive (télécoms, eau, électricité, produits de base) ou seulement habituelle ?',
      'La marge tient-elle quand les coûts montent ? Peut-elle répercuter la hausse sur ses prix ?',
      'Le dividende est-il couvert par le bénéfice et par la trésorerie dégagée ?',
      'Qu’est-ce qui pourrait casser la régularité : un nouveau concurrent, une taxe, un changement de règles ?',
      'Combien paies-tu cette tranquillité, par rapport à l’historique de la société ?',
    ],
    indicators: [
      { label: 'Rendement du dividende', glossaryId: 'rendement', hint: 'À comparer aux obligations d’État : il doit offrir un supplément ou de la croissance.' },
      { label: 'Taux de distribution', glossaryId: 'taux-distribution', hint: 'Sous 80 %, pour garder une marge de sécurité.' },
      { label: 'PER', glossaryId: 'per', hint: 'À comparer à son propre historique : une défensive trop chère rapporte peu pendant des années.' },
      { label: 'Marge d’exploitation', glossaryId: 'marge-exploitation', hint: 'Stable : c’est sa signature. Une érosion lente est le premier signal d’alerte.' },
      { label: 'Bêta', glossaryId: 'beta', hint: 'Inférieur à 1 : elle amortit les mouvements du marché.' },
      { label: 'Flux de trésorerie disponible', glossaryId: 'flux-tresorerie-disponible', hint: 'Régulier et supérieur au dividende versé.' },
    ],
    buy: [
      'Pendant une correction générale du marché, quand elle baisse avec le reste sans raison propre.',
      'Quand son rendement repasse nettement au-dessus de sa moyenne historique.',
    ],
    sell: [
      'La marge recule plusieurs années de suite : la régularité n’est plus là.',
      'Le PER dépasse largement sa moyenne historique sans accélération de la croissance.',
      'Le dividende n’est maintenu qu’en puisant dans les réserves.',
    ],
    traps: [
      'Croire que « sûr » veut dire « à n’importe quel prix ».',
      'Ignorer le risque réglementaire : une décision de l’État peut changer les marges du jour au lendemain.',
      'Confondre stabilité du cours et stabilité de l’activité sur un titre qui s’échange peu.',
    ],
    brvm: 'À la BRVM, ce sont surtout les télécoms, les services publics d’eau et d’électricité et quelques groupes de produits de grande consommation. Elles pèsent lourd dans les indices : leur cours influence la BRVM Composite autant qu’il la suit.',
  },

  croissance: {
    essence:
      'Une valeur de croissance vaut par ce qu’elle gagnera demain. On accepte de la payer cher tant que la croissance continue ; le jour où elle ralentit, le cours corrige deux fois : sur les bénéfices et sur le prix qu’on leur accordait.',
    recognize: [
      'Chiffre d’affaires et bénéfices en hausse de plus de 10 à 15 % par an, plusieurs années de suite.',
      'Une part importante des bénéfices réinvestie plutôt que distribuée.',
      'Un PER supérieur à celui de son secteur.',
    ],
    study: [
      'D’où vient la croissance : plus de clients, des prix plus élevés, de nouveaux pays, des acquisitions ? La première source est la plus solide.',
      'Combien de temps peut-elle durer ? Quelle part du marché reste à conquérir ?',
      'La croissance se fait-elle avec une marge qui tient, ou en sacrifiant la rentabilité ?',
      'Est-elle financée par les bénéfices, ou par de la dette et des augmentations de capital ?',
      'Quel taux de croissance le cours actuel suppose-t-il, et est-il crédible ?',
    ],
    indicators: [
      { label: 'Croissance annuelle moyenne', glossaryId: 'cagr', hint: 'Sur 3 à 5 ans, pour le chiffre d’affaires et pour le bénéfice : les deux doivent avancer ensemble.' },
      { label: 'PEG', glossaryId: 'peg', hint: 'Sous 1 : la croissance est bon marché. Au-dessus de 2 : elle est déjà payée.' },
      { label: 'ROE', glossaryId: 'roe', hint: 'Élevé et stable : chaque franc réinvesti rapporte.' },
      { label: 'Rentabilité des capitaux investis', glossaryId: 'roic', hint: 'Supérieure au coût de l’argent, sinon la croissance détruit de la valeur.' },
      { label: 'Marge nette', glossaryId: 'marge-nette', hint: 'Stable ou en hausse pendant que les ventes montent.' },
      { label: 'Endettement net', glossaryId: 'endettement', hint: 'Modéré : une croissance à crédit est fragile.' },
    ],
    buy: [
      'La croissance des ventes se confirme et la marge s’améliore en même temps.',
      'Une déception passagère fait baisser le cours sans remettre en cause le moteur.',
    ],
    sell: [
      'Deux publications de suite montrent un ralentissement.',
      'La croissance ne tient plus que par des acquisitions ou de la dette.',
      'Le PER suppose une croissance que la société n’a jamais atteinte.',
    ],
    traps: [
      'Prolonger indéfiniment une croissance exceptionnelle.',
      'Regarder les ventes et oublier le bénéfice par action, dilué par les augmentations de capital.',
      'Payer n’importe quel prix sous prétexte que « c’est une belle société ».',
    ],
    brvm: 'La vraie croissance est rare à la BRVM : on la trouve dans la banque de détail, les services numériques et financiers des opérateurs télécoms, et quelques sociétés qui s’étendent dans la sous-région. Vérifie que la croissance est celle de la société cotée, et non celle du groupe auquel elle appartient.',
  },

  rendement: {
    essence:
      'On achète une valeur de rendement pour le dividende qu’elle verse chaque année. Tout repose sur une question : ce dividende peut-il être maintenu ?',
    recognize: [
      'Un rendement supérieur à la moyenne du marché.',
      'Un dividende versé sans interruption depuis de nombreuses années.',
      'Une part élevée du bénéfice distribuée.',
    ],
    study: [
      'Depuis combien d’années le dividende est-il versé, et a-t-il déjà été réduit ?',
      'Est-il couvert par le bénéfice ? Et par la trésorerie réellement dégagée ?',
      'Le bénéfice qui le finance vient-il du métier, ou d’éléments exceptionnels et de dividendes de filiales ?',
      'La société a-t-elle des investissements ou des dettes à rembourser qui passeront avant l’actionnaire ?',
      'Le rendement est-il élevé parce que le dividende est généreux, ou parce que le cours a chuté ?',
    ],
    indicators: [
      { label: 'Rendement du dividende', glossaryId: 'rendement', hint: 'Net d’impôt. Au-dessus de 10 à 12 %, cherche pourquoi le marché n’y croit pas.' },
      { label: 'Taux de distribution', glossaryId: 'taux-distribution', hint: 'Entre 40 et 80 %. Au-dessus de 100 %, le dividende n’est pas tenable.' },
      { label: 'Couverture du dividende', glossaryId: 'couverture-dividende', hint: 'Au-dessus de 1,5.' },
      { label: 'Flux de trésorerie disponible', glossaryId: 'flux-tresorerie-disponible', hint: 'Supérieur au dividende total versé.' },
      { label: 'Rendement total', glossaryId: 'rendement-total', hint: 'Dividendes plus variation du cours : la seule mesure honnête de ce qu’elle t’a rapporté.' },
      { label: 'Obligation d’État', glossaryId: 'obligation-etat', hint: 'Le point de comparaison : le dividende doit offrir un supplément pour le risque.' },
    ],
    buy: [
      'Le rendement est au-dessus de sa moyenne historique alors que le bénéfice est stable.',
      'Bien avant la date de détachement, pas la veille.',
    ],
    sell: [
      'Le dividende dépasse le bénéfice deux années de suite.',
      'La société s’endette pour le verser.',
      'Le cours a tellement monté que le rendement est passé sous celui des obligations d’État.',
    ],
    traps: [
      'Courir après le rendement le plus élevé : c’est souvent celui d’un dividende sur le point d’être coupé.',
      'Calculer le rendement sur un dividende exceptionnel.',
      'Acheter juste avant le détachement en croyant « prendre » le dividende : le cours baisse d’autant.',
    ],
    brvm: 'La BRVM est un marché de rendement : beaucoup de filiales de grands groupes distribuent l’essentiel de leur bénéfice. Les dividendes se versent surtout entre mai et septembre ; l’écran Opérations sur titres donne l’historique et les dates.',
  },

  fond_portefeuille: {
    essence:
      'Grande société mûre, solide et régulière : elle ne doublera pas en deux ans, mais elle traverse les crises. Elle sert de socle au portefeuille, et se juge sur la durée.',
    recognize: [
      'Parmi les plus grosses capitalisations de la cote.',
      'Une croissance modeste, proche de celle de l’économie.',
      'Des résultats et un dividende sans à-coups depuis des années.',
    ],
    study: [
      'Sa position est-elle protégée : licence, réseau, marque, taille ?',
      'La rentabilité se maintient-elle sur dix ans, ou s’effrite-t-elle lentement ?',
      'Que fait-elle de ses bénéfices : dividendes, désendettement, investissements utiles ?',
      'Quelle part de ton portefeuille représente-t-elle déjà ?',
      'Le prix est-il dans sa fourchette habituelle ?',
    ],
    indicators: [
      { label: 'ROE', glossaryId: 'roe', hint: 'Stable au-dessus de 12 à 15 % sur longue période.' },
      { label: 'PER', glossaryId: 'per', hint: 'À comparer à sa propre moyenne sur plusieurs années.' },
      { label: 'Rendement total', glossaryId: 'rendement-total', hint: 'Sur 5 ans : c’est ainsi qu’on juge ce type de valeur.' },
      { label: 'Capitalisation boursière', glossaryId: 'capitalisation', hint: 'Grande : elle pèse dans les indices et reste échangeable.' },
      { label: 'Liquidité', glossaryId: 'liquidite', hint: 'Bonne : tu peux en sortir quand tu le décides.' },
      { label: 'Volatilité', glossaryId: 'volatilite', hint: 'Inférieure à celle du marché.' },
    ],
    buy: [
      'Par achats réguliers, en renforçant pendant les corrections du marché.',
      'Quand le PER revient dans le bas de sa fourchette historique.',
    ],
    sell: [
      'La position de la société est attaquée et la rentabilité recule durablement.',
      'Elle pèse trop lourd dans ton portefeuille après une forte hausse.',
    ],
    traps: [
      'En attendre des gains rapides, puis la vendre par impatience.',
      'Ne jamais la réexaminer sous prétexte qu’elle est solide.',
      'Mettre l’essentiel de son portefeuille sur une seule, parce qu’elle rassure.',
    ],
    brvm: 'Quelques valeurs font à elles seules une grande part de la capitalisation de la BRVM. Elles sont dans le BRVM 30 et le compartiment Prestige, et restent les plus faciles à acheter et à revendre.',
  },

  retournement: {
    essence:
      'Une société en redressement perd de l’argent ou vient d’en perdre. Si elle s’en sort, le gain peut être très élevé ; sinon, la perte peut être totale. Tout se joue sur le bilan et sur des preuves concrètes, pas sur des promesses.',
    recognize: [
      'Des pertes, un dividende suspendu, un cours très en dessous de ses anciens niveaux.',
      'Un changement en cours : nouvelle direction, cession, recapitalisation, plan de restructuration.',
    ],
    study: [
      'Pourquoi a-t-elle chuté ? Un accident (un contrat, une année) se répare ; un métier en déclin beaucoup moins.',
      'A-t-elle de quoi tenir ? Trésorerie, échéances de dette, soutien de l’actionnaire principal.',
      'Qu’est-ce qui a déjà changé, de façon vérifiable dans les comptes ?',
      'Faudra-t-il une augmentation de capital, qui diluera les actionnaires actuels ?',
      'Que vaut-elle si le redressement réussit, et que reste-t-il s’il échoue ?',
    ],
    indicators: [
      { label: 'Résultat d’exploitation', glossaryId: 'resultat-exploitation', hint: 'Le premier signe du redressement : il redevient positif avant le résultat net.' },
      { label: 'Capitaux propres', glossaryId: 'capitaux-propres', hint: 'Positifs. S’ils fondent, une recapitalisation approche.' },
      { label: 'Liquidité générale', glossaryId: 'liquidite-generale', hint: 'Au-dessus de 1 : elle peut payer ses échéances de l’année.' },
      { label: 'Dettes d’exploitation', glossaryId: 'dettes-exploitation', hint: 'Si elles gonflent, la société se finance en ne payant pas ses fournisseurs.' },
      { label: 'Capacité d’autofinancement', glossaryId: 'caf', hint: 'Son retour en positif confirme que le métier refait de l’argent.' },
      { label: 'Cours / actif net', glossaryId: 'pb', hint: 'Donne une idée du plancher, si les actifs valent ce que disent les comptes.' },
    ],
    buy: [
      'Après les premières preuves chiffrées, pas sur l’annonce du plan.',
      'Par petites lignes, en acceptant de perdre la mise.',
    ],
    sell: [
      'Le redressement est réussi et reconnu : la société change alors de catégorie, et le gain facile est fait.',
      'Les échéances promises glissent d’un semestre à l’autre.',
      'Une augmentation de capital massive est annoncée.',
    ],
    traps: [
      'Acheter parce que « ça a beaucoup baissé ». Un titre qui a perdu 80 % peut encore perdre 80 %.',
      'Se fier au PER, qui n’a aucun sens quand il n’y a pas de bénéfice.',
      'Renforcer à chaque baisse sans nouvelle preuve.',
    ],
    brvm: 'À la BRVM, le soutien du groupe actionnaire décide souvent de l’issue : il peut recapitaliser sa filiale, ou la laisser végéter des années. L’écran Fiabilité des données et les communiqués de la société sont ici plus utiles que les indicateurs de cours.',
  },

  valeur_actifs: {
    essence:
      'Elle vaut par ce qu’elle possède plus que par ce qu’elle gagne : terres, immeubles, trésorerie, participations. On l’achète quand la bourse la valorise nettement moins que ses actifs, et il faut une raison pour que cet écart se referme.',
    recognize: [
      'Une capitalisation inférieure ou proche des capitaux propres.',
      'Des actifs anciens, inscrits au bilan bien en dessous de leur valeur actuelle.',
      'Des bénéfices modestes au regard du patrimoine.',
    ],
    study: [
      'Que possède-t-elle exactement, et combien cela vaut-il aujourd’hui plutôt qu’au bilan ?',
      'Ces actifs sont-ils vendables, ou indispensables à l’activité ?',
      'Les créances et les stocks valent-ils vraiment leur montant ?',
      'Qu’est-ce qui ferait reconnaître cette valeur : cession, dividende exceptionnel, offre de rachat ?',
      'L’actionnaire principal a-t-il intérêt à ce que cela arrive ?',
    ],
    indicators: [
      { label: 'Cours / actif net', glossaryId: 'pb', hint: 'Sous 1, voire sous 0,7 : c’est la décote que tu achètes.' },
      { label: 'Valeur par l’actif comptable', glossaryId: 'valeur-comptable', hint: 'Le point de départ, à corriger de ce que valent vraiment les actifs.' },
      { label: 'Trésorerie', glossaryId: 'tresorerie', hint: 'Nette des dettes, rapportée à la capitalisation.' },
      { label: 'Immobilisations', glossaryId: 'immobilisations', hint: 'Regarde leur nature et leur ancienneté.' },
      { label: 'Créances', glossaryId: 'creances', hint: 'Un poste gonflé peut cacher des actifs qui ne valent rien.' },
      { label: 'ROE', glossaryId: 'roe', hint: 'Faible : c’est ce qui explique la décote.' },
    ],
    buy: [
      'La décote est forte et un événement précis peut la réduire.',
      'Les actifs sont liquides ou faciles à évaluer.',
    ],
    sell: [
      'La décote s’est refermée.',
      'La société consomme ses actifs pour couvrir ses pertes.',
    ],
    traps: [
      'Le piège de la valeur : une décote peut durer dix ans si personne n’a intérêt à la faire disparaître.',
      'Prendre pour argent comptant des actifs qui ne se vendraient pas à ce prix.',
      'Oublier les dettes d’exploitation en face de la trésorerie.',
    ],
    brvm: 'À la BRVM, la décote se referme rarement toute seule : il faut une opération décidée par le groupe actionnaire. Les plantations, les terrains portuaires ou urbains et les participations dans des filiales sont les actifs à regarder.',
  },

  banque: {
    essence:
      'Une banque gagne sa vie sur l’écart entre ce que lui coûte l’argent et ce qu’elle le prête, et elle peut tout perdre sur des crédits non remboursés. Ses comptes ne se lisent pas comme ceux d’une entreprise : pas de chiffre d’affaires ni d’endettement au sens habituel.',
    recognize: [
      'Un produit net bancaire à la place du chiffre d’affaires.',
      'Un actif fait de crédits, un passif fait des dépôts des clients.',
      'Un levier très élevé : c’est normal pour ce métier.',
    ],
    study: [
      'Le produit net bancaire progresse-t-il, et d’où vient-il : intérêts sur crédits, commissions, titres d’État ?',
      'Combien la banque dépense-t-elle pour le gagner (coefficient d’exploitation) ?',
      'Quelle part part en provisions pour crédits douteux, et cette part monte-t-elle ?',
      'Les crédits sont-ils concentrés sur quelques gros clients, un secteur, ou l’État ?',
      'La banque a-t-elle assez de fonds propres au regard des exigences du régulateur ?',
      'Les dépôts sont-ils stables et bon marché ?',
    ],
    indicators: [
      { label: 'Produit net bancaire', glossaryId: 'pnb', hint: 'En croissance régulière.' },
      { label: 'Coût du risque', glossaryId: 'cout-risque', hint: 'Faible et stable. Une hausse brutale annonce de mauvaises années.' },
      { label: 'ROE', glossaryId: 'roe', hint: 'Au-dessus de 15 % pour une bonne banque de la zone.' },
      { label: 'ROA', glossaryId: 'roa', hint: 'Entre 1 et 2 % : c’est déjà bien, car l’actif est très grand.' },
      { label: 'Cours / actif net', glossaryId: 'pb', hint: 'L’outil de valorisation principal. À rapprocher du ROE : un ratio de 1,5 se justifie avec un ROE de 20 %, pas de 8 %.' },
      { label: 'Taux directeur de la BCEAO', glossaryId: 'taux-directeur', hint: 'Il pèse sur la marge d’intérêt et sur la valeur des titres d’État détenus.' },
    ],
    buy: [
      'Le coût du risque baisse après un pic et les fonds propres sont reconstitués.',
      'Le ratio cours / actif net est bas alors que le ROE reste élevé.',
    ],
    sell: [
      'Les créances douteuses montent plus vite que les provisions.',
      'Les crédits progressent beaucoup plus vite que ceux des concurrents : la qualité se paiera plus tard.',
      'Le régulateur exige une augmentation de capital.',
    ],
    traps: [
      'Juger l’endettement comme pour une entreprise : les dépôts sont la matière première de la banque.',
      'Appliquer le ratio VE / EBITDA ou la dette nette, qui n’ont pas de sens ici.',
      'Se fier à un bénéfice gonflé par des provisions insuffisantes.',
      'Ignorer l’exposition à la dette des États de la zone.',
    ],
    brvm: 'Les banques forment le premier secteur de la BRVM, souvent en filiales d’un même groupe cotées pays par pays. Compare-les entre elles, pays par pays : le risque d’une banque suit celui de son économie nationale et de ses grandes filières (cacao, coton, mines).',
  },

  matieres_premieres: {
    essence:
      'La société vend ou transforme une matière dont le prix se décide sur le marché mondial. Elle ne fixe pas ses prix : son bénéfice dépend du cours mondial, du volume récolté ou produit, et de ses coûts.',
    recognize: [
      'Un produit standard, vendu au cours du jour : caoutchouc, huile de palme, sucre, coton, pétrole.',
      'Un chiffre d’affaires qui suit le prix mondial converti en FCFA.',
      'Des résultats sensibles à la météo et aux campagnes agricoles.',
    ],
    study: [
      'Quelle matière, cotée où, et à quel prix aujourd’hui en FCFA par rapport à sa moyenne sur cinq ans ?',
      'La société vend-elle la matière (un prix haut l’aide) ou l’achète-t-elle (un prix haut la pénalise) ?',
      'Quel est son coût de production par tonne ? C’est lui qui décide de la marge en bas de cycle.',
      'Les volumes : âge des plantations, capacité des usines, part achetée aux planteurs villageois.',
      'Existe-t-il un prix fixé ou une taxe décidés par l’État ?',
      'Quel est le délai entre le mouvement du prix mondial et son effet dans les comptes ?',
    ],
    indicators: [
      { label: 'Cours des matières premières', glossaryId: 'matieres-premieres', hint: 'En FCFA, sur 3 et 12 mois : c’est le premier chiffre à regarder.' },
      { label: 'Dollar en FCFA', glossaryId: 'dollar', hint: 'Les matières sont cotées en dollars : il amplifie ou efface le mouvement.' },
      { label: 'Vent porteur, vent contraire', glossaryId: 'vent', hint: 'La lecture de l’application pour cette société.' },
      { label: 'Marge d’exploitation', glossaryId: 'marge-exploitation', hint: 'Très variable : compare-la au prix de la matière la même année.' },
      { label: 'Bénéfice normalisé', glossaryId: 'benefice-normalise', hint: 'La moyenne d’un cycle entier, pour valoriser.' },
      { label: 'Corrélation', glossaryId: 'correlation', hint: 'Entre le cours de l’action et celui de la matière, avec quelques mois de décalage.' },
    ],
    buy: [
      'Le prix de la matière remonte depuis plusieurs mois et le cours de l’action n’a pas encore suivi.',
      'La société reste rentable au prix actuel, même bas.',
    ],
    sell: [
      'Le prix mondial se retourne après un sommet.',
      'Une taxe à l’exportation ou un prix imposé vient d’être décidé.',
      'Les coûts montent plus vite que les prix de vente.',
    ],
    traps: [
      'Regarder le prix en dollars et oublier le taux de change.',
      'Croire qu’une hausse des prix profite à tous : elle pénalise ceux qui achètent la matière pour la transformer.',
      'Oublier le décalage : les comptes publiés reflètent les prix d’il y a six mois.',
    ],
    brvm: 'L’écran Facteurs de marché suit ces matières en FCFA et indique, société par société, si le mouvement récent est un vent porteur ou contraire. Presque toutes ces sociétés sont aussi cycliques et saisonnières : lis ces trois guides ensemble.',
  },

  concession: {
    essence:
      'La société exploite un service public (électricité, eau, téléphonie sous licence) dans le cadre d’un contrat avec l’État. Ses revenus sont prévisibles, mais ses tarifs, ses investissements et même sa survie dépendent de ce contrat.',
    recognize: [
      'Un monopole ou quasi-monopole sur un territoire.',
      'Des tarifs fixés ou approuvés par l’État.',
      'L’État à la fois client, régulateur et parfois actionnaire.',
    ],
    study: [
      'Quand le contrat arrive-t-il à échéance, et dans quelles conditions se renouvelle-t-il ?',
      'Comment la société est-elle rémunérée : sur les volumes, par une marge garantie, par un tarif révisable ?',
      'L’État et les entreprises publiques paient-ils leurs factures ? Regarde les créances.',
      'Qui finance les investissements : la société, ou l’État propriétaire du réseau ?',
      'Les tarifs suivent-ils les coûts (combustibles, change), ou la société absorbe-t-elle l’écart ?',
    ],
    indicators: [
      { label: 'Créances', glossaryId: 'creances', hint: 'Le point faible habituel : des impayés publics qui s’accumulent.' },
      { label: 'Marge nette', glossaryId: 'marge-nette', hint: 'Faible mais stable : c’est le modèle.' },
      { label: 'Rendement du dividende', glossaryId: 'rendement', hint: 'La raison principale de la détenir.' },
      { label: 'Dettes d’exploitation', glossaryId: 'dettes-exploitation', hint: 'Souvent élevées, en miroir des créances sur l’État.' },
      { label: 'Flux de trésorerie disponible', glossaryId: 'flux-tresorerie-disponible', hint: 'Plus parlant que le bénéfice, à cause des délais de paiement.' },
      { label: 'Taux de distribution', glossaryId: 'taux-distribution', hint: 'Souvent très élevé : vérifie qu’il est payé en argent réellement encaissé.' },
    ],
    buy: [
      'Le contrat vient d’être renouvelé pour longtemps.',
      'Une révision tarifaire favorable est actée.',
    ],
    sell: [
      'L’échéance du contrat approche sans visibilité.',
      'Les impayés publics gonflent d’année en année.',
      'L’État gèle les tarifs alors que les coûts montent.',
    ],
    traps: [
      'Croire le revenu garanti : il l’est tant que le contrat et les tarifs tiennent.',
      'Regarder le bénéfice sans regarder si l’argent rentre.',
      'Sous-estimer le risque politique à l’approche d’une élection ou d’une renégociation.',
    ],
    brvm: 'Les contrats de concession et d’affermage, leurs avenants et leurs échéances sont publiés dans les rapports annuels et les communiqués : c’est la première pièce à lire. L’onglet Événements du tableau de bord sert à les suivre.',
  },

  filiale_groupe: {
    essence:
      'Un grand groupe détient la majorité du capital. C’est une force (savoir-faire, marque, soutien financier) et une limite : c’est lui qui décide, et ses intérêts ne sont pas toujours ceux de l’actionnaire minoritaire.',
    recognize: [
      'Un actionnaire qui détient plus de la moitié du capital.',
      'Un flottant réduit.',
      'Des contrats avec le groupe : redevances de marque, assistance technique, achats et ventes internes.',
    ],
    study: [
      'Qui est le groupe, et quelle place cette filiale tient-elle dans sa stratégie ?',
      'Combien la filiale lui verse-t-elle en redevances et frais d’assistance, et cette part augmente-t-elle ?',
      'À quel prix achète-t-elle et vend-elle aux autres sociétés du groupe ?',
      'Quelle est la politique de dividende voulue par le groupe ?',
      'Le groupe a-t-il déjà racheté des minoritaires ou retiré une filiale de la cote, et à quel prix ?',
    ],
    indicators: [
      { label: 'Flottant', glossaryId: 'flottant', hint: 'Souvent faible : il limite la liquidité.' },
      { label: 'Taux de distribution', glossaryId: 'taux-distribution', hint: 'Souvent élevé : le groupe remonte ses bénéfices.' },
      { label: 'Marge d’exploitation', glossaryId: 'marge-exploitation', hint: 'Après redevances versées au groupe : compare-la à celle de concurrents indépendants.' },
      { label: 'Liquidité', glossaryId: 'liquidite', hint: 'À vérifier avant d’acheter.' },
      { label: 'Créances', glossaryId: 'creances', hint: 'Regarde la part due par des sociétés du groupe.' },
      { label: 'Résultat financier', glossaryId: 'resultat-financier', hint: 'Les dividendes reçus de ses propres filiales peuvent faire l’essentiel du bénéfice.' },
    ],
    buy: [
      'Le groupe investit dans la filiale et la traite comme un actif stratégique.',
      'Une offre de rachat des minoritaires est plausible, à un prix supérieur au cours.',
    ],
    sell: [
      'Les redevances et frais versés au groupe montent plus vite que les ventes.',
      'Le groupe vend ou annonce son retrait du pays.',
      'Le bénéfice se déplace vers d’autres sociétés du groupe.',
    ],
    traps: [
      'Confondre la santé du groupe mondial et celle de la filiale cotée.',
      'Oublier qu’un changement d’actionnaire de référence peut tout changer : stratégie, dividende, contrats.',
      'Croire qu’on a son mot à dire en assemblée générale.',
    ],
    brvm: 'La grande majorité des sociétés de la BRVM sont des filiales de groupes internationaux ou régionaux. L’onglet Actionnariat du tableau de bord montre qui détient quoi ; les changements d’actionnaire de référence sont parmi les événements qui font le plus bouger les cours.',
  },

  saisonniere: {
    essence:
      'L’activité se concentre sur quelques mois : campagne agricole, saison des pluies, fêtes. Un semestre ne ressemble pas à l’autre, et le cours lui-même prend des habitudes saisonnières.',
    recognize: [
      'Un premier semestre très différent du second, chaque année.',
      'Des stocks, des créances et une dette de campagne qui gonflent puis se vident.',
    ],
    study: [
      'Quels sont les mois forts, et à quel semestre comptable appartiennent-ils ?',
      'Comment s’est passée la dernière campagne : volumes, prix, météo ?',
      'Comment la société finance-t-elle le creux : trésorerie ou crédit de campagne ?',
      'À quelle date les comptes sont-ils arrêtés ? Une photo prise en pleine campagne ne ressemble pas à une photo prise après.',
      'Le cours a-t-il des mois habituellement bons ou mauvais ?',
    ],
    indicators: [
      { label: 'Saisonnalité', glossaryId: 'saisonnalite', hint: 'Le calendrier mois par mois du tableau de bord.' },
      { label: 'Chiffre d’affaires', glossaryId: 'chiffre-affaires', hint: 'Toujours comparé à la même période de l’année précédente.' },
      { label: 'Besoin en fonds de roulement', glossaryId: 'bfr', hint: 'Il enfle pendant la campagne : compare-le d’une année à l’autre à la même date.' },
      { label: 'Stocks', glossaryId: 'stocks', hint: 'Élevés en fin de campagne, c’est normal ; élevés avant la suivante, c’est un invendu.' },
      { label: 'Trésorerie', glossaryId: 'tresorerie', hint: 'À lire avec la date d’arrêté en tête.' },
      { label: 'Date de détachement', glossaryId: 'detachement', hint: 'Le dividende suit souvent, lui aussi, un calendrier fixe.' },
    ],
    buy: [
      'Pendant le creux saisonnier, quand les nouvelles sont rares et le titre délaissé.',
      'Quand la campagne qui s’annonce est bonne et que le cours ne l’a pas encore intégré.',
    ],
    sell: [
      'Au pic saisonnier, quand les prises de bénéfices sont habituelles.',
      'Une mauvaise campagne se confirme.',
    ],
    traps: [
      'Multiplier par deux un bon semestre pour estimer l’année.',
      'Comparer un semestre au précédent au lieu du même semestre un an plus tôt.',
      'S’alarmer d’une dette ou de stocks élevés à une date où ils le sont toujours.',
    ],
    brvm: 'La société publie ses comptes par semestre et ses indicateurs d’activité par trimestre : ces derniers sont les plus parlants pour une saisonnière. L’onglet Étude du tableau de bord donne le calendrier de saisonnalité de la société.',
  },

  peu_liquide: {
    essence:
      'Peu de titres changent de mains. Le risque n’est pas dans l’entreprise mais dans la sortie : le jour où tu veux vendre, il peut n’y avoir personne en face, ou seulement beaucoup plus bas.',
    recognize: [
      'Des séances sans échange, ou avec quelques dizaines de titres.',
      'Un flottant faible.',
      'Un cours qui saute de plusieurs pour cent sur un seul ordre.',
    ],
    study: [
      'Combien de titres s’échangent en moyenne par séance, et combien de séances sans échange ?',
      'Combien de jours faudrait-il pour vendre ta position sans peser sur le cours ?',
      'Quel est l’écart habituel entre le meilleur prix d’achat et le meilleur prix de vente ?',
      'Le cours affiché est-il récent, ou date-t-il de plusieurs séances ?',
      'L’entreprise mérite-t-elle une telle contrainte ?',
    ],
    indicators: [
      { label: 'Liquidité', glossaryId: 'liquidite', hint: 'Le score de l’application et son estimation du délai de sortie.' },
      { label: 'Volume et valeur transigée', glossaryId: 'volume', hint: 'En moyenne sur trois mois, pas sur une séance.' },
      { label: 'Fourchette', glossaryId: 'fourchette', hint: 'Large : tu perds cet écart dès l’achat.' },
      { label: 'Flottant', glossaryId: 'flottant', hint: 'La cause première.' },
      { label: 'Rotation du capital', glossaryId: 'rotation', hint: 'Très faible.' },
      { label: 'Carnet d’ordres', glossaryId: 'carnet-ordres', hint: 'Regarde combien de titres sont demandés, et à quel prix.' },
    ],
    buy: [
      'Avec un horizon de plusieurs années et une petite part du portefeuille.',
      'Par ordres à cours limité, étalés sur plusieurs séances.',
      'Quand la décote par rapport à des sociétés comparables et liquides est nette.',
    ],
    sell: [
      'Par petites quantités, sans attendre d’y être obligé.',
      'Quand un volume inhabituel apparaît : c’est une fenêtre de sortie.',
    ],
    traps: [
      'Passer un ordre « au mieux » : tu peux être servi très loin du dernier cours.',
      'Prendre un cours immobile pour un titre sans risque.',
      'Se fier aux indicateurs techniques : sur si peu d’échanges, ils ne veulent rien dire.',
      'Y placer de l’argent dont tu pourrais avoir besoin vite.',
    ],
    brvm: 'C’est le risque le plus sous-estimé à la BRVM. Le fixing concentre une grande part des échanges de ces titres, et la limite de ±7,5 % par séance peut te bloquer plusieurs jours de suite. L’écran Analyses BRVM classe toute la cote par liquidité.',
  },

  suspendue: {
    essence:
      'La BRVM a arrêté les échanges sur ce titre. Tu ne peux ni acheter ni vendre, et le cours affiché est celui de la dernière séance avant l’arrêt : ce n’est plus un prix, c’est un souvenir. Tout ce que l’application calcule à partir de ce cours est figé avec lui.',
    recognize: [
      'La mention « SP » à la place du cours dans le Bulletin Officiel de la Cote.',
      'Un avis de la BRVM intitulé « Suspension de la cotation ».',
      'Aucun échange depuis des semaines, alors que le titre s’échangeait avant.',
    ],
    study: [
      'Pourquoi la cotation est-elle suspendue ? Lis l’avis : comptes non publiés, opération en cours (fusion, offre de rachat, augmentation de capital), difficultés graves, ou décision du régulateur.',
      'La suspension a-t-elle une date de fin annoncée ?',
      'Les derniers comptes publiés datent de quand, et que disaient-ils de la trésorerie et des capitaux propres ?',
      'Une offre de rachat ou un retrait de la cote est-il évoqué, et à quel prix ?',
      'Quelle part de ton portefeuille est bloquée, et peux-tu t’en passer longtemps ?',
    ],
    indicators: [
      { label: 'Situation nette', glossaryId: 'situation-nette', hint: 'Négative ou en chute : le motif est souvent là.' },
      { label: 'Trésorerie', glossaryId: 'tresorerie', hint: 'L’entreprise peut-elle tenir pendant la suspension ?' },
      { label: 'Résultat net', glossaryId: 'resultat-net', hint: 'Sur les derniers comptes connus, pas sur le cours.' },
      { label: 'Endettement', glossaryId: 'endettement', hint: 'Une dette lourde rend la reprise plus difficile.' },
      { label: 'Nature de la donnée', glossaryId: 'nature-donnee', hint: 'Le cours est ancien : PER, rendement et capitalisation le sont aussi.' },
    ],
    buy: [
      'Impossible pendant la suspension : aucun ordre n’est exécuté.',
      'À la reprise, seulement après avoir lu le motif et les comptes, et jamais dans les premières séances.',
    ],
    sell: [
      'Impossible pendant la suspension. Prépare ta décision pour le jour de la reprise.',
      'Si une offre de rachat est ouverte, compare son prix à ce que valent les capitaux propres par action.',
    ],
    traps: [
      'Compter ce titre à son dernier cours dans la valeur de ton portefeuille.',
      'Croire qu’un rendement ou un PER attrayant est encore valable : ils reposent sur un cours figé.',
      'Penser que le cours reprendra là où il s’était arrêté : la reprise se fait souvent avec un fort décalage.',
      'Confondre avec une simple séance sans échange (« NC ») : là, le titre reste négociable.',
    ],
    brvm: 'Sur notre marché, une suspension peut durer des mois, parfois des années, et se terminer par une reprise comme par une radiation. L’application lit la mention « SP » du bulletin chaque jour : l’étiquette apparaît et disparaît toute seule.',
  },

  trading: {
    essence:
      'On l’achète et on la revend sur ses mouvements, en quelques jours ou quelques semaines, plutôt qu’on ne la garde des années. Cela exige un titre qui bouge, qui s’échange, et une discipline de sortie décidée avant d’entrer.',
    recognize: [
      'Des volumes réguliers et élevés.',
      'Une amplitude de cours suffisante pour couvrir les frais.',
      'Un cours qui réagit à des éléments identifiables : matière première, saison, publications.',
    ],
    study: [
      'Le titre est-il assez liquide pour entrer et sortir le jour où tu le décides ?',
      'Quelle est son amplitude habituelle, et dépasse-t-elle largement les frais d’un aller-retour ?',
      'Quelle est la tendance de fond, et où sont les supports et les résistances ?',
      'Quel événement attends-tu, et à quelle date ?',
      'Où vends-tu si tu as raison, où vends-tu si tu as tort, et combien risques-tu ?',
    ],
    indicators: [
      { label: 'Frais de courtage', glossaryId: 'frais', hint: 'Un aller-retour coûte plus de 2 % : c’est la première haie à franchir.' },
      { label: 'ATR', glossaryId: 'atr', hint: 'L’amplitude quotidienne : elle sert à placer le seuil de sortie.' },
      { label: 'Support et résistance', glossaryId: 'support-resistance', hint: 'Tes niveaux d’entrée et de sortie.' },
      { label: 'RSI', glossaryId: 'rsi', hint: 'Pour repérer les excès, jamais seul.' },
      { label: 'Volume et valeur transigée', glossaryId: 'volume', hint: 'Un mouvement sans volume ne compte pas.' },
      { label: 'Spéculation et seuil de sortie', glossaryId: 'speculation', hint: 'Fixe objectif et seuil avant de passer l’ordre.' },
    ],
    buy: [
      'Sur repli vers un support, dans une tendance de fond haussière.',
      'Sur franchissement d’une résistance avec un volume nettement supérieur à l’habitude.',
    ],
    sell: [
      'À l’objectif fixé, ou au seuil de sortie, sans renégocier avec soi-même.',
      'Si l’événement attendu est passé sans effet.',
    ],
    traps: [
      'Transformer une opération perdante en « investissement de long terme ».',
      'Multiplier les opérations : les frais mangent le gain.',
      'Croire qu’un seuil de sortie sera exécuté au prix prévu.',
      'Appliquer à la BRVM des méthodes conçues pour des marchés où l’on achète et vend à chaque seconde.',
    ],
    brvm: 'Peu de titres de la BRVM se prêtent vraiment au trading : les frais sont élevés, la variation est limitée à ±7,5 % par séance et la liquidité manque souvent. L’écran Backtest marché permet de vérifier ce qu’une règle aurait donné, frais compris, avant d’y mettre de l’argent.',
  },
}

export const guideFor = (code: string): StudyGuide | undefined => STUDY_GUIDES[code]
