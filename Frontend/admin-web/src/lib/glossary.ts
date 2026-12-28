/**
 * Dictionnaire de l'investisseur : chaque indicateur affiché dans
 * l'application, expliqué en langage simple. Contenu fixe (aucun appel au
 * serveur) : il doit rester lisible même si les données sont en panne.
 */

export const GLOSSARY_CATEGORIES = [
  { id: 'valorisation', label: 'Valorisation', intro: 'L’action est-elle chère ou bon marché par rapport à ce que gagne et possède l’entreprise ?' },
  { id: 'dividende', label: 'Dividende', intro: 'Ce que l’action te verse en argent, et si l’entreprise peut continuer à le verser.' },
  { id: 'comptes', label: 'Comptes et rentabilité', intro: 'Ce que l’entreprise vend, gagne et doit : la matière première de toute analyse.' },
  { id: 'bilan', label: 'Bilan et solidité', intro: 'La photo de ce que l’entreprise possède et de ce qu’elle doit : c’est là qu’on voit si elle peut tenir un coup dur.' },
  { id: 'performance', label: 'Performance et risque', intro: 'Ce que le titre a rapporté, et les secousses qu’il a fallu supporter pour l’obtenir.' },
  { id: 'technique', label: 'Analyse technique', intro: 'Ce que racontent le cours et les volumes eux-mêmes. Des repères de comportement, jamais des certitudes.' },
  { id: 'marche', label: 'Marché et liquidité', intro: 'Comment se forme le cours à la BRVM, et si tu pourras revendre facilement.' },
  { id: 'facteurs', label: 'Facteurs externes', intro: 'Ce qui se passe hors de la bourse et finit dans les cours.' },
  { id: 'decision', label: 'Lire une analyse et décider', intro: 'Le vocabulaire des notes d’analyse : ce que veulent dire leurs conseils, leurs scénarios et leurs mises en garde.' },
  { id: 'outils', label: 'Outils de l’application', intro: 'Les calculs maison : à quoi ils servent et ce qu’ils ne prouvent pas.' },
] as const

export type GlossaryCategoryId = (typeof GLOSSARY_CATEGORIES)[number]['id']

/** Dans quel sens l'indicateur est favorable : la question qu'on se pose en premier. */
export type Better = 'bas' | 'haut' | 'depend'

export interface GlossaryEntry {
  /** Ancre dans la page (sans accent ni espace). */
  id: string
  term: string
  /** Autres noms sous lesquels on le rencontre. */
  aka?: string[]
  category: GlossaryCategoryId
  /** L'idée en une ou deux phrases. */
  definition: string
  formula?: string
  better?: Better
  /** Pourquoi ce sens, en une phrase. */
  betterNote?: string
  /** Comment le lire : repères concrets. */
  read: string[]
  example?: string
  /** L'erreur classique. */
  trap?: string
  /** Écran de l'application où le voir. */
  where?: { label: string; to: string }
}

const DASHBOARD = { label: 'Tableau de bord entreprise', to: '/company' }
const FUNDAMENTALS = { label: 'Fondamentaux', to: '/fundamentals' }
const INSIGHTS = { label: 'Analyses BRVM', to: '/market-insights' }
const SIGNALS = { label: 'Signaux techniques', to: '/quotes' }
const RANKINGS = { label: 'Classements', to: '/volume-ranking' }
const FACTORS = { label: 'Facteurs de marché', to: '/market-factors' }
const STATEMENTS = { label: 'Tableau de bord entreprise (onglet Fondamentaux)', to: '/company' }
const ACTIONS = { label: 'Opérations sur titres', to: '/corporate-actions' }

export const GLOSSARY: GlossaryEntry[] = [
  // ------------------------------------------------------------------ Valorisation
  {
    id: 'per', term: 'PER', aka: ['Price Earnings Ratio', 'ratio cours/bénéfice', 'multiple de bénéfices'], category: 'valorisation',
    definition: 'Le nombre d’années de bénéfice actuel que tu paies en achetant l’action.',
    formula: 'Cours de l’action ÷ bénéfice net par action',
    better: 'depend', betterNote: 'Bas = bon marché, mais il faut savoir pourquoi : bonne affaire ou entreprise en difficulté.',
    read: [
      'PER bas (7 à 10) : tu paies peu pour chaque franc de bénéfice. Bonne affaire si les bénéfices tiennent, piège s’ils sont appelés à baisser.',
      'PER élevé (20 et plus) : le marché attend une forte croissance. Si elle ne vient pas, l’action est trop chère.',
      'PER de plusieurs centaines : il ne dit plus rien sur le prix, le bénéfice est simplement tombé près de zéro.',
      'PER absent : l’entreprise est en perte.',
      'Compare toujours à l’intérieur d’un même secteur, et au PER habituel de la société elle-même.',
    ],
    example: 'Une action à 4 000 FCFA dont le bénéfice par action est de 400 FCFA a un PER de 10 : il faudrait dix ans de bénéfice actuel pour « rembourser » le prix payé.',
    trap: 'Croire qu’un PER bas est toujours une bonne affaire. Un bénéfice exceptionnel (vente d’un immeuble, par exemple) fait baisser le PER une année sans rien dire de l’avenir.',
    where: DASHBOARD,
  },
  {
    id: 'per-secteur', term: 'PER médian du secteur', category: 'valorisation',
    definition: 'Le PER « du milieu » parmi les sociétés d’un même secteur : la moitié sont au-dessus, la moitié en dessous.',
    better: 'depend',
    read: [
      'Il sert de point de comparaison : une banque à 9 dans un secteur à 12 est moins chère que ses concurrentes.',
      'La médiane est préférée à la moyenne, car un seul PER aberrant (500, 800…) fausserait une moyenne.',
      'L’application ne l’affiche pas pour un secteur de moins de trois sociétés : trop peu pour parler de secteur.',
    ],
    where: INSIGHTS,
  },
  {
    id: 'bpa', term: 'Bénéfice par action', aka: ['BPA', 'BNPA', 'EPS'], category: 'valorisation',
    definition: 'La part du bénéfice de l’entreprise qui revient à une action.',
    formula: 'Résultat net ÷ nombre d’actions',
    better: 'haut', betterNote: 'Plus il est élevé et plus il progresse d’année en année, mieux c’est.',
    read: [
      'Sa progression dans le temps compte plus que son niveau : un BPA qui monte régulièrement tire le cours.',
      'Il se compare au dividende par action : l’entreprise ne peut pas verser durablement plus qu’elle ne gagne.',
    ],
    trap: 'Après un fractionnement d’actions, le BPA est divisé d’autant sans que l’entreprise gagne moins. Compare toujours des chiffres ajustés.',
    where: FUNDAMENTALS,
  },
  {
    id: 'pb', term: 'Cours / actif net', aka: ['P/B', 'PBR', 'Price-to-book'], category: 'valorisation',
    definition: 'Ce que tu paies pour un franc de capitaux propres de l’entreprise.',
    formula: 'Cours de l’action ÷ capitaux propres par action',
    better: 'depend', betterNote: 'Bas = tu paies peu pour le patrimoine, mais un ratio très bas signale souvent une rentabilité faible.',
    read: [
      'Autour de 1 : le marché valorise l’entreprise à peu près à sa valeur comptable.',
      'Au-dessus de 1 : le marché pense qu’elle crée de la valeur au-delà de ses actifs. C’est normal pour une société très rentable.',
      'En dessous de 1 : il doute de la valeur des actifs ou de la rentabilité à venir.',
      'Très utile pour les banques, dont l’actif net est proche de la réalité économique.',
    ],
    where: FUNDAMENTALS,
  },
  {
    id: 'graham', term: 'Critère de Graham', aka: ['PER × P/B'], category: 'valorisation',
    definition: 'Un repère rapide de Benjamin Graham : le produit du PER par le ratio cours/actif net.',
    formula: 'PER × (cours ÷ actif net par action)',
    better: 'bas', betterNote: 'En dessous de 22,5, l’action n’est chère ni sur ses bénéfices ni sur son patrimoine.',
    read: ['Sous 22,5 : prix jugé raisonnable sur les deux mesures réunies.', 'Au-dessus : chère sur au moins l’une des deux. Un repère, pas une règle.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'peg', term: 'PEG', aka: ['PER rapporté à la croissance'], category: 'valorisation',
    definition: 'Le PER divisé par le taux de croissance : il dit si un PER élevé est justifié par la croissance.',
    formula: 'PER ÷ croissance annuelle (en %) du bénéfice ou du chiffre d’affaires',
    better: 'bas', betterNote: 'Sous 1, tu paies la croissance moins cher qu’elle ne vaut.',
    read: ['Sous 1 : croissance bon marché.', 'Entre 1 et 2 : prix correct.', 'Au-dessus de 2 : la croissance est payée cher.', 'Sans signification si la croissance est nulle ou négative.'],
    trap: 'Il repose sur une croissance passée, que rien n’oblige à se répéter.',
    where: FUNDAMENTALS,
  },
  {
    id: 'psr', term: 'Cours / chiffre d’affaires', aka: ['P/CA', 'PSR', 'Price-to-sales'], category: 'valorisation',
    definition: 'Ce que tu paies pour un franc de ventes.',
    formula: 'Capitalisation ÷ chiffre d’affaires',
    better: 'bas',
    read: ['Utile quand le bénéfice est nul ou négatif et que le PER ne dit rien.', 'À comparer dans un même secteur : une société à faible marge a naturellement un ratio bas.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'capitalisation', term: 'Capitalisation boursière', category: 'valorisation',
    definition: 'Le prix de toute l’entreprise en bourse.',
    formula: 'Cours de l’action × nombre total d’actions',
    read: [
      'Elle donne la taille de la société : les plus grosses pèsent le plus dans les indices.',
      'Une grosse capitalisation est en général plus liquide et moins agitée qu’une petite.',
      'Un cours de 20 000 FCFA ne veut pas dire « grosse société » : tout dépend du nombre d’actions.',
    ],
    where: DASHBOARD,
  },
  {
    id: 'valeur-entreprise', term: 'Valeur d’entreprise', aka: ['VE', 'EV', 'Enterprise value'], category: 'valorisation',
    definition: 'Ce qu’il faudrait payer pour racheter toute l’entreprise, dettes comprises.',
    formula: 'Capitalisation + dettes financières − trésorerie',
    read: ['Elle permet de comparer deux sociétés qui n’ont pas le même endettement.', 'Elle sert de base aux ratios VE/EBITDA et VE/chiffre d’affaires.'],
    where: FUNDAMENTALS,
  },
  {
    id: 've-ebitda', term: 'VE / EBITDA', aka: ['EV/EBITDA'], category: 'valorisation',
    definition: 'Le nombre d’années d’excédent d’exploitation nécessaires pour payer toute l’entreprise, dettes comprises.',
    formula: 'Valeur d’entreprise ÷ EBITDA',
    better: 'bas',
    read: ['Sous 6 : plutôt bon marché.', 'Entre 6 et 10 : zone courante.', 'Au-dessus de 10 : cher, ou forte croissance attendue.', 'Ne s’applique pas aux banques, dont la dette est la matière première.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'flottant', term: 'Flottant', category: 'valorisation',
    definition: 'La part du capital réellement en circulation dans le public, hors actionnaires de référence.',
    better: 'haut', betterNote: 'Un flottant large rend le titre plus facile à acheter et à revendre.',
    read: ['Flottant faible (moins de 20 %) : peu de titres à échanger, cours qui bouge fort sur de petits volumes.', 'Il pèse sur la place de la société dans certains indices.'],
    where: FUNDAMENTALS,
  },

  {
    id: 'gordon', term: 'Méthode de Gordon', aka: ['Actualisation des dividendes', 'DDM', 'Gordon-Shapiro'], category: 'valorisation',
    definition: 'Une estimation de ce que vaut l’action à partir des dividendes qu’elle versera à l’avenir.',
    formula: 'Dividende ÷ (rendement exigé − croissance attendue du dividende)',
    read: [
      'Plus tu exiges un rendement élevé, moins l’action vaut.',
      'Plus tu crois à la croissance du dividende, plus elle vaut : le résultat change beaucoup pour un ou deux points de croissance.',
      'Elle ne vaut que si le dividende est tenable. Un dividende supérieur au bénéfice fausse tout le calcul.',
    ],
    example: 'Dividende de 92 FCFA, rendement exigé de 8,55 % : sans croissance, 92 ÷ 0,0855 = 1 076 FCFA. Avec 4 % de croissance par an, 92 ÷ (0,0855 − 0,04) ≈ 2 020 FCFA (2 103 si l’on part du dividende de l’année suivante). Presque le double.',
    trap: 'Choisir la croissance qui donne le prix qu’on espérait. Regarde toujours le résultat avec une croissance nulle.',
  },
  {
    id: 'rendement-exige', term: 'Rendement exigé', aka: ['Taux d’actualisation', 'coût des fonds propres'], category: 'valorisation',
    definition: 'Ce que tu demandes à une action de rapporter par an pour accepter son risque, plutôt que de prêter à l’État.',
    formula: 'Taux sans risque + prime de risque (souvent ajustée par le bêta)',
    read: [
      'Il part de ce que rapporte une obligation d’État, auquel on ajoute un supplément pour le risque de l’action.',
      'Plus la société est risquée, plus il doit être élevé, et plus la valeur calculée baisse.',
    ],
  },
  {
    id: 'benefice-normalise', term: 'Bénéfice normalisé', aka: ['Bénéfice récurrent', 'bénéfice moyen'], category: 'valorisation',
    definition: 'Le bénéfice d’une année « normale », une fois retirés les éléments exceptionnels, ou la moyenne de plusieurs années.',
    read: [
      'Il sert à calculer un PER qui ait un sens quand la dernière année est anormalement bonne ou mauvaise.',
      'Il repose sur un choix : quelles années garder, quoi retirer. Demande-toi toujours lequel a été fait.',
    ],
    example: 'SDSC a gagné 14 FCFA par action en 2025 mais 225 FCFA en moyenne de 2022 à 2025. Au PER de 13,8, cela donne 199 FCFA dans un cas, 3 108 FCFA dans l’autre.',
    trap: 'Une moyenne qui inclut une année exceptionnelle (ici 2024, gonflée par des dividendes de filiales) embellit la valeur.',
  },
  {
    id: 'valeur-comptable', term: 'Valeur par l’actif comptable', aka: ['Capitaux propres par action', 'actif net par action'], category: 'valorisation',
    definition: 'Ce que vaudrait l’action si elle se payait exactement au montant des capitaux propres.',
    formula: 'Capitaux propres ÷ nombre d’actions',
    read: [
      'C’est un plancher théorique : ce que l’entreprise possède en propre, d’après ses comptes.',
      'Une société très rentable vaut normalement plus ; une société qui perd de l’argent peut valoir moins.',
    ],
    example: 'SDSC : 72,87 milliards de capitaux propres ÷ 54 435 300 actions = 1 339 FCFA par action, pour un cours de 2 565 FCFA (soit 1,9 fois).',
    where: FUNDAMENTALS,
  },

  // ------------------------------------------------------------------ Dividende
  {
    id: 'dividende-par-action', term: 'Dividende par action', aka: ['DPA'], category: 'dividende',
    definition: 'La somme versée pour chaque action détenue, en général une fois par an après l’assemblée générale.',
    better: 'haut', betterNote: 'Plus il est élevé et régulier, mieux c’est, tant que l’entreprise le gagne vraiment.',
    read: ['Le dividende net est ce que tu touches après l’impôt prélevé à la source ; le brut est avant impôt.', 'La régularité compte autant que le montant : une société qui paie chaque année depuis dix ans est plus sûre qu’une autre qui verse beaucoup une fois.'],
    where: ACTIONS,
  },
  {
    id: 'rendement', term: 'Rendement du dividende', aka: ['Rendement net', 'Dividend yield'], category: 'dividende',
    definition: 'Ce que le dividende rapporte par an, en pourcentage du prix de l’action.',
    formula: 'Dividende par action ÷ cours de l’action × 100',
    better: 'haut', betterNote: 'Plus il est élevé, plus l’action rapporte en argent, à condition que le dividende soit tenable.',
    read: [
      'À la BRVM, 4 à 7 % est courant pour une société qui distribue régulièrement.',
      'Le rendement monte quand le cours baisse : un rendement soudain très élevé signale souvent une chute du cours, pas une générosité nouvelle.',
      'Au-dessus de 10 à 12 %, méfiance : dividende exceptionnel, ou dividende que le marché croit menacé.',
      'L’application affiche le rendement net officiel du bulletin de la BRVM.',
    ],
    example: 'Un dividende net de 200 FCFA pour une action à 4 000 FCFA donne un rendement de 5 %.',
    trap: 'Acheter pour un rendement record sans regarder le taux de distribution : si l’entreprise verse plus qu’elle ne gagne, le dividende sera coupé.',
    where: DASHBOARD,
  },
  {
    id: 'taux-distribution', term: 'Taux de distribution', aka: ['Payout'], category: 'dividende',
    definition: 'La part du bénéfice que l’entreprise reverse à ses actionnaires.',
    formula: 'Dividendes versés ÷ résultat net × 100',
    better: 'depend', betterNote: 'Ni trop bas (elle garde tout) ni au-dessus de 100 % (elle verse plus qu’elle ne gagne).',
    read: ['Entre 40 et 70 % : équilibre entre rémunérer l’actionnaire et financer l’activité.', 'Au-dessus de 90 % : peu de marge en cas de mauvaise année.', 'Au-dessus de 100 % : elle puise dans ses réserves, ce n’est pas tenable longtemps.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'couverture-dividende', term: 'Couverture du dividende', category: 'dividende',
    definition: 'Le nombre de fois où le bénéfice couvre le dividende versé. C’est l’inverse du taux de distribution.',
    formula: 'Résultat net ÷ dividendes versés',
    better: 'haut', betterNote: 'Au-dessus de 1,5, le dividende résiste à une mauvaise année.',
    read: ['Au-dessus de 2 : dividende très sûr.', 'Entre 1 et 1,5 : fragile.', 'Sous 1 : le dividende dépasse le bénéfice.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'detachement', term: 'Date de détachement', aka: ['Ex-dividende'], category: 'dividende',
    definition: 'Le jour à partir duquel l’action s’achète sans le droit au dividende qui vient d’être annoncé.',
    read: ['Pour toucher le dividende, il faut détenir l’action avant cette date.', 'Ce jour-là, le cours baisse en général d’environ le montant du dividende : ce n’est pas une mauvaise nouvelle.'],
    trap: 'Acheter la veille pour « prendre le dividende » et revendre le lendemain : la baisse du cours annule le gain, frais en plus.',
    where: ACTIONS,
  },
  {
    id: 'rendement-total', term: 'Rendement total', aka: ['Performance dividendes compris'], category: 'dividende',
    definition: 'Ce que le titre t’a réellement rapporté : la variation du cours plus les dividendes reçus.',
    formula: '(Cours final − cours initial + dividendes reçus) ÷ cours initial × 100',
    better: 'haut',
    read: ['C’est la seule mesure juste pour comparer une valeur de rendement et une valeur de croissance.', 'Une action dont le cours stagne mais qui verse 7 % par an n’a pas fait du surplace.'],
    where: DASHBOARD,
  },

  // ------------------------------------------------------------------ Comptes et rentabilité
  {
    id: 'chiffre-affaires', term: 'Chiffre d’affaires', aka: ['CA', 'ventes'], category: 'comptes',
    definition: 'Tout ce que l’entreprise a vendu sur la période, avant toute dépense.',
    better: 'haut', betterNote: 'Sa croissance montre que l’activité se développe.',
    read: ['Compare toujours à la même période de l’année précédente : un premier semestre ne se compare pas à une année entière.', 'Un chiffre d’affaires qui monte avec un bénéfice qui baisse signale des coûts mal tenus.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'pnb', term: 'Produit net bancaire', aka: ['PNB'], category: 'comptes',
    definition: 'L’équivalent du chiffre d’affaires pour une banque : les intérêts et commissions encaissés, moins ce que lui coûte l’argent qu’elle prête.',
    better: 'haut',
    read: ['C’est la première ligne à regarder dans les comptes d’une banque.', 'Il se compare aux frais généraux (le coefficient d’exploitation) et au coût du risque.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'cout-risque', term: 'Coût du risque', category: 'comptes',
    definition: 'Ce qu’une banque met de côté pour les crédits qui risquent de ne pas être remboursés.',
    better: 'bas', betterNote: 'Moins la banque provisionne, plus ses clients remboursent bien.',
    read: ['Une forte hausse annonce une dégradation de la qualité des crédits.', 'Il se rapporte au produit net bancaire : au-delà de 20 à 25 %, il pèse lourd sur le résultat.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'resultat-exploitation', term: 'Résultat d’exploitation', aka: ['REX', 'EBIT'], category: 'comptes',
    definition: 'Ce que rapporte le métier de l’entreprise, avant les intérêts de la dette et l’impôt.',
    better: 'haut',
    read: ['Il mesure la performance du métier lui-même, sans l’effet de l’endettement.', 'Négatif : l’activité perd de l’argent avant même de payer ses dettes.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'ebitda', term: 'EBITDA', aka: ['Excédent brut d’exploitation', 'EBE', 'excédent brut'], category: 'comptes',
    definition: 'Ce que l’activité dégage en argent avant amortissements, intérêts et impôt.',
    better: 'haut',
    read: ['Il approche la trésorerie produite par le métier.', 'Il permet de comparer des sociétés qui n’amortissent pas leurs équipements au même rythme.'],
    trap: 'Il ignore les investissements à refaire : une usine vieillissante peut afficher un bel EBITDA.',
    where: FUNDAMENTALS,
  },
  {
    id: 'resultat-net', term: 'Résultat net', aka: ['Bénéfice net'], category: 'comptes',
    definition: 'Ce qui reste à la fin, une fois toutes les charges, les intérêts et l’impôt payés.',
    better: 'haut',
    read: ['C’est lui qui finance le dividende et qui sert à calculer le PER.', 'Regarde sa régularité sur plusieurs années, et méfie-toi des éléments exceptionnels.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'marge-nette', term: 'Marge nette', category: 'comptes',
    definition: 'Ce qui reste en bénéfice sur 100 francs de ventes.',
    formula: 'Résultat net ÷ chiffre d’affaires × 100',
    better: 'haut',
    read: ['Elle dépend beaucoup du métier : quelques pour cent dans la distribution, 15 à 25 % dans les télécoms.', 'Une marge qui s’érode d’année en année signale une concurrence plus dure ou des coûts qui montent.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'marge-exploitation', term: 'Marge d’exploitation', category: 'comptes',
    definition: 'Ce que le métier dégage sur 100 francs de ventes, avant intérêts et impôt.',
    formula: 'Résultat d’exploitation ÷ chiffre d’affaires × 100',
    better: 'haut',
    read: ['Elle mesure l’efficacité du métier, sans l’effet de la dette ni de la fiscalité.', 'À comparer entre sociétés d’un même secteur.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'roe', term: 'ROE', aka: ['Rentabilité des capitaux propres', 'Return on equity'], category: 'comptes',
    definition: 'Ce que l’entreprise gagne avec l’argent de ses actionnaires.',
    formula: 'Résultat net ÷ capitaux propres × 100',
    better: 'haut', betterNote: 'Au-dessus de 15 %, l’argent des actionnaires travaille bien.',
    read: ['Sous 8 % : faible, proche de ce que rapporte une obligation d’État.', 'Entre 10 et 15 % : correct.', 'Au-dessus de 15 à 20 % : très bon.'],
    trap: 'Un ROE très élevé peut venir d’une dette lourde (peu de capitaux propres) et non d’un bon métier. Regarde l’endettement à côté.',
    where: FUNDAMENTALS,
  },
  {
    id: 'roa', term: 'ROA', aka: ['Rentabilité des actifs', 'Return on assets'], category: 'comptes',
    definition: 'Ce que l’entreprise gagne avec l’ensemble de ce qu’elle possède.',
    formula: 'Résultat net ÷ total de l’actif × 100',
    better: 'haut',
    read: ['Il ne dépend pas de l’endettement, contrairement au ROE.', 'Pour une banque, 1 à 2 % est déjà un bon niveau, car son actif est très grand.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'capitaux-propres', term: 'Capitaux propres', aka: ['Actif net', 'fonds propres'], category: 'comptes',
    definition: 'Ce qui appartient aux actionnaires : ce que l’entreprise possède, moins ce qu’elle doit.',
    better: 'haut',
    read: ['Ils grossissent quand l’entreprise garde une partie de ses bénéfices.', 'Négatifs : les dettes dépassent les actifs, situation très fragile.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'endettement', term: 'Endettement net', aka: ['Dette nette', 'gearing'], category: 'comptes',
    definition: 'Les dettes financières moins la trésorerie disponible, souvent rapportées aux capitaux propres.',
    formula: '(Dettes financières − trésorerie) ÷ capitaux propres × 100',
    better: 'bas', betterNote: 'Moins de dette, c’est plus de résistance en cas de coup dur ou de hausse des taux.',
    read: ['Négatif : l’entreprise a plus de trésorerie que de dettes financières. Cela ne veut pas dire qu’elle ne doit rien : ses dettes d’exploitation (fournisseurs, État) n’y sont pas comptées.', 'Sous 50 % : dette confortable.', 'Au-dessus de 100 % : la dette dépasse les fonds propres.', 'Ne se lit pas ainsi pour une banque.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'bfr', term: 'Besoin en fonds de roulement', aka: ['BFR'], category: 'comptes',
    definition: 'L’argent immobilisé dans les stocks et les factures clients non encore payées, moins ce que l’entreprise doit à ses fournisseurs.',
    better: 'bas',
    read: ['Un BFR qui gonfle plus vite que les ventes mange la trésorerie, même si le bénéfice est bon.', 'Négatif (la distribution, par exemple) : les clients paient avant que l’entreprise ne règle ses fournisseurs.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'flux-tresorerie-disponible', term: 'Flux de trésorerie disponible', aka: ['Free cash flow', 'FCF', 'flux libre'], category: 'comptes',
    definition: 'L’argent réellement encaissé par l’activité, une fois les investissements payés.',
    formula: 'Trésorerie d’exploitation − investissements',
    better: 'haut',
    read: ['C’est avec lui que se paient les dividendes et que se rembourse la dette.', 'Un bénéfice élevé sans flux disponible mérite une explication.', 'À l’inverse, un flux très élevé obtenu en retardant le paiement des factures ne se répétera pas : regarde d’où il vient.'],
    example: 'SDSC en 2025 : flux libre de 55,5 milliards, mais il vient des dettes d’exploitation qui ont gonflé de 79 milliards. Sans cet effet, il serait négatif (−20 milliards).',
    where: FUNDAMENTALS,
  },
  {
    id: 'cagr', term: 'Croissance annuelle moyenne', aka: ['CAGR', 'TCAM'], category: 'comptes',
    definition: 'Le rythme annuel régulier qui aurait mené du premier chiffre au dernier.',
    formula: '(Valeur finale ÷ valeur initiale)^(1 ÷ nombre d’années) − 1',
    better: 'haut',
    read: ['Elle lisse les bonnes et les mauvaises années pour donner une tendance.', 'Elle dépend beaucoup des années de départ et d’arrivée choisies.'],
    where: FUNDAMENTALS,
  },

  {
    id: 'unites', term: 'Md, M, FCFA', aka: ['Milliard', 'million', 'unités'], category: 'comptes',
    definition: 'Les abréviations des montants : M pour million, Md pour milliard de francs CFA.',
    read: [
      '1 Md = 1 000 M = 1 000 000 000 FCFA.',
      'Les rapports publient souvent en millions ou en milliers de francs : vérifie l’unité en tête de tableau avant de comparer.',
      'Une marge de 0,01 % au lieu de 0,85 % vient presque toujours d’un mélange d’unités.',
    ],
  },
  {
    id: 'compte-resultat', term: 'Compte de résultat', category: 'comptes',
    definition: 'Le film de l’année : tout ce que l’entreprise a vendu, tout ce qu’elle a dépensé, et ce qui reste.',
    read: [
      'Il se lit de haut en bas : chiffre d’affaires, puis valeur ajoutée, excédent brut, résultat d’exploitation, résultat financier, impôt, résultat net.',
      'Chaque ligne retire une famille de dépenses : on voit ainsi à quelle étape l’argent se perd.',
      'Il couvre une période (un an, un semestre), alors que le bilan est une photo à une date.',
    ],
    example: 'SDSC 2025 : 92 milliards de ventes, 40,5 de valeur ajoutée, 4,3 d’excédent brut, −2,3 de résultat d’exploitation, +7,1 de résultat financier, 0,78 de résultat net.',
    where: STATEMENTS,
  },
  {
    id: 'valeur-ajoutee', term: 'Valeur ajoutée', aka: ['Taux de valeur ajoutée'], category: 'comptes',
    definition: 'La richesse créée par l’entreprise : ses ventes, moins ce qu’elle a acheté à l’extérieur pour les réaliser.',
    formula: 'Chiffre d’affaires − achats et services extérieurs',
    better: 'haut',
    read: [
      'Elle sert ensuite à payer les salariés, l’usure du matériel, les banques, l’État et enfin les actionnaires.',
      'Le taux de valeur ajoutée (valeur ajoutée ÷ chiffre d’affaires) dit combien l’entreprise transforme elle-même.',
    ],
    example: 'SDSC 2025 : 40,47 milliards de valeur ajoutée pour 92 milliards de ventes, soit 44 %.',
    trap: 'Ce taux est parfois appelé à tort « marge brute ». Ce n’est pas un bénéfice : les salaires ne sont pas encore payés.',
    where: STATEMENTS,
  },
  {
    id: 'charges-personnel', term: 'Charges de personnel', aka: ['Masse salariale', 'charges de personnel / valeur ajoutée'], category: 'comptes',
    definition: 'Les salaires et cotisations. Rapportées à la valeur ajoutée, elles disent quelle part de la richesse créée va aux salariés.',
    formula: 'Charges de personnel ÷ valeur ajoutée × 100',
    better: 'bas', betterNote: 'Plus cette part est basse, plus il reste pour investir, rembourser et rémunérer l’actionnaire.',
    read: [
      'Autour de 50 à 60 % : équilibre courant.',
      'Au-dessus de 80 % : il ne reste presque rien une fois les salaires payés.',
      'Normal qu’elle soit élevée dans les métiers de main-d’œuvre (manutention, services).',
    ],
    example: 'SDSC 2025 : 36,21 ÷ 40,47 = 89 %. Sur 100 FCFA de richesse créée, 89 vont aux salaires.',
    where: STATEMENTS,
  },
  {
    id: 'amortissements', term: 'Amortissements et provisions', aka: ['Dotations'], category: 'comptes',
    definition: 'L’usure des machines et des bâtiments, étalée sur leur durée de vie, plus l’argent mis de côté pour des pertes probables.',
    read: [
      'Ce ne sont pas des sorties d’argent dans l’année : l’argent est sorti le jour de l’achat.',
      'Ils montent après de gros investissements, et pèsent sur le résultat pendant des années.',
      'Une forte hausse des provisions signale des clients douteux ou des litiges.',
    ],
    example: 'SDSC : 6,41 milliards en 2024, 9,04 en 2025. Cette hausse suffit à faire passer le résultat d’exploitation sous zéro.',
    where: STATEMENTS,
  },
  {
    id: 'resultat-financier', term: 'Résultat financier', aka: ['Produits financiers', 'dividendes de filiales'], category: 'comptes',
    definition: 'Ce que rapportent les placements et les filiales, moins les intérêts payés sur les emprunts.',
    read: [
      'Il ne vient pas du métier : il dépend des dividendes que les filiales veulent bien verser et des taux.',
      'Un bénéfice qui repose surtout sur lui est moins sûr qu’un bénéfice tiré de l’exploitation.',
    ],
    example: 'SDSC : 20,9 milliards en 2024, 7,1 en 2025. C’est cette baisse, et non celle des ventes, qui explique la chute du bénéfice.',
    trap: 'Juger une entreprise sur son résultat net sans voir que le métier lui-même ne gagne rien.',
    where: STATEMENTS,
  },
  {
    id: 'impot-resultat', term: 'Impôt sur le résultat', aka: ['Taux d’impôt apparent'], category: 'comptes',
    definition: 'L’impôt payé sur le bénéfice. Le taux apparent le compare au bénéfice avant impôt.',
    formula: 'Impôt ÷ résultat avant impôt × 100',
    read: [
      'Il tourne normalement autour du taux légal du pays (25 à 30 % environ).',
      'Un taux très éloigné mérite une explication : redressement, impôt minimum, revenus exonérés (dividendes de filiales).',
    ],
    example: 'SDSC 2025 : 3,94 milliards d’impôt pour 4,73 de bénéfice avant impôt, soit 83 %. L’impôt a absorbé presque tout le gain.',
    where: STATEMENTS,
  },
  {
    id: 'caf', term: 'Capacité d’autofinancement', aka: ['CAF', 'cash-flow'], category: 'comptes',
    definition: 'L’argent que l’activité a réellement dégagé dans l’année, avant de payer les investissements et les dividendes.',
    formula: 'Résultat net + amortissements et provisions (pour l’essentiel)',
    better: 'haut',
    read: [
      'C’est ce qui permet d’investir et de verser un dividende sans emprunter.',
      'Une trésorerie qui monte alors qu’elle baisse vient d’ailleurs : emprunt, ou factures non payées.',
    ],
    example: 'SDSC : 24,9 milliards en 2024, 7,5 en 2025, alors que la trésorerie a bondi. Le signe que cette hausse ne vient pas des gains.',
    where: STATEMENTS,
  },
  {
    id: 'couverture-interets', term: 'Couverture des intérêts', category: 'comptes',
    definition: 'Le nombre de fois où ce que gagne le métier couvre les intérêts de la dette.',
    formula: 'Résultat d’exploitation ÷ charges d’intérêts',
    better: 'haut', betterNote: 'Au-dessus de 3, les intérêts se paient sans peine.',
    read: ['Au-dessus de 5 : très confortable.', 'Entre 1 et 3 : fragile.', 'Sous 1 ou négatif : le métier ne gagne pas de quoi payer ses intérêts.'],
    example: 'SDSC 2025 : 5,43 si l’on part de l’excédent brut, mais −2,89 avec le résultat d’exploitation. Les intérêts sont payés grâce aux autres revenus et à la trésorerie.',
    trap: 'Le même nom recouvre deux calculs. Celui qui part de l’excédent brut ignore l’usure du matériel et flatte le résultat.',
    where: STATEMENTS,
  },
  {
    id: 'roic', term: 'Rentabilité des capitaux investis', aka: ['ROIC', 'ROCE'], category: 'comptes',
    definition: 'Ce que le métier rapporte sur tout l’argent engagé dans l’activité, qu’il vienne des actionnaires ou des prêteurs.',
    formula: 'Résultat d’exploitation après impôt ÷ (capitaux propres + dettes financières)',
    better: 'haut', betterNote: 'Elle doit dépasser le coût de l’argent, sinon l’entreprise détruit de la valeur.',
    read: ['Au-dessus de 10 % : bon.', 'Sous 5 % : le métier rapporte moins qu’un placement sûr.', 'Négative : l’exploitation perd de l’argent.'],
    where: FUNDAMENTALS,
  },
  {
    id: 'dupont', term: 'Décomposition DuPont', category: 'comptes',
    definition: 'Le ROE découpé en trois questions : combien je garde sur chaque vente, combien je vends avec ce que je possède, combien je fonctionne avec l’argent des autres.',
    formula: 'ROE = marge nette × rotation de l’actif × levier',
    read: [
      'Elle dit pourquoi le ROE monte ou baisse, pas seulement de combien.',
      'Un ROE tiré par la marge est sain ; tiré par le levier, il est plus risqué.',
    ],
    example: 'SDSC 2025 : 0,85 % × 0,35 × 3,56 ≈ 1,08 %. En 2024 : 24,6 % × 0,46 × 2,44 ≈ 27,3 %. Toute la chute vient de la marge.',
    where: FUNDAMENTALS,
  },
  {
    id: 'rotation-actif', term: 'Rotation de l’actif', category: 'comptes',
    definition: 'Les ventes réalisées pour chaque franc que l’entreprise possède.',
    formula: 'Chiffre d’affaires ÷ total de l’actif',
    better: 'haut',
    read: ['Élevée (au-dessus de 1) : commerce, distribution.', 'Faible (sous 0,5) : métiers lourds en équipements, ou actif gonflé par de la trésorerie et des créances.'],
    example: 'SDSC : 0,46 en 2024, 0,35 en 2025. L’actif a grossi de 71 milliards sans que les ventes suivent.',
    where: FUNDAMENTALS,
  },

  // ------------------------------------------------------------------ Bilan et solidité
  {
    id: 'bilan', term: 'Bilan', aka: ['Actif', 'passif'], category: 'bilan',
    definition: 'La photo de l’entreprise à une date : à gauche ce qu’elle possède ou attend (l’actif), à droite d’où vient l’argent (le passif).',
    read: [
      'Les deux totaux sont toujours égaux : chaque franc possédé a été financé par quelqu’un.',
      'L’actif va du plus durable (bâtiments, machines) au plus disponible (trésorerie).',
      'Le passif va de l’argent des actionnaires aux dettes à payer bientôt.',
      'Un total qui gonfle n’est pas forcément une bonne nouvelle : regarde ce qui l’a fait gonfler.',
    ],
    example: 'SDSC : total de 188 milliards fin 2024, 259 fin 2025. La hausse vient surtout de la trésorerie à l’actif et des dettes d’exploitation au passif.',
    where: STATEMENTS,
  },
  {
    id: 'immobilisations', term: 'Immobilisations', aka: ['Corporelles', 'incorporelles', 'financières', 'actif immobilisé'], category: 'bilan',
    definition: 'Ce que l’entreprise garde pour travailler pendant des années.',
    read: [
      'Corporelles : terrains, bâtiments, engins, machines.',
      'Incorporelles : logiciels, licences, marques, concessions.',
      'Financières : parts dans des filiales, prêts et dépôts à long terme.',
      'Une forte hausse signale des investissements : les amortissements suivront les années d’après.',
    ],
    example: 'SDSC : immobilisations corporelles passées de 40,8 à 54,7 milliards en 2025, soit environ 14 milliards d’équipements en plus.',
    where: STATEMENTS,
  },
  {
    id: 'stocks', term: 'Stocks', category: 'bilan',
    definition: 'Les marchandises, matières et produits que l’entreprise détient en attendant de les vendre ou de les utiliser.',
    better: 'depend', betterNote: 'Assez pour ne pas manquer, pas trop pour ne pas immobiliser l’argent.',
    read: ['Des stocks qui montent plus vite que les ventes signalent des invendus.', 'Presque nuls dans les services ; essentiels dans l’industrie et la distribution.'],
    where: STATEMENTS,
  },
  {
    id: 'creances', term: 'Créances', aka: ['Créances clients', 'délai de recouvrement'], category: 'bilan',
    definition: 'L’argent que des clients ou d’autres doivent à l’entreprise : des ventes faites mais pas encore encaissées.',
    formula: 'Délai en jours = créances ÷ chiffre d’affaires × 365',
    better: 'bas', betterNote: 'Moins il y en a, plus vite les ventes deviennent de l’argent.',
    read: [
      '30 à 90 jours de ventes : délai courant.',
      'Au-delà de 180 jours : l’encaissement traîne, ou le poste contient autre chose que des clients (avances à des sociétés du groupe, par exemple).',
      'Une créance qui ne sera jamais payée devient une perte.',
    ],
    example: 'SDSC 2025 : 117 milliards de créances pour 92 milliards de ventes, soit environ 464 jours. Plus d’un an de ventes en attente : la composition de ce poste est à vérifier.',
    where: STATEMENTS,
  },
  {
    id: 'tresorerie', term: 'Trésorerie', aka: ['Trésorerie active', 'trésorerie passive', 'disponibilités'], category: 'bilan',
    definition: 'L’argent disponible tout de suite : comptes en banque, caisse, placements à court terme.',
    better: 'haut',
    read: [
      'Trésorerie active : ce que l’entreprise a en banque (à l’actif).',
      'Trésorerie passive : ses découverts et crédits à très court terme (au passif). Elle compte comme une dette.',
      'Plus de trésorerie ne veut pas dire plus de richesse : regarde si elle vient des gains, d’un emprunt ou de factures non payées.',
    ],
    example: 'SDSC : 21,2 milliards fin 2024, 76,8 fin 2025. Dans le même temps les dettes d’exploitation ont pris 79 milliards : l’argent est en banque parce qu’il n’a pas encore été payé.',
    trap: 'Si tu ne paies pas tes factures ce mois-ci, ton compte est plus rempli, mais tu n’es pas plus riche.',
    where: STATEMENTS,
  },
  {
    id: 'situation-nette', term: 'Situation nette', aka: ['Autres capitaux propres'], category: 'bilan',
    definition: 'Le cœur des capitaux propres : le capital apporté par les actionnaires, les réserves et le résultat de l’année.',
    better: 'haut',
    read: [
      'Elle monte quand l’entreprise garde ses bénéfices, baisse quand elle perd ou distribue plus qu’elle ne gagne.',
      'Les « autres capitaux propres » (subventions, provisions réglementées) s’y ajoutent pour former les capitaux propres.',
    ],
    example: 'SDSC : 77,1 milliards fin 2024, 72,9 fin 2025. Elle a baissé car le dividende versé a dépassé le bénéfice de l’année.',
    where: STATEMENTS,
  },
  {
    id: 'dettes-financieres', term: 'Dettes financières', aka: ['Emprunts'], category: 'bilan',
    definition: 'L’argent emprunté aux banques ou sur le marché, qui coûte des intérêts et se rembourse à date fixe.',
    formula: 'Souvent rapportées aux capitaux propres : dettes financières ÷ capitaux propres',
    better: 'bas',
    read: [
      'Sous 0,5 fois les capitaux propres : endettement faible.',
      'Au-dessus de 1 : l’entreprise doit plus aux prêteurs qu’elle ne possède en propre.',
      'Elles ne disent pas tout ce que l’entreprise doit : les dettes d’exploitation n’en font pas partie.',
    ],
    example: 'SDSC 2025 : 8,2 milliards pour 73 milliards de capitaux propres, soit 0,11. Très peu d’emprunts.',
    where: STATEMENTS,
  },
  {
    id: 'dettes-exploitation', term: 'Dettes d’exploitation', aka: ['Dettes fournisseurs', 'dettes fiscales et sociales', 'passif circulant'], category: 'bilan',
    definition: 'Les sommes dues dans le cours normal de l’activité et pas encore payées : fournisseurs, impôts, cotisations, avances reçues de clients.',
    better: 'depend', betterNote: 'C’est un crédit gratuit tant qu’il reste régulier ; un gonflement brutal est un signal à comprendre.',
    read: [
      'Elles ne portent pas d’intérêts, mais elles devront être payées, souvent dans l’année.',
      'Quand elles montent, la trésorerie monte d’autant : l’argent reste en banque en attendant le paiement.',
      'À comparer aux créances et à la trésorerie : l’entreprise a-t-elle de quoi les régler ?',
    ],
    example: 'SDSC : 96,4 milliards fin 2024, 175,7 fin 2025 (+79 milliards). C’est presque deux années de ventes, et la vraie source de la hausse de trésorerie.',
    trap: 'Conclure « pas de dette » parce que les dettes financières sont faibles. Ici l’entreprise doit 21 fois plus à ses fournisseurs et à l’État qu’à ses banques.',
    where: STATEMENTS,
  },
  {
    id: 'dette-nette-ebe', term: 'Dette nette / excédent brut', aka: ['Dette nette / EBITDA', 'levier d’endettement'], category: 'bilan',
    definition: 'Le nombre d’années d’excédent d’exploitation qu’il faudrait pour rembourser la dette financière, trésorerie déduite.',
    formula: '(Dettes financières + trésorerie passive − trésorerie) ÷ excédent brut d’exploitation',
    better: 'bas',
    read: ['Sous 2 : dette légère.', 'Entre 2 et 4 : à surveiller.', 'Au-dessus de 4 : lourde.', 'Négatif : la trésorerie dépasse la dette financière.'],
    example: 'SDSC 2025 : (8,23 + 2,00 − 76,78) = −66,55 milliards de dette nette, soit −15,6 fois l’excédent brut. Oublier la trésorerie passive donnerait −68,55.',
    where: FUNDAMENTALS,
  },
  {
    id: 'liquidite-generale', term: 'Liquidité générale', aka: ['Ratio de liquidité', 'current ratio'], category: 'bilan',
    definition: 'Ce que l’entreprise a de disponible ou à recevoir bientôt, comparé à ce qu’elle doit payer bientôt.',
    formula: '(Stocks + créances + trésorerie) ÷ dettes à court terme',
    better: 'haut', betterNote: 'Au-dessus de 1,5, elle peut payer ses échéances même si des clients tardent.',
    read: ['Au-dessus de 1,5 : confortable.', 'Entre 1 et 1,2 : marge de sécurité mince.', 'Sous 1 : elle ne peut pas tout payer sans emprunter ou vendre.'],
    example: 'SDSC : 1,33 en 2024, 1,10 en 2025. Elle a 110 FCFA disponibles ou à recevoir pour 100 FCFA à payer.',
    trap: 'À ne pas confondre avec la liquidité du titre en bourse, qui mesure la facilité à revendre l’action.',
    where: FUNDAMENTALS,
  },
  {
    id: 'levier', term: 'Levier financier', aka: ['Actif / situation nette', 'effet de levier'], category: 'bilan',
    definition: 'Le nombre de francs d’actif que l’entreprise fait tourner pour chaque franc qui lui appartient.',
    formula: 'Total de l’actif ÷ capitaux propres',
    better: 'bas', betterNote: 'Un levier bas laisse plus de marge en cas de mauvaise année.',
    read: [
      'Levier de 2 : la moitié de l’actif est financée par l’argent des autres.',
      'Il amplifie le ROE quand tout va bien, et les pertes quand tout va mal.',
      'Naturellement très élevé dans les banques.',
    ],
    example: 'SDSC : 2,44 en 2024, 3,56 en 2025. Le levier a monté parce que les dettes d’exploitation ont gonflé, pas parce que l’entreprise a emprunté.',
    where: FUNDAMENTALS,
  },
  {
    id: 'autonomie-financiere', term: 'Autonomie financière', aka: ['Capitaux propres / total du bilan'], category: 'bilan',
    definition: 'La part de ce que l’entreprise possède qui est financée par son propre argent.',
    formula: 'Capitaux propres ÷ total du bilan × 100',
    better: 'haut',
    read: ['Au-dessus de 40 % : solide.', 'Entre 20 et 30 % : dépendante de ses créanciers.', 'Sous 20 % : fragile (hors banques).'],
    example: 'SDSC : 41 % fin 2024, 28 % fin 2025.',
    where: FUNDAMENTALS,
  },

  // ------------------------------------------------------------------ Performance et risque
  {
    id: 'variation', term: 'Variation', category: 'performance',
    definition: 'L’écart en pourcentage entre deux cours : en général le cours du jour et la clôture précédente.',
    formula: '(Cours − cours précédent) ÷ cours précédent × 100',
    read: ['À la BRVM, une action ne peut pas varier de plus de 7,5 % en une séance.', 'Une variation ne s’apprécie qu’avec le volume : +5 % sur dix titres échangés ne dit presque rien.'],
    where: DASHBOARD,
  },
  {
    id: 'performance-periode', term: 'Performance sur la période', category: 'performance',
    definition: 'Ce que le cours a gagné ou perdu entre le début et la fin de la période choisie.',
    formula: '(Dernier cours − premier cours) ÷ premier cours × 100',
    better: 'haut',
    read: ['Elle dépend entièrement des dates choisies : change la période et l’histoire change.', 'Sans les dividendes, elle sous-estime ce qu’ont rapporté les valeurs de rendement.'],
    where: DASHBOARD,
  },
  {
    id: 'volatilite', term: 'Volatilité', category: 'performance',
    definition: 'L’ampleur habituelle des mouvements du cours : la mesure la plus courante du risque.',
    better: 'bas', betterNote: 'Moins le cours s’agite, moins tu risques de devoir vendre au mauvais moment.',
    read: ['Volatilité faible : cours régulier, typique des grandes valeurs de rendement.', 'Volatilité forte : gains et pertes possibles plus grands.', 'Elle mesure l’agitation, pas le sens : un titre qui monte fort est volatil lui aussi.'],
    trap: 'À la BRVM, un titre peu échangé peut paraître calme simplement parce qu’il ne cote pas. Regarde la liquidité à côté.',
    where: DASHBOARD,
  },
  {
    id: 'drawdown', term: 'Baisse maximale', aka: ['Drawdown', 'perte maximale', 'repli maximal'], category: 'performance',
    definition: 'La plus forte chute subie entre un sommet et le creux qui a suivi.',
    better: 'bas',
    read: ['Elle répond à la question : « combien aurais-je perdu en achetant au pire moment ? »', 'Une baisse de 50 % demande ensuite une hausse de 100 % pour revenir au point de départ.'],
    where: DASHBOARD,
  },
  {
    id: 'sharpe', term: 'Ratio de Sharpe', category: 'performance',
    definition: 'Le rendement obtenu pour chaque unité de risque prise.',
    formula: '(Rendement du titre − rendement sans risque) ÷ volatilité',
    better: 'haut', betterNote: 'Plus il est élevé, mieux le risque a été payé.',
    read: ['Négatif : un placement sans risque aurait fait mieux.', 'Entre 0 et 1 : rendement modeste au regard des secousses.', 'Au-dessus de 1 : bon. Au-dessus de 2 : excellent.'],
    where: DASHBOARD,
  },
  {
    id: 'beta', term: 'Bêta', category: 'performance',
    definition: 'La sensibilité du titre aux mouvements du marché dans son ensemble.',
    better: 'depend', betterNote: 'Élevé si tu veux amplifier une hausse du marché, bas si tu cherches à t’en protéger.',
    read: ['Bêta de 1 : le titre bouge comme le marché.', 'Au-dessus de 1 : il amplifie les mouvements.', 'En dessous de 1 : il les amortit.', 'Proche de 0 : il vit sa vie indépendamment du marché.'],
    where: DASHBOARD,
  },
  {
    id: 'correlation', term: 'Corrélation', category: 'performance',
    definition: 'À quel point deux séries bougent ensemble, de −1 à +1.',
    read: ['Proche de +1 : elles montent et baissent ensemble.', 'Proche de 0 : aucun lien.', 'Proche de −1 : l’une monte quand l’autre baisse.', 'Des titres peu corrélés entre eux réduisent le risque d’un portefeuille.'],
    trap: 'Une corrélation ne prouve pas une cause, et sur peu de mois elle peut être due au hasard.',
    where: FACTORS,
  },
  {
    id: 'force-relative', term: 'Force relative', category: 'performance',
    definition: 'La performance du titre comparée à celle du marché ou de son secteur sur la même période.',
    better: 'haut',
    read: ['Au-dessus de l’indice : le titre fait mieux que le marché.', 'Un titre qui baisse moins que le marché pendant une baisse montre de la résistance.', 'À ne pas confondre avec le RSI, qui ne compare le titre qu’à lui-même.'],
    where: DASHBOARD,
  },
  {
    id: 'percentile', term: 'Percentile', aka: ['Position dans l’historique'], category: 'performance',
    definition: 'La place d’une valeur parmi toutes celles observées : au 90e percentile, elle dépasse 90 % des observations passées.',
    read: ['PER au 90e percentile de son historique : la société est chère par rapport à ses propres habitudes.', 'Rendement au 10e percentile : il est bas par rapport à ce qu’il a été.'],
    where: INSIGHTS,
  },

  {
    id: 'correction-rallye', term: 'Correction et rallye', category: 'performance',
    definition: 'Un rallye est une hausse forte et rapide du marché ; une correction est la baisse qui la suit, sans remettre en cause la tendance de fond.',
    read: [
      'On parle de correction pour une baisse d’environ 10 à 20 % depuis un sommet.',
      'Au-delà de 20 %, on parle plutôt de marché baissier.',
      'Dans une correction, presque tous les titres reculent : regarde si le tien baisse plus ou moins que l’indice.',
    ],
    example: 'Fin 2026, la BRVM Composite passe de 545 à 481 points (−12 %) tout en restant à +39 % sur l’année : une correction après un rallye.',
    where: { label: 'Indices', to: '/indices' },
  },
  {
    id: 'saisonnalite', term: 'Saisonnalité', aka: ['Pic saisonnier'], category: 'performance',
    definition: 'La tendance d’un titre ou d’une activité à se répéter aux mêmes mois de l’année.',
    read: [
      'Les campagnes agricoles (cacao, anacarde), les périodes de dividendes et les fins d’année créent des habitudes.',
      'C’est une moyenne sur le passé : une année donnée peut s’en écarter complètement.',
    ],
    where: DASHBOARD,
  },

  // ------------------------------------------------------------------ Analyse technique
  {
    id: 'moyenne-mobile', term: 'Moyenne mobile', aka: ['SMA', 'MM20', 'MM50'], category: 'technique',
    definition: 'La moyenne des cours des dernières séances, recalculée chaque jour : elle lisse le bruit pour montrer la tendance.',
    read: ['Cours au-dessus de sa moyenne mobile : tendance haussière.', 'Moyenne courte (20 séances) : tendance récente. Moyenne longue (50 ou 200) : tendance de fond.', 'Elle est toujours en retard sur le cours : elle confirme, elle ne prévoit pas.'],
    where: DASHBOARD,
  },
  {
    id: 'croisement', term: 'Croisement de moyennes', aka: ['Golden cross', 'Death cross'], category: 'technique',
    definition: 'Le moment où une moyenne mobile courte passe au-dessus ou au-dessous d’une moyenne longue.',
    read: ['Courte au-dessus de la longue (croix dorée) : signal haussier.', 'Courte au-dessous (croix de la mort) : signal baissier.', 'Sur un titre qui oscille sans tendance, ces signaux se succèdent et se contredisent.'],
    where: SIGNALS,
  },
  {
    id: 'rsi', term: 'RSI', aka: ['Indice de force relative'], category: 'technique',
    definition: 'Un indicateur de 0 à 100 qui compare l’ampleur des hausses et des baisses récentes.',
    better: 'depend', betterNote: 'Ni trop haut ni trop bas : les extrêmes signalent un excès, pas une qualité.',
    read: ['Au-dessus de 70 : le titre a beaucoup monté, une pause est possible (suracheté).', 'En dessous de 30 : il a beaucoup baissé, un rebond est possible (survendu).', 'Entre les deux : pas de signal.'],
    trap: 'Un titre en forte tendance peut rester au-dessus de 70 pendant des semaines : vendre au premier dépassement fait souvent rater la hausse.',
    where: SIGNALS,
  },
  {
    id: 'macd', term: 'MACD', category: 'technique',
    definition: 'L’écart entre deux moyennes mobiles, comparé à sa propre moyenne (la ligne de signal) : il mesure l’élan de la tendance.',
    read: ['MACD au-dessus de sa ligne de signal : l’élan est haussier.', 'En dessous : il est baissier.', 'Le croisement des deux lignes est le signal le plus suivi.'],
    where: SIGNALS,
  },
  {
    id: 'bollinger', term: 'Bandes de Bollinger', category: 'technique',
    definition: 'Un couloir tracé autour de la moyenne mobile, d’autant plus large que le titre est agité.',
    read: ['Cours près de la bande haute : il est haut par rapport à ses habitudes récentes.', 'Près de la bande basse : il est bas.', 'Bandes qui se resserrent : le calme précède souvent un mouvement fort, sans dire dans quel sens.'],
    where: DASHBOARD,
  },
  {
    id: 'adx', term: 'ADX', category: 'technique',
    definition: 'La force de la tendance, de 0 à 100, sans dire si elle est haussière ou baissière.',
    better: 'depend',
    read: ['Sous 20 : pas de tendance, le titre oscille.', 'Au-dessus de 25 : tendance établie.', 'Au-dessus de 40 : tendance très forte.', 'Les signaux de croisement ne valent que si l’ADX confirme une tendance.'],
    where: DASHBOARD,
  },
  {
    id: 'atr', term: 'ATR', aka: ['Amplitude moyenne'], category: 'technique',
    definition: 'L’écart moyen entre le plus haut et le plus bas d’une séance : l’agitation quotidienne du titre, en FCFA.',
    better: 'bas',
    read: ['Il sert à placer un seuil de vente assez loin pour ne pas être déclenché par le bruit habituel.', 'Rapporté au cours, il permet de comparer l’agitation de deux titres.'],
    where: SIGNALS,
  },
  {
    id: 'obv', term: 'OBV', aka: ['On-balance volume'], category: 'technique',
    definition: 'Un cumul des volumes : ajoutés les jours de hausse, retirés les jours de baisse.',
    read: ['OBV qui monte avec le cours : les volumes confirment la hausse.', 'Cours qui monte alors que l’OBV baisse : la hausse manque d’acheteurs.'],
    where: DASHBOARD,
  },
  {
    id: 'vwap', term: 'VWAP', aka: ['Cours moyen pondéré par les volumes'], category: 'technique',
    definition: 'Le prix moyen réellement payé sur la période, chaque échange comptant selon sa taille.',
    read: ['Cours au-dessus du VWAP : les acheteurs récents sont en gain.', 'Acheter sous le VWAP, c’est payer moins cher que la moyenne du marché.'],
    where: DASHBOARD,
  },
  {
    id: 'divergence', term: 'Divergence', category: 'technique',
    definition: 'Le cours et un indicateur (souvent le RSI) qui ne racontent plus la même histoire.',
    read: ['Cours au plus haut mais RSI moins haut qu’avant : la hausse s’essouffle.', 'Cours au plus bas mais RSI moins bas : la baisse s’épuise.', 'C’est un avertissement, pas un signal de retournement à lui seul.'],
    where: SIGNALS,
  },
  {
    id: 'support-resistance', term: 'Support et résistance', category: 'technique',
    definition: 'Les niveaux de cours où le titre a déjà buté plusieurs fois, à la baisse (support) ou à la hausse (résistance).',
    read: ['Un support cède : la baisse peut s’accélérer.', 'Une résistance franchie avec du volume devient souvent un nouveau support.'],
    where: DASHBOARD,
  },
  {
    id: 'signal', term: 'Signal technique', aka: ['Achat', 'Vente', 'Neutre'], category: 'technique',
    definition: 'La synthèse que fait l’application de plusieurs indicateurs techniques pour un titre.',
    read: ['Il résume le comportement récent du cours, rien d’autre.', 'Il ne tient compte ni des comptes de l’entreprise ni des nouvelles.', 'Ce n’est pas un conseil d’investissement.'],
    where: SIGNALS,
  },

  {
    id: 'stochastique', term: 'Stochastique', aka: ['%K', '%D'], category: 'technique',
    definition: 'Un indicateur de 0 à 100 qui situe le dernier cours entre le plus bas et le plus haut des dernières séances (14 en général).',
    formula: '(Cours − plus bas) ÷ (plus haut − plus bas) × 100',
    better: 'depend',
    read: ['Au-dessus de 80 : le cours est en haut de sa fourchette récente (surachat).', 'Sous 20 : il est en bas (survente).', 'À 100 : il termine au plus haut de la période, une pause est possible.'],
    trap: 'Plus nerveux que le RSI : il atteint ses extrêmes très souvent, surtout sur un titre peu échangé.',
    where: SIGNALS,
  },
  {
    id: 'surachat-survente', term: 'Surachat et survente', category: 'technique',
    definition: 'Un titre est suracheté quand il a monté vite et fort, survendu quand il a baissé vite et fort.',
    read: ['Surachat : une pause ou un repli devient plus probable, pas certain.', 'Survente : un rebond devient plus probable, pas certain.', 'Ces mots décrivent la vitesse du mouvement, pas la valeur de l’entreprise.'],
    where: SIGNALS,
  },

  // ------------------------------------------------------------------ Marché et liquidité
  {
    id: 'cloture', term: 'Cours de clôture', category: 'marche',
    definition: 'Le dernier cours de la séance : celui qui sert de référence pour le lendemain et pour tous les calculs.',
    read: ['Tous les indicateurs quotidiens de l’application sont calculés sur lui.', 'Les cours relevés en séance sont provisoires jusqu’à la clôture.'],
    where: DASHBOARD,
  },
  {
    id: 'fixing', term: 'Fixing', category: 'marche',
    definition: 'Un cours unique établi en confrontant d’un coup tous les ordres d’achat et de vente accumulés.',
    read: ['Le prix retenu est celui qui permet d’échanger le plus de titres.', 'Une grosse part des échanges d’un titre peu liquide peut se faire au fixing.'],
    where: DASHBOARD,
  },
  {
    id: 'carnet-ordres', term: 'Carnet d’ordres', category: 'marche',
    definition: 'La liste des ordres d’achat et de vente en attente, avec leurs prix et leurs quantités.',
    read: ['Beaucoup de titres à l’achat et peu à la vente : pression acheteuse.', 'La BRVM ne publie que la photographie de fin de séance : l’application ne montre pas le carnet en continu.'],
    where: DASHBOARD,
  },
  {
    id: 'volume', term: 'Volume et valeur transigée', category: 'marche',
    definition: 'Le nombre de titres échangés pendant la séance, et la somme d’argent que cela représente.',
    better: 'haut', betterNote: 'Un volume élevé donne du poids au mouvement du cours et facilite la revente.',
    read: ['Une hausse sur fort volume est plus crédible qu’une hausse sur quelques titres.', 'Le volume publié en séance est un cumul depuis l’ouverture.'],
    where: RANKINGS,
  },
  {
    id: 'liquidite', term: 'Liquidité', category: 'marche',
    definition: 'La facilité à acheter ou revendre un titre rapidement, sans faire bouger son prix.',
    better: 'haut', betterNote: 'C’est ce qui te permet de sortir quand tu le décides.',
    read: ['Titre liquide : il cote tous les jours avec des volumes réguliers.', 'Titre peu liquide : plusieurs jours peuvent être nécessaires pour vendre, parfois avec une décote.', 'L’application donne un score de 0 à 100 et une estimation du délai de sortie.'],
    trap: 'C’est le risque le plus sous-estimé à la BRVM : une belle valorisation ne sert à rien si personne n’achète le jour où tu veux vendre.',
    where: INSIGHTS,
  },
  {
    id: 'fourchette', term: 'Fourchette', aka: ['Spread', 'écart achat-vente'], category: 'marche',
    definition: 'L’écart entre le meilleur prix proposé à l’achat et le meilleur prix demandé à la vente.',
    better: 'bas',
    read: ['Fourchette étroite : titre liquide, tu achètes et vends presque au même prix.', 'Fourchette large : tu perds cet écart dès l’achat.'],
    where: DASHBOARD,
  },
  {
    id: 'variation-limite', term: 'Variation limite', aka: ['Seuil de ±7,5 %'], category: 'marche',
    definition: 'À la BRVM, le cours d’une action ne peut pas s’écarter de plus de 7,5 % de sa clôture précédente en une séance.',
    read: ['Titre bloqué à la hausse : plus d’acheteurs que de vendeurs à ce prix, la hausse peut se poursuivre le lendemain.', 'Plusieurs séances de suite à la limite signalent une nouvelle forte.', 'À la limite, ton ordre peut ne pas être exécuté.'],
    where: INSIGHTS,
  },
  {
    id: 'largeur-marche', term: 'Largeur de marché', aka: ['Hausses contre baisses'], category: 'marche',
    definition: 'Le nombre de titres en hausse comparé au nombre de titres en baisse lors d’une séance.',
    read: ['Indice en hausse et majorité de titres en hausse : hausse saine.', 'Indice en hausse porté par deux ou trois grosses valeurs alors que la majorité baisse : hausse fragile.'],
    where: { label: 'Santé & secteurs', to: '/market-health' },
  },
  {
    id: 'indices', term: 'Indices BRVM', aka: ['BRVM Composite', 'BRVM 30', 'BRVM Prestige'], category: 'marche',
    definition: 'Des paniers d’actions dont l’évolution résume celle du marché ou d’un secteur.',
    read: ['BRVM Composite : toutes les actions cotées.', 'BRVM 30 : les trente valeurs les plus actives.', 'BRVM Prestige : les sociétés du compartiment Prestige.', 'Les grosses capitalisations y pèsent le plus : un indice peut monter alors que la plupart des titres baissent.'],
    where: { label: 'Indices', to: '/indices' },
  },
  {
    id: 'fractionnement', term: 'Fractionnement', aka: ['Division du nominal', 'split'], category: 'marche',
    definition: 'L’entreprise divise chaque action en plusieurs : tu as plus d’actions, chacune valant proportionnellement moins.',
    read: ['Ta richesse ne change pas le jour de l’opération.', 'Le cours baisse mécaniquement : ce n’est pas un krach.', 'Les anciens cours, dividendes et bénéfices par action doivent être ajustés pour rester comparables.'],
    where: ACTIONS,
  },
  {
    id: 'rotation', term: 'Rotation du capital', category: 'marche',
    definition: 'La part des actions de la société qui a changé de mains sur la période.',
    formula: 'Titres échangés ÷ nombre total d’actions × 100',
    better: 'haut',
    read: ['Rotation faible : les actionnaires gardent leurs titres, le marché est étroit.', 'Rotation soudain élevée : un changement d’actionnaires ou une nouvelle importante.'],
    where: RANKINGS,
  },

  {
    id: 'sgi', term: 'SGI', aka: ['Société de gestion et d’intermédiation', 'courtier'], category: 'marche',
    definition: 'La société agréée qui tient ton compte-titres et passe tes ordres à la BRVM. On ne peut pas acheter en bourse sans elle.',
    read: ['Elle prélève des frais à chaque ordre et pour la tenue du compte.', 'Elle peut conseiller, mais la décision reste la tienne.'],
  },
  {
    id: 'frais', term: 'Frais de courtage', aka: ['Commission', 'frais d’ordre'], category: 'marche',
    definition: 'Ce que tu paies à chaque achat et à chaque vente : commission de la SGI, part de la bourse et du dépositaire, taxes.',
    better: 'bas',
    read: [
      'Ils se paient deux fois : à l’achat et à la vente.',
      'À 1,2 % par ordre, un aller-retour coûte environ 2,4 % : le titre doit monter d’autant avant que tu ne gagnes quoi que ce soit.',
      'Ils pèsent surtout sur les opérations courtes et les petits montants.',
    ],
    where: { label: 'Mon Équipe BRVM', to: '/my-team' },
  },
  {
    id: 'obligation-etat', term: 'Obligation d’État', aka: ['Coupon', 'emprunt d’État'], category: 'marche',
    definition: 'Un prêt à un État, qui verse chaque année un intérêt fixe (le coupon) et rembourse à l’échéance.',
    read: [
      'C’est le point de comparaison de tout placement : moins risqué qu’une action, mais pas sans risque.',
      'Si une obligation rapporte plus que le dividende d’une action, l’action doit offrir autre chose : de la croissance.',
    ],
    example: 'Fin 2026, les obligations de l’État ivoirien servent environ 5,65 à 6 % ; le dividende de SDSC rapporte 3,6 %.',
    where: { label: 'Marché obligataire', to: '/bond-market' },
  },

  // ------------------------------------------------------------------ Facteurs externes
  {
    id: 'taux-directeur', term: 'Taux directeur de la BCEAO', category: 'facteurs',
    definition: 'Le prix auquel la banque centrale prête aux banques : il fixe le coût de l’argent dans toute la zone.',
    better: 'depend', betterNote: 'Une baisse aide les entreprises endettées et les actions de rendement ; une hausse fait l’inverse.',
    read: ['Taux en hausse : le crédit coûte plus cher, et les obligations concurrencent le dividende des actions.', 'Taux en baisse : l’inverse, ce qui soutient en général les cours.', 'Pour une banque, l’effet dépend de la structure de son bilan.'],
    where: FACTORS,
  },
  {
    id: 'dollar', term: 'Dollar en FCFA', category: 'facteurs',
    definition: 'Le FCFA est arrimé à l’euro : le dollar monte ou baisse donc en FCFA comme il le fait face à l’euro.',
    better: 'depend', betterNote: 'Un dollar fort avantage les exportateurs et pénalise les importateurs.',
    read: ['Dollar en hausse : les matières premières importées coûtent plus cher, les recettes d’exportation valent plus.', 'Les matières premières sont cotées en dollars : leur prix en FCFA bouge même si leur prix en dollars est stable.'],
    where: FACTORS,
  },
  {
    id: 'matieres-premieres', term: 'Cours des matières premières', category: 'facteurs',
    definition: 'Les prix mondiaux du cacao, du caoutchouc, de l’huile de palme, du pétrole, du cuivre… que certaines sociétés vendent ou achètent.',
    better: 'depend', betterNote: 'Favorable pour qui vend la matière, défavorable pour qui l’achète.',
    read: ['Ces prix bougent avant les résultats publiés : ils donnent un temps d’avance.', 'L’effet arrive avec quelques mois de décalage dans les comptes.', 'L’application les suit en FCFA, la monnaie dans laquelle les sociétés de la zone encaissent et paient.'],
    where: FACTORS,
  },
  {
    id: 'vent', term: 'Vent porteur, vent contraire', aka: ['Pression d’un facteur'], category: 'facteurs',
    definition: 'La lecture que fait l’application du mouvement récent d’un facteur pour une société ou un secteur.',
    read: ['Vent porteur : le facteur a bougé depuis trois mois dans le sens qui aide la société.', 'Vent contraire : dans le sens qui la pénalise.', 'À surveiller : mouvement net, mais d’effet incertain.', 'C’est une lecture économique générale : la colonne « Observé sur le cours » dit si le titre a réellement suivi.'],
    where: FACTORS,
  },

  // ------------------------------------------------------------------ Lire une analyse et décider
  {
    id: 'recommandation', term: 'Acheter, conserver, alléger, vendre', aka: ['Recommandation', 'renforcer'], category: 'decision',
    definition: 'Les mots par lesquels une analyse résume son avis sur un titre.',
    read: [
      'Acheter ou renforcer : le prix est jugé intéressant.',
      'Conserver : ne rien faire, ni acheter ni vendre.',
      'Alléger : vendre une partie de ses titres, pas tout.',
      'Vendre : sortir complètement.',
      'Ne pas acheter : attendre un meilleur prix ou de meilleurs résultats.',
    ],
    trap: 'Un avis vaut pour un prix et une date. « Alléger à 2 565 FCFA » ne dit rien à 1 800 FCFA.',
  },
  {
    id: 'scenarios', term: 'Scénarios et valeur pondérée', aka: ['Cours visé', 'objectif de cours', 'probabilité'], category: 'decision',
    definition: 'Plusieurs futurs possibles (mauvais, moyen, bon), chacun avec un prix et une chance d’arriver. La valeur pondérée en fait la moyenne.',
    formula: 'Somme de (cours visé × probabilité) de chaque scénario',
    read: [
      'Comme une météo : elle ne dit pas ce qui arrivera, elle pèse les possibilités.',
      'Compare la valeur pondérée au cours actuel : en dessous, le risque l’emporte sur l’espoir de gain.',
      'Les probabilités sont un jugement de l’auteur, pas une mesure.',
    ],
    example: '1 500 × 35 % + 2 300 × 45 % + 3 100 × 20 % = 2 180 FCFA, soit 15 % sous un cours de 2 565 FCFA.',
    trap: 'Ne retenir que le scénario favorable. Regarde d’abord ce que tu perds dans le mauvais.',
  },
  {
    id: 'catalyseur', term: 'Catalyseur', category: 'decision',
    definition: 'Un événement attendu qui peut faire bouger le cours : résultats, dividende, contrat, décision publique, campagne agricole.',
    read: ['Favorable ou défavorable : une analyse sérieuse liste les deux.', 'Un catalyseur connu de tous est souvent déjà dans le prix.', 'Plus de ventes ne veut pas toujours dire plus de bénéfice.'],
    where: { label: 'Tableau de bord entreprise (onglet Facteurs de marché)', to: '/company' },
  },
  {
    id: 'prise-benefices', term: 'Prise de bénéfices', category: 'decision',
    definition: 'Vendre après une hausse pour encaisser son gain. Quand beaucoup le font en même temps, le cours recule.',
    read: ['Elle explique bien des baisses qui suivent une forte hausse, sans mauvaise nouvelle.', 'Fréquente en fin d’année et après un détachement de dividende.'],
  },
  {
    id: 'speculation', term: 'Spéculation et seuil de sortie', aka: ['Stop', 'objectif', 'court terme'], category: 'decision',
    definition: 'Parier sur un mouvement rapide du cours, en fixant à l’avance le prix où l’on prend son gain et celui où l’on accepte sa perte.',
    read: [
      'L’objectif est le prix où tu vends pour encaisser ; le seuil de sortie, celui où tu vends pour limiter la perte.',
      'Un seuil n’est pas une garantie : une séance peut ouvrir bien plus bas, ou le titre rester bloqué à la baisse faute d’acheteurs.',
      'N’y mets que de l’argent que tu peux perdre.',
    ],
    example: 'Achat entre 2 050 et 2 150 FCFA, objectif 2 380, sortie sous 2 000 : tu vises environ +13 % en acceptant environ −5 %, avant frais.',
  },
  {
    id: 'limites-analyse', term: 'Limites et vérification des calculs', aka: ['Angle mort', 'points à vérifier'], category: 'decision',
    definition: 'La partie d’une analyse qui dit ce qu’on ne sait pas et ce qui a été recalculé.',
    read: [
      'Elle compte autant que le verdict : sans comptes récents, on juge sur le bulletin de l’an dernier.',
      'Un ratio dépend du cours utilisé : un PER calculé à 2 400 FCFA n’est plus le même à 2 565.',
      'Des chiffres relevés automatiquement dans des PDF sont à confirmer sur l’original.',
      'Peu de séances étudiées rendent les signaux techniques peu fiables.',
    ],
    where: { label: 'Fiabilité des données', to: '/data-reliability' },
  },

  // ------------------------------------------------------------------ Outils de l'application
  {
    id: 'backtest', term: 'Backtest', aka: ['Test sur le passé'], category: 'outils',
    definition: 'La simulation d’une règle d’achat et de vente sur les cours passés, pour voir ce qu’elle aurait donné.',
    read: ['Il permet d’écarter une règle qui n’a jamais marché.', 'Il se compare toujours à « acheter et garder » sur la même période.'],
    trap: 'Une règle qui a bien marché dans le passé n’est pas une promesse : à force d’essayer des réglages, on finit toujours par en trouver un qui colle au passé par hasard.',
    where: { label: 'Backtest marché', to: '/backtest' },
  },
  {
    id: 'score-composite', term: 'Score composite', category: 'outils',
    definition: 'Une note de 0 à 100 qui réunit plusieurs critères (valorisation, rendement, stabilité, liquidité…) pour classer les titres.',
    better: 'haut',
    read: ['Il sert à repérer des titres à étudier, pas à décider d’un achat.', 'Regarde toujours les notes par critère : un bon total peut cacher une liquidité très faible.'],
    where: INSIGHTS,
  },
  {
    id: 'screener', term: 'Screener', aka: ['Filtre de valeurs'], category: 'outils',
    definition: 'Un tri de toute la cote selon tes critères : rendement minimum, PER maximum, secteur, liquidité…',
    read: ['Il réduit la cote à une courte liste à étudier.', 'Des critères trop stricts ne laissent que des cas particuliers, souvent des anomalies de données.'],
    where: { label: 'Screener', to: '/screener' },
  },
  {
    id: 'nature-donnee', term: 'Observé, calculé, estimé', category: 'outils',
    definition: 'L’application signale la nature de chaque chiffre : relevé tel quel, déduit par un calcul, ou supposé.',
    read: ['Observé : publié par la BRVM ou par la société.', 'Calculé : obtenu par une formule à partir de données observées.', 'Estimé (carré orange) : une hypothèse raisonnable, à prendre avec prudence.'],
    where: DASHBOARD,
  },
]
