import { lazy, Suspense, type ReactNode } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { ProtectedRoute } from './components/ProtectedRoute'
import { Layout } from './components/Layout'
import { ErrorBoundary } from './components/ErrorBoundary'
import { LoadingState } from './components/ui'
import { Login } from './pages/Login'

// Chargées à la demande (une par route) plutôt que toutes dans le bundle
// initial : CompanyDashboard et CorporateActions dépassent seules 2000
// lignes chacune, et embarquent recharts/react-markdown — inutile tant que
// l'utilisateur n'a pas cliqué sur l'écran correspondant.
const Overview = lazy(() => import('./pages/Overview').then((m) => ({ default: m.Overview })))
const CompanyDashboard = lazy(() => import('./pages/CompanyDashboard').then((m) => ({ default: m.CompanyDashboard })))
const Quotes = lazy(() => import('./pages/Quotes').then((m) => ({ default: m.Quotes })))
const Sync = lazy(() => import('./pages/Sync').then((m) => ({ default: m.Sync })))
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })))
const Bulletins = lazy(() => import('./pages/Bulletins').then((m) => ({ default: m.Bulletins })))
const Analysis = lazy(() => import('./pages/Analysis').then((m) => ({ default: m.Analysis })))
const Comparison = lazy(() => import('./pages/Comparison').then((m) => ({ default: m.Comparison })))
const MarketHealth = lazy(() => import('./pages/MarketHealth').then((m) => ({ default: m.MarketHealth })))
const PriceAlerts = lazy(() => import('./pages/PriceAlerts').then((m) => ({ default: m.PriceAlerts })))
const VolumeRanking = lazy(() => import('./pages/VolumeRanking').then((m) => ({ default: m.VolumeRanking })))
const Screener = lazy(() => import('./pages/Screener').then((m) => ({ default: m.Screener })))
const Fundamentals = lazy(() => import('./pages/Fundamentals').then((m) => ({ default: m.Fundamentals })))
const Backtest = lazy(() => import('./pages/Backtest').then((m) => ({ default: m.Backtest })))
const MarketInsights = lazy(() => import('./pages/MarketInsights').then((m) => ({ default: m.MarketInsights })))
const MarketFactors = lazy(() => import('./pages/MarketFactors').then((m) => ({ default: m.MarketFactors })))
const CorporateActions = lazy(() => import('./pages/CorporateActions').then((m) => ({ default: m.CorporateActions })))
const BondMarket = lazy(() => import('./pages/BondMarket').then((m) => ({ default: m.BondMarket })))
const Indices = lazy(() => import('./pages/Indices').then((m) => ({ default: m.Indices })))
const PortfolioTeam = lazy(() => import('./pages/PortfolioTeam').then((m) => ({ default: m.PortfolioTeam })))
const OcrReports = lazy(() => import('./pages/OcrReports').then((m) => ({ default: m.OcrReports })))
const DataReliability = lazy(() => import('./pages/DataReliability').then((m) => ({ default: m.DataReliability })))
const Glossary = lazy(() => import('./pages/Glossary').then((m) => ({ default: m.Glossary })))
const StudyGuides = lazy(() => import('./pages/StudyGuides').then((m) => ({ default: m.StudyGuides })))
const SectorLeaders = lazy(() => import('./pages/SectorLeaders').then((m) => ({ default: m.SectorLeaders })))
const InvestorProfiles = lazy(() => import('./pages/InvestorProfiles').then((m) => ({ default: m.InvestorProfiles })))
const Forecasts = lazy(() => import('./pages/Forecasts').then((m) => ({ default: m.Forecasts })))
const PriceSeasonality = lazy(() => import('./pages/PriceSeasonality').then((m) => ({ default: m.PriceSeasonality })))
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })))

function Protected({ children }: { children: ReactNode }) {
  const location = useLocation()
  return (
    <ProtectedRoute>
      <Layout>
        {/* La limite est remontée par la clé : changer d'écran repart d'un
            état sain, sinon une erreur figerait toute la navigation. Elle est
            placée SOUS le Layout pour que le menu reste utilisable. */}
        <ErrorBoundary key={location.pathname} label={location.pathname}>
          <Suspense fallback={<LoadingState label="Chargement de l'écran…" />}>{children}</Suspense>
        </ErrorBoundary>
      </Layout>
    </ProtectedRoute>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Protected><Overview /></Protected>} />
        <Route path="/company" element={<Protected><CompanyDashboard /></Protected>} />
        <Route path="/quotes" element={<Protected><Quotes /></Protected>} />
        <Route path="/volume-ranking" element={<Protected><VolumeRanking /></Protected>} />
        <Route path="/sync" element={<Protected><Sync /></Protected>} />
        <Route path="/reports" element={<Protected><Reports /></Protected>} />
        <Route path="/bulletins" element={<Protected><Bulletins /></Protected>} />
        <Route path="/analysis" element={<Protected><Analysis /></Protected>} />
        <Route path="/comparison" element={<Protected><Comparison /></Protected>} />
        <Route path="/market-health" element={<Protected><MarketHealth /></Protected>} />
        <Route path="/price-alerts" element={<Protected><PriceAlerts /></Protected>} />
        <Route path="/sector-leaders" element={<Protected><SectorLeaders /></Protected>} />
        <Route path="/investor-profiles" element={<Protected><InvestorProfiles /></Protected>} />
        <Route path="/forecasts" element={<Protected><Forecasts /></Protected>} />
        <Route path="/price-seasonality" element={<Protected><PriceSeasonality /></Protected>} />
        <Route path="/screener" element={<Protected><Screener /></Protected>} />
        <Route path="/fundamentals" element={<Protected><Fundamentals /></Protected>} />
        <Route path="/backtest" element={<Protected><Backtest /></Protected>} />
        <Route path="/market-insights" element={<Protected><MarketInsights /></Protected>} />
        <Route path="/market-factors" element={<Protected><MarketFactors /></Protected>} />
        <Route path="/corporate-actions" element={<Protected><CorporateActions /></Protected>} />
        <Route path="/bond-market" element={<Protected><BondMarket /></Protected>} />
        <Route path="/indices" element={<Protected><Indices /></Protected>} />
        <Route path="/my-team" element={<Protected><PortfolioTeam /></Protected>} />
        <Route path="/data-reliability" element={<Protected><DataReliability /></Protected>} />
        <Route path="/ocr" element={<Protected><OcrReports /></Protected>} />
        <Route path="/dictionnaire" element={<Protected><Glossary /></Protected>} />
        <Route path="/guides" element={<Protected><StudyGuides /></Protected>} />
        <Route path="*" element={<Protected><NotFound /></Protected>} />
      </Routes>
    </AuthProvider>
  )
}
