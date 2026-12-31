import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useTheme, type ThemePreference } from '../context/ThemeContext'
import { BrandMark } from './ui'

/** Icônes au trait (24×24) du menu et du sélecteur de thème. */
const ICON_PATHS = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4',
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  laptop: 'M4 16V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9M2 19h20',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  line: 'M3 3v18h18M7 15l4-5 3 3 5-7',
  heart: 'M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.300 12 20 12 20Z',
  bank: 'M3 10 12 4l9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18',
  building: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3',
  star: 'm12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8Z',
  bars: 'M5 21v-7M12 21V4M19 21V10',
  filter: 'M3 5h18l-7 8v6l-4 2v-8Z',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  spark: 'M12 3l1.900 6.100L20 11l-6.100 1.900L12 19l-1.900-6.100L4 11l6.100-1.900Z',
  scale: 'M12 3v18M7 21h10M4 7h16M4 7l-2 7h5ZM20 7l-3 7h5Z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M21 21l-5-5',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  history: 'M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2',
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20h4',
  wallet: 'M4 6h15v3M4 6v12a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-3M16 14h.010',
  users: 'M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M18 15c2.500.7 4 2.700 4 6',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0ZM8 6H4c0 3 1 5 4 5M16 6h4c0 3-1 5-4 5M12 14v4M8 21h8M9 18h6',
  shield: 'M12 3l8 3v6c0 5-3.500 7.500-8 9-4.500-1.500-8-4-8-9V6ZM9 12l2 2 4-4',
  sync: 'M20 11a8 8 0 0 0-14-4L3 10M3 4v6h6M4 13a8 8 0 0 0 14 4l3-3M21 20v-6h-6',
  file: 'M14 2H6v20h12V6ZM14 2v4h4M9 13h6M9 17h6',
  news: 'M4 4h13v16H6a2 2 0 0 1-2-2ZM17 9h3v9a2 2 0 0 1-2 2M8 8h5M8 12h5M8 16h5',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8',
  logout: 'M9 4H5v16h4M15 8l4 4-4 4M19 12H9',
  book: 'M12 6c-2-2-5-2-9-2v14c4 0 7 0 9 2 2-2 5-2 9-2V4c-4 0-7 0-9 2ZM12 6v14',
  letters: 'M4 18 8 6l4 12M5.500 14h5M15 6h5l-5 12h5',
} as const

type IconName = keyof typeof ICON_PATHS

function NavIcon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-4 w-4 shrink-0">
      <path d={ICON_PATHS[name]} />
    </svg>
  )
}

const THEME_OPTIONS: { value: ThemePreference; icon: IconName; label: string; title: string }[] = [
  { value: 'light', icon: 'sun', label: 'Clair', title: 'Mode clair' },
  { value: 'system', icon: 'laptop', label: 'Auto', title: 'Suivre le système' },
  { value: 'dark', icon: 'moon', label: 'Sombre', title: 'Mode sombre' },
]

/** Bascule clair/sombre/système — préférence persistée (localStorage). */
function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  return (
    <div className="flex items-center gap-0.5 rounded-[10px] border border-line bg-sunken p-[3px]" role="radiogroup" aria-label="Thème">
      {THEME_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={theme === opt.value}
          aria-label={opt.title}
          title={opt.title}
          onClick={() => setTheme(opt.value)}
          className={`flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[13px] transition-colors ${
            theme === opt.value ? 'bg-surface font-semibold text-ink shadow-sm' : 'font-medium text-ink-3 hover:text-ink'
          }`}
        >
          <NavIcon name={opt.icon} />
          <span className="hidden lg:inline">{opt.label}</span>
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
const NAV_SECTIONS: { section: string; items: { to: string; label: string; icon: IconName; end?: boolean; highlight?: boolean }[] }[] = [
  {
    section: 'Marché',
    items: [
      { to: '/', label: 'Vue d’ensemble', icon: 'grid', end: true },
      { to: '/quotes', label: 'Signaux techniques', icon: 'pulse' },
      { to: '/indices', label: 'Indices', icon: 'line' },
      { to: '/market-health', label: 'Santé & secteurs', icon: 'heart' },
      { to: '/bond-market', label: 'Marché obligataire', icon: 'bank' },
    ],
  },
  {
    section: 'Entreprises',
    items: [
      { to: '/company', label: 'Tableau de bord entreprise', icon: 'building' },
      { to: '/fundamentals', label: 'Fondamentaux', icon: 'star', highlight: true },
      { to: '/sector-leaders', label: 'Leaders par secteur', icon: 'trophy' },
      { to: '/investor-profiles', label: 'Profils d’investisseur', icon: 'users' },
      { to: '/volume-ranking', label: 'Classements', icon: 'bars' },
      { to: '/screener', label: 'Screener', icon: 'filter' },
      { to: '/corporate-actions', label: 'Opérations sur titres', icon: 'swap' },
    ],
  },
  {
    section: 'Analyse & IA',
    items: [
      { to: '/analysis', label: 'Analyse IA', icon: 'spark' },
      { to: '/comparison', label: 'Comparaison & statistiques', icon: 'scale' },
      { to: '/market-insights', label: 'Analyses BRVM', icon: 'search' },
      { to: '/market-factors', label: 'Facteurs de marché', icon: 'globe' },
      { to: '/forecasts', label: 'Prévisions de cours', icon: 'line' },
      { to: '/price-seasonality', label: 'Saisonnalité des cours', icon: 'history' },
      { to: '/backtest', label: 'Backtest marché', icon: 'history' },
    ],
  },
  {
    section: 'Suivi personnel',
    items: [
      { to: '/price-alerts', label: 'Alertes de prix', icon: 'bell' },
      { to: '/my-team', label: 'Mon Équipe BRVM', icon: 'wallet' },
    ],
  },
  {
    section: 'Admin & données',
    items: [
      { to: '/data-reliability', label: 'Fiabilité des données', icon: 'shield' },
      { to: '/sync', label: 'Synchronisation', icon: 'sync' },
      { to: '/reports', label: 'Rapports', icon: 'file' },
      { to: '/bulletins', label: 'Bulletins', icon: 'news' },
      { to: '/ocr', label: 'OCR rapports scannés', icon: 'scan' },
    ],
  },
  {
    section: 'Aide',
    items: [
      { to: '/guides', label: 'Guides d’étude', icon: 'book' },
      { to: '/dictionnaire', label: 'Dictionnaire', icon: 'letters' },
    ],
  },
]

/** Section et nom de l'écran affiché, pour le fil d'Ariane de la barre du haut. */
function currentScreen(pathname: string) {
  for (const group of NAV_SECTIONS) {
    const item = group.items.find((i) => i.to === pathname)
    if (item) return { section: group.section, label: item.label }
  }
  return null
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark />
      <div className="leading-tight">
        <h1 className="text-[15px] font-bold">EpiqNation</h1>
        <p className="text-xs text-ink-3">Bourse régionale · BRVM</p>
      </div>
    </div>
  )
}

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const navRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()

  // Le menu est plus haut que l'écran : l'entrée active est ramenée dans la
  // partie visible. scrollTop et non scrollIntoView, qui bougerait aussi la page.
  useEffect(() => {
    const item = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
    const box = navRef.current?.parentElement
    if (!item || !box) return
    const itemBox = item.getBoundingClientRect()
    const boxBox = box.getBoundingClientRect()
    if (itemBox.top < boxBox.top) box.scrollTop -= boxBox.top - itemBox.top + 40
    else if (itemBox.bottom > boxBox.bottom) box.scrollTop += itemBox.bottom - boxBox.bottom + 40
  }, [pathname])

  return (
    <nav ref={navRef} className="flex flex-col gap-5">
      {NAV_SECTIONS.map((group) => (
        <div key={group.section}>
          <div className="mb-1.5 px-2.5 text-xs font-medium text-ink-3">{group.section}</div>
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm transition-colors ${
                    isActive
                      ? 'bg-primary font-semibold text-on-primary shadow-sm'
                      : 'font-medium text-ink-2 hover:bg-gray-900/5 hover:text-ink dark:hover:bg-white/5'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <NavIcon name={item.icon} />
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {(isActive || item.highlight) && (
                      <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-[2px] bg-signal-bright" />
                    )}
                  </>
                )}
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
  const { pathname } = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const screen = currentScreen(pathname)

  return (
    <div className="flex min-h-screen gap-3 p-3 text-ink">
      <aside className="glass sticky top-3 hidden h-[calc(100svh-1.5rem)] w-60 shrink-0 flex-col rounded-lg md:flex">
        <div className="px-4 pb-3 pt-4">
          <Brand />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4 pt-1 [scrollbar-width:thin]">
          <NavContent />
        </div>
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-line bg-surface p-3">
            <div className="mb-5 flex items-center justify-between px-1 pt-1">
              <Brand />
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-md px-2 py-1 text-ink-3 hover:bg-sunken"
              >
                ✕
              </button>
            </div>
            <NavContent onNavigate={() => setMobileNavOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-3 z-20 flex h-14 items-center justify-between gap-3 rounded-lg px-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Ouvrir le menu"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-md border border-line bg-surface px-2 py-1 text-ink-2 md:hidden"
            >
              ☰
            </button>
            {screen && (
              <p className="truncate pl-1 text-sm">
                <span className="hidden text-ink-3 lg:inline">{screen.section} / </span>
                <span className="font-semibold">{screen.label}</span>
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <span className="hidden items-center gap-2 pl-1 text-sm font-medium sm:flex" title={`Connecté en tant que ${username}`}>
              <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full border border-signal-line bg-signal-soft text-xs font-bold uppercase text-signal">
                {(username ?? '?').slice(0, 2)}
              </span>
              <span className="hidden xl:inline">{username}</span>
            </span>
            <button
              onClick={logout}
              aria-label="Déconnexion"
              title="Déconnexion"
              className="flex h-8 items-center rounded-md border border-line bg-surface px-2.5 text-sm font-medium shadow-sm hover:bg-surface-2"
            >
              <span className="hidden sm:inline">Déconnexion</span>
              <span className="sm:hidden"><NavIcon name="logout" /></span>
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-1 py-5 md:px-3 md:py-6">{children}</main>
      </div>
    </div>
  )
}
