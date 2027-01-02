import type { ReactNode } from 'react'
import {
  Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis,
  YAxis, usePlotArea, useXAxisScale, useYAxisScale,
} from 'recharts'
import type { KmRow, Outcome, Results } from '../lib/data'
import { count, MODEL_LABEL, OUTCOME_LABEL, pct, signed } from '../lib/data'
import { Num } from './ui'

// One accent; everything else is a gray.
export const ACCENT = '#2dd4bf'
const GRAY = '#7f8b9c'
const LIGHT = '#d3d9e2'
const BG = '#070b14'
const GRID = '#1a2230'
const INK = '#e6e9ef'
const MUTED = '#9aa4b2'
// The exception: what happened to a flight, in three colors. Always shown with a text label.
export const OUTCOME_COLOR: Record<Outcome, string> = { UNDER_30: '#0d9488', LATE_30_PLUS: '#c98f00', CANCELLED: '#e5484d' }

const MONO = "'JetBrains Mono Variable', monospace"
const SANS = "'Mono Digits', 'Inter Variable', sans-serif"
const number = { fill: MUTED, fontSize: 11, fontFamily: MONO }
const text = { fill: MUTED, fontSize: 12, fontFamily: SANS }
const quiet = { stroke: '#2b3648' }
const still = { isAnimationActive: false } as const // drawing in is done once, by <Reveal>

/** Evenly spaced round ticks that cover min to max. */
function ticksFor(min: number, max: number, target = 4) {
  const step = [0.5, 1, 2, 5, 10, 20, 25].find((s) => (max - min) / s <= target) ?? 50
  const first = Math.floor(min / step)
  const last = Math.ceil(max / step)
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step)
}

function TipBox({ title, lines }: { title: ReactNode; lines: [string, string][] }) {
  return (
    <div className="border border-line bg-panel px-3 py-2 text-xs">
      <p className="mb-1 text-ink">{title}</p>
      {lines.map(([label, value]) => (
        <p key={label} className="flex justify-between gap-5 text-muted">
          {label} <Num className="text-ink">{value}</Num>
        </p>
      ))}
    </div>
  )
}

/** Marks a flight with a high day-of risk. Filled if it was then late or cancelled. */
export function HighRisk({ hit }: { hit: boolean }) {
  return (
    <span className={`whitespace-nowrap border border-ink px-1.5 font-mono text-[0.625rem] uppercase leading-4 ${hit ? 'bg-ink text-bg' : 'text-ink'}`}>
      High risk
    </span>
  )
}

/** Key for the outcome squares and high-risk tags on the Flights page. */
export function OutcomeKey() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
      {(Object.keys(OUTCOME_COLOR) as Outcome[]).map((outcome) => (
        <li key={outcome} className="flex items-center gap-2">
          <span aria-hidden className="size-2.5" style={{ background: OUTCOME_COLOR[outcome] }} />
          {OUTCOME_LABEL[outcome]}
        </li>
      ))}
      <li className="flex w-full items-center gap-2"><HighRisk hit /> = day-of risk 30%+, and it was late or cancelled (hit)</li>
      <li className="flex w-full items-center gap-2"><HighRisk hit={false} /> = day-of risk 30%+, but it left under 30 min late (false alarm)</li>
    </ul>
  )
}

/** The three outcome chances for one flight, as a single bar. */
export function OutcomeBar({ late, cancelled }: { late: number; cancelled: number }) {
  const parts: [Outcome, number][] = [
    ['UNDER_30', 100 - late - cancelled],
    ['LATE_30_PLUS', late],
    ['CANCELLED', cancelled],
  ]
  return (
    <div role="img" aria-label={parts.map(([o, v]) => `${OUTCOME_LABEL[o]} ${pct(v)}`).join(', ')} className="flex h-1.5 gap-0.5">
      {parts.map(([outcome, value]) => (
        <div key={outcome} title={`${OUTCOME_LABEL[outcome]}: ${pct(value)}`} style={{ width: `${value}%`, background: OUTCOME_COLOR[outcome] }} />
      ))}
    </div>
  )
}

export interface DotRow {
  label: string
  value: number
  flights?: number
  /** Short remark under the row. */
  note?: string
}

/** Ranked values as thin lines ending in a dot. One row is highlighted; the rest are gray. */
export function DotRows({
  rows,
  highlight,
  format = (value) => pct(value),
  max,
  labelWidth = '6.5rem',
  mono = false,
  stacked = false,
}: {
  rows: DotRow[]
  highlight: string
  format?: (value: number) => string
  max?: number
  labelWidth?: string
  mono?: boolean
  stacked?: boolean
}) {
  const top = max ?? Math.max(...rows.map((r) => r.value))
  return (
    <ul className={stacked ? 'space-y-7' : 'space-y-1'}>
      {rows.map((row) => {
        const on = row.label === highlight
        const color = on ? ACCENT : GRAY
        return (
          <li
            key={row.label}
            title={row.flights ? `${row.label}: ${format(row.value)} of ${count(row.flights)} flights` : undefined}
            className={`grid items-center gap-x-4 text-sm ${stacked ? 'grid-cols-[1fr_auto]' : 'min-h-7'}`}
            style={stacked ? undefined : { gridTemplateColumns: `${labelWidth} 1fr 3.25rem` }}
          >
            <span className={`leading-tight ${mono ? 'font-mono text-xs' : ''} ${on ? 'text-ink' : 'text-muted'}`}>{row.label}</span>
            {stacked && <Num className={on ? 'text-2xl text-accent' : 'text-2xl'}>{format(row.value)}</Num>}
            <span className={`block py-1.5 ${stacked ? 'col-span-2 mt-2' : ''}`}>
              <span className="draw-x relative block h-px" style={{ width: `${(100 * row.value) / top}%`, background: color }}>
                <span className="absolute -top-[3px] right-0 size-[7px] rounded-full" style={{ background: color }} />
              </span>
            </span>
            {!stacked && <Num className={`text-right text-xs ${on ? 'text-accent' : 'text-muted'}`}>{format(row.value)}</Num>}
            {row.note && <span className="col-span-full mt-1 text-sm text-ink">{row.note}</span>}
          </li>
        )
      })}
    </ul>
  )
}

interface SeriesLabel {
  /** Height of the line where the label sits. */
  at: number
  label: string
  detail?: string
  color: string
}

/** Series names next to the start or end of their lines, nudged apart if they would overlap. */
function SeriesLabels({ items, side }: { items: SeriesLabel[]; side: 'start' | 'end' }) {
  const scale = useYAxisScale()
  const plot = usePlotArea()
  if (!scale || !plot) return null
  const gap = items.some((i) => i.detail) ? 31 : 17
  const placed = items.map((item) => ({ ...item, y: Number(scale(item.at)) })).sort((a, b) => a.y - b.y)
  placed.forEach((p, i) => { if (i) p.y = Math.max(p.y, placed[i - 1].y + gap) })
  const over = placed.length ? placed[placed.length - 1].y - (plot.y + plot.height - 14) : 0
  if (over > 0) {
    placed[placed.length - 1].y -= over
    for (let i = placed.length - 2; i >= 0; i--) placed[i].y = Math.min(placed[i].y, placed[i + 1].y - gap)
  }
  const x = side === 'end' ? plot.x + plot.width + 12 : plot.x - 12
  const anchor = side === 'end' ? 'start' : 'end'
  return (
    <g>
      {placed.map((p) => (
        <text key={p.label} x={x} y={p.y + 4} textAnchor={anchor} {...text} fill={p.color} fontWeight={500}>
          {p.label}
          {p.detail && <tspan x={x} dy="1.25em" fontSize={11} fontWeight={400} fill={MUTED}>{p.detail}</tspan>}
        </text>
      ))}
    </g>
  )
}

/** A short remark in the free space at the top of the plot, with a hairline down to its point. */
function Remark({ x, y, lines, color = ACCENT }: { x: string | number; y: number; lines: string[]; color?: string }) {
  const xScale = useXAxisScale()
  const yScale = useYAxisScale()
  const plot = usePlotArea()
  const px = Number(xScale?.(x))
  const py = Number(yScale?.(y))
  if (!plot || !Number.isFinite(px) || !Number.isFinite(py)) return null
  const right = px > plot.x + plot.width / 2
  const top = plot.y + 10
  const tx = right ? px - 7 : px + 7
  return (
    <g>
      <line x1={px} x2={px} y1={top - 9} y2={py - 6} stroke={MUTED} strokeWidth={1} opacity={0.6} />
      <circle cx={px} cy={py} r={3.5} fill={color} />
      <text x={tx} y={top} textAnchor={right ? 'end' : 'start'} {...text} fill={INK} stroke={BG} strokeWidth={5} paintOrder="stroke">
        {lines.map((line, i) => <tspan key={line} x={tx} dy={i ? '1.3em' : 0}>{line}</tspan>)}
      </text>
    </g>
  )
}

export interface PeriodRow {
  label: string
  detail: string
  flights: number
}
export interface PeriodSeries {
  label: string
  values: number[]
  color: string
  /** Short remark above the last point. */
  remark?: string
}

/** A line over named periods. Years are category labels, never a number line. */
export function PeriodLines({ rows, series, height = 230 }: { rows: PeriodRow[]; series: PeriodSeries[]; height?: number }) {
  const named = series.length > 1
  const top = 1.45 * Math.max(...series.flatMap((s) => s.values))
  const data = rows.map((row, i) => ({ ...row, ...Object.fromEntries(series.map((s, k) => [`v${k}`, s.values[i]])) }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 4, right: named ? 82 : 0, bottom: 0, left: 0 }}>
        <XAxis
          type="category"
          dataKey="label"
          interval={0}
          padding={{ left: 42, right: named ? 30 : 42 }}
          tickLine={false}
          axisLine={quiet}
          height={44}
          tick={({ x, y, payload, index }) => (
            <text x={x} y={y} textAnchor="middle" {...number}>
              <tspan x={x} dy="0.9em">{payload.value}</tspan>
              <tspan x={x} dy="1.5em" fontFamily={SANS}>{rows[index] && `(${rows[index].detail})`}</tspan>
            </text>
          )}
        />
        <YAxis type="number" domain={[0, top]} hide />
        <Tooltip
          {...still}
          cursor={{ stroke: GRID }}
          content={({ active, payload }) => {
            const i = rows.findIndex((r) => r.label === (payload?.[0]?.payload as PeriodRow | undefined)?.label)
            if (!active || i < 0) return null
            return <TipBox title={rows[i].label} lines={[...series.map((s): [string, string] => [s.label, pct(s.values[i])]), ['Flights', count(rows[i].flights)]]} />
          }}
        />
        {series.map((s, k) => (
          <Line
            key={s.label}
            dataKey={`v${k}`}
            type="linear"
            stroke={s.color}
            strokeWidth={1.75}
            activeDot={false}
            {...still}
            dot={({ cx, cy, index }) => {
              const last = index === rows.length - 1
              return (
                <g key={index}>
                  <circle cx={cx} cy={cy} r={3.5} fill={s.color} />
                  <text x={cx} y={Number(cy) - 12} textAnchor="middle" {...number} fontSize={12} fill={last ? INK : MUTED}>{pct(s.values[index])}</text>
                  {last && s.remark && <text x={Number(cx) + 18} y={Number(cy) - 32} textAnchor="end" {...text} fill={INK}>{s.remark}</text>}
                </g>
              )
            }}
          />
        ))}
        {named && <SeriesLabels side="end" items={series.map((s) => ({ at: s.values[s.values.length - 1], label: s.label, color: s.color === ACCENT ? ACCENT : LIGHT }))} />}
      </LineChart>
    </ResponsiveContainer>
  )
}

/** One rate across hours, months or weekdays, with its worst point named. */
export function TrendLine({ rows, worst = 'highest' }: { rows: DotRow[]; worst?: 'highest' | 'lowest' }) {
  const values = rows.map((r) => r.value)
  const peak = rows[values.indexOf(worst === 'highest' ? Math.max(...values) : Math.min(...values))]
  const ticks = ticksFor(0, Math.max(...values), 4)
  const last = ticks[ticks.length - 1]
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={rows} margin={{ top: 4, right: 20, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} syncWithTicks stroke={GRID} />
        <XAxis type="category" scale="point" dataKey="label" tickLine={false} axisLine={quiet} tick={number} height={26} minTickGap={14} />
        <YAxis domain={[0, last * 1.2]} ticks={ticks} tickFormatter={(v) => `${v}%`} width={40} tickLine={false} axisLine={false} tick={number} />
        <Tooltip
          {...still}
          cursor={{ stroke: GRAY }}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as DotRow | undefined
            if (!active || !row) return null
            return <TipBox title={row.label} lines={[['Share of flights', pct(row.value)], ['Flights', count(row.flights ?? 0)]]} />
          }}
        />
        <Area dataKey="value" type="linear" stroke="none" fill={ACCENT} fillOpacity={0.07} activeDot={false} {...still} />
        <Line dataKey="value" type="linear" stroke={ACCENT} strokeWidth={1.75} dot={false} activeDot={{ r: 3.5, fill: ACCENT, stroke: BG }} {...still} />
        <Remark x={peak.label} y={peak.value} lines={[`${worst === 'highest' ? 'Highest' : 'Lowest'}: ${pct(peak.value)}, ${peak.label}`]} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export interface PairRow {
  label: string
  /** 0 when the route has no flights at this hour or weekday. */
  flights: number
  early: number | null
  sameDay: number | null
}

const [EARLY_NAME, EARLY_WHEN] = ['Week-ahead', '7 days before']
const [DAY_NAME, DAY_WHEN] = ['Day-of', '3 hours before']

/** Average week-ahead and day-of forecasts as two lines. Dots mark hours that have flights. */
export function PairLines({ rows }: { rows: PairRow[] }) {
  const flown = rows.filter((r) => r.flights > 0)
  const end = flown[flown.length - 1]
  const ticks = ticksFor(0, Math.max(...flown.flatMap((r) => [r.early ?? 0, r.sameDay ?? 0]), 1), 5)
  // Name the day-of peak, skipping hours with too few flights to mean much.
  const solid = flown.filter((r) => r.flights >= 10)
  const peak = (solid.length ? solid : flown).reduce((a, b) => ((b.sameDay ?? 0) > (a.sameDay ?? 0) ? b : a))
  return (
    <ResponsiveContainer width="100%" height={300}>
      <LineChart data={rows} margin={{ top: 4, right: 88, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} syncWithTicks stroke={GRID} />
        <XAxis type="category" dataKey="label" tickLine={false} axisLine={quiet} tick={number} height={26} minTickGap={12} />
        <YAxis domain={[0, ticks[ticks.length - 1] * 1.2]} ticks={ticks} tickFormatter={(v) => `${v}%`} width={42} tickLine={false} axisLine={false} tick={number} />
        <Tooltip
          {...still}
          cursor={{ stroke: GRAY }}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as PairRow | undefined
            if (!active || !row || row.early == null || row.sameDay == null) return null
            return <TipBox title={row.label} lines={[[MODEL_LABEL.early, pct(row.early)], [MODEL_LABEL.same_day, pct(row.sameDay)], ['Flights', count(row.flights)]]} />
          }}
        />
        <Line dataKey="early" type="linear" connectNulls stroke={GRAY} strokeWidth={1.75} dot={{ r: 1.75, fill: GRAY, stroke: 'none' }} activeDot={false} {...still} />
        <Line dataKey="sameDay" type="linear" connectNulls stroke={ACCENT} strokeWidth={1.75} dot={{ r: 1.75, fill: ACCENT, stroke: 'none' }} activeDot={false} {...still} />
        <Remark x={peak.label} y={peak.sameDay ?? 0} lines={[`Day-of peak: ${pct(peak.sameDay ?? 0)}, ${peak.label}`]} />
        <SeriesLabels
          side="end"
          items={[
            { at: end.early ?? 0, label: EARLY_NAME, detail: EARLY_WHEN, color: LIGHT },
            { at: end.sameDay ?? 0, label: DAY_NAME, detail: DAY_WHEN, color: ACCENT },
          ]}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

type Decile = Results['calibration'][number]
interface CalibrationPoint {
  x: number
  perfect: number
  band: [number, number]
  observed?: number
  decile?: Decile
}

/** Names the biggest gap and the dashed line, each in the corner the lines never reach. */
function CalibrationNotes({ worst }: { worst: Decile }) {
  const xScale = useXAxisScale()
  const yScale = useYAxisScale()
  const plot = usePlotArea()
  if (!xScale || !yScale || !plot) return null
  const px = Number(xScale(100 * worst.predicted))
  const py = Number(yScale(100 * worst.observed))
  const above = worst.gap_pts > 0
  const upper = { x: plot.x + 10, y: plot.y + 14, textAnchor: 'start' as const }
  const lower = { x: plot.x + plot.width - 8, y: plot.y + plot.height - 24, textAnchor: 'end' as const }
  const miss = above ? upper : lower
  const other = above ? lower : upper
  const lines = [`Biggest gap: ${Math.abs(worst.gap_pts).toFixed(1)} points`, `${above ? 'more' : 'less'} than forecast`]
  const from = above ? { x: miss.x + 40, y: miss.y + 22 } : { x: miss.x - 40, y: miss.y - 14 }
  return (
    <g>
      <line x1={from.x} y1={from.y} x2={px} y2={py + (above ? -7 : 7)} stroke={MUTED} opacity={0.6} />
      <text {...text} {...miss} fill={INK}>
        {lines.map((line, i) => <tspan key={line} x={miss.x} dy={i ? '1.3em' : 0}>{line}</tspan>)}
      </text>
      <text {...text} {...other}>
        <tspan x={other.x}>Dashed line:</tspan>
        <tspan x={other.x} dy="1.3em">perfect match</tspan>
      </text>
    </g>
  )
}

/** What the forecast said vs what happened, for ten risk groups. The gray band is within 3 points. */
export function CalibrationChart({ deciles, height = 320 }: { deciles: Decile[]; height?: number }) {
  const values = deciles.flatMap((d) => [100 * d.predicted, 100 * d.observed])
  const smallest = Math.min(...values)
  const ticks = ticksFor(smallest < 30 ? 0 : smallest - 2, Math.max(...values), 5)
  const low = ticks[0]
  const high = ticks[ticks.length - 1]
  const worst = deciles.reduce((a, b) => (Math.abs(b.gap_pts) > Math.abs(a.gap_pts) ? b : a))
  const at = (x: number): CalibrationPoint => ({ x, perfect: x, band: [Math.max(low, x - 3), Math.min(high, x + 3)] })
  // The band bends where it meets the plot edge, so those two points are added.
  const edges = [low, low + 3, high - 3, high].filter((x) => x >= low && x <= high).map(at)
  const points = deciles.map((d) => ({ ...at(100 * d.predicted), observed: 100 * d.observed, decile: d }))
  const data = [...edges, ...points].sort((a, b) => a.x - b.x)
  const axis = { type: 'number' as const, domain: [low, high], ticks, tickFormatter: (v: number) => `${v}%`, tick: number, tickLine: false }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 20, bottom: 20, left: 0 }}>
        <XAxis dataKey="x" {...axis} axisLine={quiet} label={{ value: 'What the forecast said', position: 'insideBottom', offset: -14, ...text }} />
        <YAxis {...axis} width={44} axisLine={quiet} />
        <Tooltip
          {...still}
          cursor={{ stroke: GRAY }}
          content={({ active, payload }) => {
            const d = payload?.map((p) => (p.payload as CalibrationPoint).decile).find(Boolean)
            if (!active || !d) return null
            return (
              <TipBox
                title={<>Group <Num>{d.decile}</Num> of <Num>10</Num>, by risk</>}
                lines={[
                  ['Forecast said', pct(100 * d.predicted)],
                  ['Really happened', pct(100 * d.observed)],
                  ['Gap', `${signed(d.gap_pts)} points`],
                  ['Flights', count(d.flights)],
                ]}
              />
            )
          }}
        />
        <Area dataKey="band" type="linear" stroke="none" fill={GRAY} fillOpacity={0.16} activeDot={false} {...still} />
        <Line dataKey="perfect" type="linear" stroke={GRAY} strokeDasharray="3 4" dot={false} activeDot={false} {...still} />
        <CalibrationNotes worst={worst} />
        <Line
          dataKey="observed"
          type="linear"
          stroke={ACCENT}
          strokeWidth={1.75}
          connectNulls
          activeDot={false}
          {...still}
          dot={({ cx, cy, payload, index }) => {
            const d = (payload as CalibrationPoint).decile
            if (!d || cx == null || cy == null) return <g key={index} />
            return <circle key={index} cx={cx} cy={cy} r={4} stroke={ACCENT} strokeWidth={1.75} fill={d.within_3_pts ? ACCENT : BG} />
          }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export const BLOCKS = [
  { key: 'MORNING', label: 'Morning', hours: '5:00-11:59', color: LIGHT, dash: undefined },
  { key: 'AFTERNOON', label: 'Afternoon', hours: '12:00-16:59', color: '#5f6b7c', dash: undefined },
  { key: 'EVENING', label: 'Evening', hours: '17:00-21:59', color: ACCENT, dash: undefined },
  { key: 'NIGHT', label: 'Night', hours: '22:00-4:59', color: '#5f6b7c', dash: '5 4' },
] as const

/** Kaplan-Meier curves: share of flights still waiting, minute by minute. */
export function DepartureCurves({ rows, height = 420 }: { rows: KmRow[]; height?: number }) {
  const ticks = ticksFor(0, Math.max(...rows.flatMap((r) => BLOCKS.map((b) => r[b.key]))))
  const top = ticks[ticks.length - 1]
  const at30 = rows.find((r) => r.minute === 30)!
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={{ top: 4, right: 0, bottom: 20, left: 84 }}>
        <CartesianGrid vertical={false} syncWithTicks stroke={GRID} />
        <XAxis
          dataKey="minute"
          type="number"
          domain={[0, 180]}
          ticks={[0, 30, 60, 90, 120, 150, 180]}
          tick={number}
          tickLine={false}
          axisLine={quiet}
          label={{ value: 'Minutes after scheduled departure', position: 'insideBottom', offset: -14, ...text }}
        />
        <YAxis orientation="right" domain={[0, top * 1.08]} ticks={ticks} tickFormatter={(v) => `${v}%`} width={44} tick={number} tickLine={false} axisLine={false} />
        <Tooltip
          {...still}
          cursor={{ stroke: GRAY }}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as KmRow | undefined
            if (!active || !row) return null
            return <TipBox title={<><Num>{row.minute}</Num> min after scheduled departure</>} lines={BLOCKS.map((b) => [b.label, pct(row[b.key])])} />
          }}
        />
        <ReferenceLine x={30} stroke={GRAY} strokeDasharray="2 3" />
        {BLOCKS.map((b) => (
          <Line key={b.key} dataKey={b.key} type="stepAfter" stroke={b.color} strokeWidth={1.75} strokeDasharray={b.dash} dot={false} activeDot={false} {...still} />
        ))}
        <ReferenceDot x={30} y={at30.MORNING} r={3.5} fill={LIGHT} stroke="none" />
        <Remark x={30} y={at30.EVENING} lines={[`After 30 min, ${pct(at30.EVENING)} of evening`, `and ${pct(at30.MORNING)} of morning`, 'flights are still waiting']} />
        <SeriesLabels side="start" items={BLOCKS.map((b) => ({ at: rows[0][b.key], label: b.label, detail: b.hours, color: b.key === 'EVENING' ? ACCENT : LIGHT }))} />
      </LineChart>
    </ResponsiveContainer>
  )
}
