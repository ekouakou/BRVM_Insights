import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useTheme, type ThemePreference } from '../context/ThemeContext'

const THEME_OPTIONS: { value: ThemePreference; label: string; title: string }[] = [
  { value: 'light', label: '☀️', title: 'Mode clair' },
  { value: 'dark', label: '🌙', title: 'Mode sombre' },
  { value: 'system', label: '💻', title: 'Suivre le système' },
]

/** Bascule clair/sombre/système — préférence persistée (localStorage). */
function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  return (
    <div className="flex items-center rounded-md border border-gray-300 p-0.5 dark:border-gray-700" role="radiogroup" aria-label="Thème">
      {THEME_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={theme === opt.value}
          title={opt.title}
          onClick={() => setTheme(opt.value)}
          className={`rounded px-2 py-1 text-sm leading-none transition-colors ${
            theme === opt.value
              ? 'bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white'
              : 'text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Regroupé par section plutôt qu'en liste à plat (22 écrans) — chaque
 * section correspond à un périmètre de données distinct, voir l'audit de
 * redondance : aucun écran n'a été fusionné, seule leur présentation dans
 * le menu a été réorganisée.
 */
const NAV_SECTIONS: { section: string; items: { to: string; label: string; end?: boolean; highlight?: boolean }[] }[] = [
  {
    section: 'Marché',
    items: [
      { to: '/', label: 'Vue d’ensemble', end: true },
      { to: '/quotes', label: 'Signaux techniques' },
      { to: '/indices', label: 'Indices' },
      { to: '/market-health', label: 'Santé & secteurs' },
      { to: '/bond-market', label: 'Marché obligataire' },
    ],
  },
  {
    section: 'Entreprises',
    items: [
      { to: '/company', label: 'Tableau de bord entreprise' },
      { to: '/fundamentals', label: 'Fondamentaux', highlight: true },
      { to: '/volume-ranking', label: 'Classements' },
      { to: '/screener', label: 'Screener' },
      { to: '/corporate-actions', label: 'Opérations sur titres' },
    ],
  },
  {
    section: 'Analyse & IA',
    items: [
      { to: '/analysis', label: 'Analyse IA' },
      { to: '/comparison', label: 'Comparaison & statistiques' },
      { to: '/market-insights', label: 'Analyses BRVM' },
      { to: '/market-factors', label: 'Facteurs de marché' },
      { to: '/backtest', label: 'Backtest marché' },
    ],
  },
  {
    section: 'Suivi personnel',
    items: [
      { to: '/price-alerts', label: 'Alertes de prix' },
      { to: '/my-team', label: 'Mon Équipe BRVM' },
    ],
  },
  {
    section: 'Admin & données',
    items: [
      { to: '/data-reliability', label: 'Fiabilité des données' },
      { to: '/sync', label: 'Synchronisation' },
      { to: '/reports', label: 'Rapports' },
      { to: '/bulletins', label: 'Bulletins' },
      { to: '/ocr', label: 'OCR rapports scannés' },
    ],
  },
  {
    section: 'Aide',
    items: [
      { to: '/guides', label: 'Guides d’étude' },
      { to: '/dictionnaire', label: 'Dictionnaire' },
    ],
  },
]

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-4">
      {NAV_SECTIONS.map((group) => (
        <div key={group.section}>
          <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
            {group.section}
          </div>
          <div className="flex flex-col gap-1">
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white'
                      : item.highlight
                        ? 'bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60'
                        : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
                  }`
                }
              >
                {item.highlight && <span aria-hidden="true">★</span>}
                {item.label}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const { username, logout } = useAuth()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  return (
    <div className="flex min-h-screen bg-white text-gray-900 dark:bg-black dark:text-gray-100">
      <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-950 md:block">
        <h1 className="mb-6 px-2 text-lg font-semibold tracking-tight">EpiqNation</h1>
        <NavContent />
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 flex h-full w-64 flex-col overflow-y-auto bg-white p-4 dark:bg-gray-950">
            <div className="mb-6 flex items-center justify-between px-2">
              <h1 className="text-lg font-semibold tracking-tight">EpiqNation</h1>
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-md p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
              >
                ✕
              </button>
            </div>
            <NavContent onNavigate={() => setMobileNavOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-950 md:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Ouvrir le menu"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-md border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800 md:hidden"
            >
              ☰
            </button>
            <span className="text-sm text-gray-500 dark:text-gray-400">
              Connecté en tant que <strong>{username}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <button
              onClick={logout}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              Déconnexion
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  )
}
