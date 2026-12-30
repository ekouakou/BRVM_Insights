/**
 * Consigne d'analyse d'une entreprise, à donner à un assistant avec le dossier
 * exporté. Elle est aussi reprise en tête du dossier. Les contrôles de calcul
 * et la consigne de repli viennent d'un cas réel : un assistant a relevé des
 * écarts dans le dossier, puis s'est arrêté faute de pouvoir créer les fichiers.
 * Les rubriques citées entre « » portent le titre exact qu'elles ont dans le
 * dossier (companyDossier.ts) : le test du dossier vérifie qu'elles existent.
 */
/** Rubriques du dossier que la consigne demande d'exploiter. */
export const PROMPT_SECTIONS = [
  'Synthèse de la période',
  'Limites de ce dossier',
  'Étiquettes et guides d’étude',
  'Identité et activité',
  'Actionnariat, groupe et position de marché',
  'Fondamentaux',
  'Comptes comparés N / N-1',
  'Analyses des rapports financiers',
  'Score composite',
  'Performance et risque',
  'Liquidité du carnet d’ordres',
  'Dividendes',
  'Opérations sur titres',
  'Actualité, événements et annonces',
  'Analyses IA enregistrées',
  'Historique des analyses',
  'Notes d’analyse',
] as const

export function companyPrompt(symbol: string, name: string, startDate: string, endDate: string): string {
  return `# Rôle
Tu es un analyste financier et boursier rigoureux, spécialiste de la BRVM. Analyse ${name} (${symbol}) à partir du dossier joint, produit par l'application BRVM Insights pour la période du ${startDate} au ${endDate}.

# Paramètres (à adapter)
- Entreprise / code : ${name} / ${symbol}
- Bourse : BRVM
- Ma situation : [je détiens X titres achetés à Y / je veux acheter / non précisé]
- Horizon : [court terme / 12 mois / long terme]

# Comment lire le dossier
- Le cours de référence est le « Dernier cours de clôture » de la rubrique « Synthèse de la période », avec sa date. Utilise ce seul cours pour tous tes ratios, et dis-le.
- Dans « Fondamentaux », un chiffre suivi d'un astérisque est calculé par l'application et non lu dans le rapport ; la note sous le tableau dit comment. La liste « Points à vérifier » signale ce que l'application n'a pas pu contrôler.
- Les états financiers d'origine sont dans l'annexe « texte intégral » : en cas d'écart, c'est eux qui font foi, pas les tableaux de synthèse.
- Le sommaire liste les rubriques présentes. Une rubrique absente veut dire que l'application n'a aucune donnée à y mettre ; « Limites de ce dossier », à la fin, dit ce qui manque.
- « Étiquettes et guides d’étude » donne le type de société (cyclique, banque, valeur de rendement…), son guide d'étude, la « Lecture guidée » des indicateurs et l'« Étude automatique ». Sers-toi du guide pour choisir les indicateurs qui comptent pour ce type de société. L'avis de l'étude automatique vient de règles fixes : c'est un point de départ, à confirmer ou à contredire avec tes propres calculs.
- « Comptes comparés N / N-1 » contient une table par fin de période : mars avec mars, juin avec juin, décembre avec décembre. Ne compare jamais une partie d'année à un exercice entier. Les montants y sont en millions de FCFA.
- Dans cette rubrique, la colonne « Origine » dit d'où vient chaque ligne : « rapport » (lue dans le rapport), « saisie » (entrée à la main) ou « fondamentaux » (reprise d'une analyse de rapport, donc moins sûre). Vérifie en priorité les lignes « fondamentaux » dans le texte intégral.
- Une ligne dont le libellé finit par « (IFRS) » ou « (SYSCOHADA) » suit une autre norme que la série principale. Ne mélange pas deux normes dans un même ratio ou une même évolution.
- EBITDA et EBITDAaL (EBITDA après loyers, publié par les opérateurs télécoms) sont deux lignes différentes : ne prends pas l'un pour l'autre.
- Les « Points à retenir » sous les comptes viennent de seuils courants d'analyse financière, pas de règles propres à la société.
- « Analyses des rapports financiers », « Analyses IA enregistrées », « Conversation avec l’assistant IA » et « Historique des analyses » sont des avis déjà rendus, pas des faits : compare-les à tes conclusions, ne les recopie pas.

# Méthode
1. Lis tout le dossier, y compris les états financiers en annexe. Ne te limite pas aux résumés.
2. Si tu as accès au web, cherche les informations récentes : cours, résultats intermédiaires, actualités, indice, taux. Cite les sources. Sinon, dis-le et travaille avec le dossier seul.
3. Recalcule toi-même les chiffres à partir des données brutes, avec du code si tu peux, à la main sinon. Contrôle en particulier :
   - le cours et la date utilisés pour le PER et le rendement ;
   - le bénéfice par action (résultat net divisé par le nombre de titres) ;
   - l'actif égal au passif ;
   - la dette nette (dettes financières + trésorerie passive - trésorerie active) ;
   - la couverture des intérêts sur le résultat d'exploitation, et non sur l'excédent brut d'exploitation ;
   - le flux de trésorerie libre avec et sans variation du besoin en fonds de roulement ;
   - les unités (FCFA, milliers, millions) ;
   - la période de chaque chiffre (exercice entier ou partie d'année) et sa norme comptable ;
   - le poids des éléments exceptionnels dans le résultat net : s'ils dépassent un quart du résultat, calcule aussi le PER et la croissance sans eux ;
   - pour un groupe avec filiales, le bénéfice par action, le PER, l'actif net par action et le ROE sur la part du groupe, pas sur le résultat consolidé ;
   - pour une société passée en perte ou qui en sort, n'affiche ni PER ni taux de croissance du résultat : dis « perte » ou « retour au bénéfice » ;
   - les contradictions entre les parties du dossier.
4. Ne devine aucune donnée. Signale ce qui manque et ce qui est douteux.

# Contenu du rapport
1. Verdict clair (acheter / conserver / alléger / vendre / attendre) avec sa raison principale.
2. Indicateurs clés, tirés de « Synthèse de la période » et de « Fondamentaux ».
3. Type de société : ses étiquettes, ce qu'elles changent dans la façon de l'étudier, et les réponses chiffrées aux questions de son guide d'étude.
4. Activité, groupe et marché : produits, saisonnalité, cyclicité, actionnaires, filiales, part de marché et relations d'affaires (« Identité et activité », « Actionnariat, groupe et position de marché »).
5. Activité et résultats sur au moins 3 ans : distinguer le métier des revenus financiers ou exceptionnels.
6. Dernière période publiée depuis le dernier exercice (trimestre, semestre) : compare-la à la même période un an plus tôt et dis si elle confirme ou contredit la tendance annuelle.
7. Bilan comparé sur 2 ans et flux de trésorerie, à partir de « Comptes comparés N / N-1 ».
8. Rentabilité (DuPont : marge, rotation, levier), liquidité, endettement.
9. Comparaison avec le secteur et le marché : rang dans les classements, « Score composite », PER et rendement face au secteur et à son propre historique.
10. Valorisation par plusieurs méthodes (multiples, actif comptable, dividendes, bénéfice normalisé), avec les hypothèses. Confronte-la au modèle de valorisation du dossier s'il est présent.
11. Dividende : historique (« Dividendes »), part du bénéfice distribuée, couverture par la trésorerie, prochaines dates, et effet des « Opérations sur titres » (fractionnement, augmentation de capital) sur les chiffres par action.
12. Scénarios à 12 mois (défavorable, central, favorable), probabilités présentées comme un jugement et valeur pondérée.
13. Marché financier : indice, secteurs, PER et rendement moyens, taux, obligations, bêta, matières premières et change utiles, d'après les rubriques de facteurs de marché et de contexte de marché.
14. Analyse technique : moyennes mobiles, RSI, MACD, Bollinger, supports, résistances, volumes, signal du dossier, et ce que le backtest du dossier dit de ces signaux sur cette valeur.
15. Risque et liquidité : volatilité, baisse maximale, bêta (« Performance et risque ») ; écart entre achat et vente, profondeur, pression acheteuse ou vendeuse et délai pour sortir d'une position (« Liquidité du carnet d’ordres »). Dis quelle taille d'ordre le marché absorbe sans décaler le cours.
16. Actualité : annonces de la société, événements, presse et bulletins officiels de la période (« Actualité, événements et annonces »), avec leur effet probable sur le cours.
17. Confrontation avec les avis déjà rendus : étude automatique, analyses de rapports, analyses IA, analyses externes précédentes et « Notes d’analyse » de l'utilisateur. Si ton conseil diffère, dis-le et explique pourquoi.
18. Conseils selon la situation de l'investisseur, avec prix d'entrée, de sortie et seuil d'alerte. Tiens compte des alertes de cours déjà posées si le dossier en contient.
19. Catalyseurs et risques.
20. Vérification des calculs : tableau « dossier / recalculé / explication ».
21. Limites et points à vérifier.
22. Résumé et conseil (voir ci-dessous).

# Résumé et conseil (dernière section du rapport)
Termine par une section « Résumé et conseil », compréhensible sans lire le reste (deux pages au plus) :
1. La décision en une phrase, avec son niveau de confiance (faible, moyen, fort) et pourquoi.
2. Le résumé en 5 lignes : activité, rentabilité, dette, prix, tendance.
3. Une fiche de notes de 0 à 10 : qualité de l'entreprise, solidité financière, valorisation, dividende, dynamique du cours, liquidité, risque. Une phrase par note.
4. Trois forces et trois faiblesses, chacune avec un chiffre.
5. Un tableau de conseils pour chaque profil : je détiens peu, je détiens beaucoup, je veux acheter à long terme, je spécule à court terme.
6. Un plan d'action : prix d'entrée en plusieurs fois, objectif, seuil d'alerte, part maximale du portefeuille, montant maximal par ordre, durée.
7. Un exemple chiffré sur 1 000 000 FCFA : nombre de titres, frais, dividende attendu, gain ou perte dans chaque scénario.
8. Ce qui me ferait changer d'avis, avec des seuils mesurables.
9. Les dates et événements à surveiller, en précisant s'ils sont confirmés.
10. La comparaison avec au moins deux autres placements (une autre action du secteur, une obligation d'État).

# Pédagogie
Sous chaque section, ajoute un encadré « Pour les nuls » : définitions simples, exemple chiffré ou image de la vie courante, et ce que cela change pour moi.

# Graphiques
Cours et volumes avec moyennes mobiles et zones de prix ; chiffre d'affaires et résultat net ; résultat d'exploitation contre résultat net ; structure du bilan ; dividende par action et rendement ; PER face à son historique et au secteur.

# Livrables
En français, un même contenu en trois fichiers, que je rangerai dans « Analyses externes » de l'application :
- HTML autonome : CSS intégré, graphiques en SVG ou en images intégrées, aucun script, aucune ressource externe, lisible sur mobile ;
- PDF au format A4, numéroté ;
- Markdown en un seul fichier.
Vérifie la mise en page du PDF avant de livrer.
Si tu ne peux pas créer de fichiers ou exécuter de code, ne t'arrête pas : écris le rapport complet dans ta réponse, d'abord en Markdown, puis le HTML complet dans un bloc de code que j'enregistrerai moi-même. Dis clairement ce qui n'a pas pu être produit.

# Règles
- Reste honnête : ne force pas un verdict si les données sont insuffisantes.
- Sépare les faits, les calculs et ton jugement.
- Indique la date des données et précise que ce n'est pas un conseil d'un conseiller agréé.`
}
