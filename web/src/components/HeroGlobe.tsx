import type { ReactNode } from 'react'
import { Component, lazy, Suspense, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { AirportCode } from '../lib/globeData'
import { GLOBE_AIRPORTS } from '../lib/globeData'
import type { Insights } from '../lib/data'

// three.js is large, so it loads after the hero text.
const GlobeScene = lazy(() => import('./GlobeScene'))

/** Shows a still picture of the globe if three.js cannot load or the browser has no WebGL. */
class GlobeFallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return <img src={`${import.meta.env.BASE_URL}globe.png`} alt="" className="absolute inset-0 size-full object-contain" />
  }
}

/** The highlighted airport. `turn` sends the globe back to its resting view (used by the buttons). */
export interface Active {
  code: AirportCode
  turn: boolean
}

const flightsPage = (code: AirportCode) => `/flights?airport=${code}`

export function HeroGlobe({ insights, className = '' }: { insights?: Insights; className?: string }) {
  const [active, setActive] = useState<Active | null>(null)
  const navigate = useNavigate()
  const clear = () => setActive(null)
  return (
    <div className={className}>
      <div className="relative -mx-5 h-[24rem] sm:mx-0 sm:h-[28rem] lg:h-[34rem] lg:[mask-image:linear-gradient(to_right,rgb(0_0_0/0.2)_20%,black_50%)] xl:[mask-image:linear-gradient(to_right,rgb(0_0_0/0.4),black_24%)]">
        <GlobeFallback>
          <Suspense fallback={null}>
            <GlobeScene active={active} insights={insights} onActive={setActive} onOpen={(code) => navigate(flightsPage(code))} />
          </Suspense>
        </GlobeFallback>
      </div>
      <nav aria-label="Flights by airport" className="relative flex flex-wrap justify-center gap-2 pt-3">
        {GLOBE_AIRPORTS.map(({ code, name }) => (
          <Link
            key={code}
            to={flightsPage(code)}
            aria-label={`${name}: see its flights`}
            onPointerEnter={(event) => event.pointerType === 'mouse' && setActive({ code, turn: true })}
            onPointerLeave={clear}
            onFocus={() => setActive({ code, turn: true })}
            onBlur={clear}
            className={`border px-3 py-1.5 font-mono text-xs tracking-wider ${
              active?.code === code ? 'border-accent text-accent' : 'border-line bg-bg text-muted'
            }`}
          >
            {code}
          </Link>
        ))}
      </nav>
    </div>
  )
}
