import { lazy, Suspense, useEffect } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Loading } from './components/ui'
import Overview from './pages/Overview'

const Flights = lazy(() => import('./pages/Flights'))
const Results = lazy(() => import('./pages/Results'))
const Insights = lazy(() => import('./pages/Insights'))
const RouteExplorer = lazy(() => import('./pages/RouteExplorer'))

const REPO = 'https://github.com/joshmathew2006/flight-delay-predictor'
const LINKEDIN = 'https://www.linkedin.com/in/josh-mathew--/'
const PAGES = [
  ['/', 'Overview'],
  ['/flights', 'Flights'],
  ['/results', 'Results'],
  ['/insights', 'Insights'],
  ['/routes', 'Route Explorer'],
]

/** The logo: a small radar. The sweep turns, and the yellow dot lights up as it passes (see index.css). */
function Radar() {
  return (
    <span aria-hidden className="radar">
      <svg viewBox="-1 -1 34 34" fill="none">
        <path d="M16 1v30M1 16h30" className="stroke-ink/20" strokeWidth="0.5" />
        <circle cx="16" cy="16" r="5" className="stroke-ink/40" strokeWidth="0.5" />
        <circle cx="16" cy="16" r="10" className="stroke-ink/40" strokeWidth="0.5" />
        <circle cx="16" cy="16" r="15.5" className="stroke-accent/80" strokeWidth="0.8" />
        <circle cx="22.5" cy="10.5" r="2" className="radar-dot" />
      </svg>
    </span>
  )
}

function Header() {
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-x-8 px-5 sm:px-8 md:flex-row md:items-center md:justify-between">
        <Link to="/" className="flex items-center gap-2.5 pt-4 font-semibold tracking-tight md:py-5">
          <Radar />
          Flight Delay Predictor
        </Link>
        <nav aria-label="Main" className="-mx-1.5 flex flex-wrap">
          {PAGES.map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `nav-link border-b px-1.5 py-3 text-[13px] md:px-3 md:text-sm md:py-5 ${
                  isActive ? 'border-accent text-ink' : 'border-transparent text-muted'
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}

function Footer() {
  const link = 'text-muted underline decoration-line underline-offset-4 hover:text-accent'
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-12 text-sm text-faint sm:flex-row sm:justify-between sm:px-8">
        <p>Data: US Bureau of Transportation Statistics, on-time performance.</p>
        <div className="flex gap-6">
          <a className={link} href={REPO} target="_blank" rel="noreferrer">GitHub</a>
          <a className={link} href={LINKEDIN} target="_blank" rel="noreferrer">LinkedIn</a>
        </div>
      </div>
    </footer>
  )
}

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
    const page = PAGES.find(([to]) => to === pathname)
    document.title = page && pathname !== '/' ? `${page[1]} | Flight Delay Predictor` : 'Flight Delay Predictor'
  }, [pathname])

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-10 sm:px-8">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/flights" element={<Flights />} />
            <Route path="/results" element={<Results />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/routes" element={<RouteExplorer />} />
            <Route path="*" element={<p className="text-muted">Page not found.</p>} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}
