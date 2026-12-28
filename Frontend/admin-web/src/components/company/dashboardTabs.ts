export const TABS = [
  { id: 'globale', label: 'Analyse IA globale' },
  { id: 'chat', label: 'Assistant IA' },
  { id: 'cours', label: 'Cours' },
  { id: 'etude', label: 'Étude' },
  { id: 'fondamentaux', label: 'Fondamentaux', highlight: true },
  { id: 'etats-financiers', label: 'États financiers' },
  { id: 'comptes-compares', label: 'Comptes comparés N / N-1' },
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

export function isTabId(value: string | null): value is TabId {
  return TABS.some((t) => t.id === value)
}
