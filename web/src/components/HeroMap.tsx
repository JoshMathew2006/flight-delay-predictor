import { useState } from 'react'
import { MAP_AIRPORTS, MAP_DOTS } from '../lib/usMap'

type Code = keyof typeof MAP_AIRPORTS
const ORIGINS: Code[] = ['EWR', 'JFK', 'LGA', 'PHL']
const ROUTES: [Code, Code][] = [
  ['EWR', 'DEN'], ['JFK', 'MIA'], ['LGA', 'DFW'], ['JFK', 'ATL'], ['PHL', 'ORD'],
]
const DESTS = [...new Set(ROUTES.map(([, to]) => to))]
const PLANE = 'M9 0 7 1.3H2.6L-1.6 8H-3.4L-1.6 1.3H-5.6L-7.4 3.6H-8.8L-7.8 0-8.8-3.6H-7.4L-5.6-1.3H-1.6L-3.4-8H-1.6L2.6-1.3H7Z'

function arcPath(from: Code, to: Code) {
  const [x1, y1] = MAP_AIRPORTS[from]
  const [x2, y2] = MAP_AIRPORTS[to]
  const lift = Math.hypot(x2 - x1, y2 - y1) * 0.28
  return `M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 - lift} ${x2} ${y2}`
}

/** Decorative: one flight at a time leaves a study airport, then fades. `close` is the phone crop. */
export function HeroMap({ close = false, className = '' }: { close?: boolean; className?: string }) {
  const label = `fill-muted font-mono tracking-wider ${close ? 'text-[21px]' : 'text-[12px]'}`
  const [turn, setTurn] = useState(0)
  const path = arcPath(...ROUTES[turn % ROUTES.length])
  return (
    <svg aria-hidden viewBox={close ? '290 70 740 530' : '0 0 960 600'} className={`pointer-events-none ${className}`}>
      <path d={MAP_DOTS} stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" opacity="0.2" />
      {DESTS.map((code) => {
        const [x, y] = MAP_AIRPORTS[code]
        return (
          <g key={code} opacity="0.55">
            <circle cx={x} cy={y} r={close ? 4.5 : 3} fill="#9aa4b2" />
            <text x={x} y={y + (close ? 27 : 19)} textAnchor="middle" className={label}>{code}</text>
          </g>
        )
      })}
      <g opacity="0.8">
        {ORIGINS.map((code) => <circle key={code} cx={MAP_AIRPORTS[code][0]} cy={MAP_AIRPORTS[code][1]} r={close ? 4 : 2.6} className="fill-accent" />)}
        <text x="856" y={close ? 212 : 216} className={label}>EWR JFK LGA</text>
        <text x="838" y={close ? 250 : 246} className={label}>PHL</text>
      </g>
      <g key={turn} opacity="0.65">
        <path d={path} pathLength={1} fill="none" strokeWidth={close ? 2.5 : 1.5} className="flight-arc stroke-accent" onAnimationEnd={() => setTurn(turn + 1)} />
        <path d={PLANE} className="flight-plane fill-ink" style={{ offsetPath: `path('${path}')` }} />
      </g>
    </svg>
  )
}
