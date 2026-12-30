export const TABS = [
  { id: 'globale', label: 'Analyse IA globale' },
  { id: 'chat', label: 'Assistant IA' },
  { id: 'cours', label: 'Cours' },
  { id: 'etude', label: 'Étude' },
  { id: 'fondamentaux', label: 'Fondamentaux', highlight: true },
  { id: 'flux', label: 'Flux & pression' },
  { id: 'carnet', label: 'Carnet & liquidité' },
  { id: 'evenements', label: 'Événements' },
  { id: 'facteurs', label: 'Facteurs de marché' },
  { id: 'annonces', label: 'Annonces BRVM' },
  { id: 'operations', label: 'Opérations sur titres' },
  { id: 'rapports', label: 'Rapports' },
  { id: 'combinee', label: 'Analyse combinée' },
  { id: 'backtest', label: 'Backtesting' },
  { id: 'risque', label: 'Performance & risque' },
  { id: 'classement', label: 'Classement & secteur' },
  { id: 'bulletin', label: 'Bulletin & export' },
  { id: 'historique-analyses', label: 'Historique des analyses' },
] as const
export type TabId = (typeof TABS)[number]['id']

export const DEFAULT_TAB: TabId = 'cours'

/** Vues de l'onglet « Fondamentaux » (?vue=…) ; la première est celle par défaut, absente de l'URL. */
export const ACCOUNT_VIEWS = [
  { id: 'synthese', label: 'Synthèse et ratios', hint: 'Rentabilité, valorisation, dividendes' },
  { id: 'comparaison', label: 'Comparaison N / N-1', hint: 'Chaque ligne, une année après l’autre' },
  { id: 'etats', label: 'États détaillés', hint: 'Bilan et résultat, poste par poste' },
] as const
export type AccountView = (typeof ACCOUNT_VIEWS)[number]['id']

export function accountView(value: string | null): AccountView {
  return ACCOUNT_VIEWS.find((v) => v.id === value)?.id ?? ACCOUNT_VIEWS[0].id
}

/** Anciens onglets devenus des vues de « Fondamentaux » : leurs liens enregistrés continuent de marcher. */
export const FORMER_TABS: Record<string, AccountView> = { 'etats-financiers': 'etats', 'comptes-compares': 'comparaison' }

export function isTabId(value: string | null): value is TabId {
  return TABS.some((t) => t.id === value)
}
