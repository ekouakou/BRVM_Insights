/**
 * Dictionnaire de l'investisseur : chaque indicateur affiché dans
 * l'application, expliqué en langage simple. Contenu fixe (aucun appel au
 * serveur) : il doit rester lisible même si les données sont en panne.
 */

export const GLOSSARY_CATEGORIES = [
  { id: 'valorisation', label: 'Valorisation', intro: 'L’action est-elle chère ou bon marché par rapport à ce que gagne et possède l’entreprise ?' },
  { id: 'dividende', label: 'Dividende', intro: 'Ce que l’action te verse en argent, et si l’entreprise peut continuer à le verser.' },
  { id: 'comptes', label: 'Comptes et rentabilité', intro: 'Ce que l’entreprise vend, gagne et doit : la matière première de toute analyse.' },
  { id: 'performance', label: 'Performance et risque', intro: 'Ce que le titre a rapporté, et les secousses qu’il a fallu supporter pour l’obtenir.' },
  { id: 'technique', label: 'Analyse technique', intro: 'Ce que racontent le cours et les volumes eux-mêmes. Des repères de comportement, jamais des certitudes.' },
  { id: 'marche', label: 'Marché et liquidité', intro: 'Comment se forme le cours à la BRVM, et si tu pourras revendre facilement.' },
  { id: 'facteurs', label: 'Facteurs externes', intro: 'Ce qui se passe hors de la bourse et finit dans les cours.' },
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
    id: 'ebitda', term: 'EBITDA', aka: ['Excédent brut d’exploitation', 'EBE'], category: 'comptes',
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
    read: ['Négatif : l’entreprise a plus de trésorerie que de dettes.', 'Sous 50 % : dette confortable.', 'Au-dessus de 100 % : la dette dépasse les fonds propres.', 'Ne se lit pas ainsi pour une banque.'],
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
    id: 'flux-tresorerie-disponible', term: 'Flux de trésorerie disponible', aka: ['Free cash flow', 'FCF'], category: 'comptes',
    definition: 'L’argent réellement encaissé par l’activité, une fois les investissements payés.',
    formula: 'Trésorerie d’exploitation − investissements',
    better: 'haut',
    read: ['C’est avec lui que se paient les dividendes et que se rembourse la dette.', 'Un bénéfice élevé sans flux disponible mérite une explication.'],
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
    id: 'drawdown', term: 'Baisse maximale', aka: ['Drawdown', 'perte maximale'], category: 'performance',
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
