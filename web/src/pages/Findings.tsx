import type { ReactNode } from 'react'
import { ACCENT, DepartureCurves, DotRows, PeriodLines } from '../components/charts'
import { Eyebrow, Figure, Num } from '../components/ui'
import type { Insights, Results } from '../lib/data'
import { MODEL_LABEL, pct, PERIODS, signed } from '../lib/data'
import { CountUp } from '../lib/motion'

const AIRPORTS = { EWR: 'Newark', JFK: 'JFK', LGA: 'LaGuardia', PHL: 'Philadelphia' }

/** One step of the story: the finding on the left, its chart on the right. */
function Finding({
  topic,
  value,
  format,
  caption,
  title,
  chart,
  children,
}: {
  topic: string
  value: number
  format: (value: number) => string
  caption: string
  title: string
  chart: ReactNode
  children: ReactNode
}) {
  return (
    <li className="grid items-center gap-x-20 gap-y-12 holo-rule border-t border-line py-16 sm:py-24 lg:grid-cols-[5fr_6fr]">
      <div className="max-w-xl">
        <Eyebrow>{topic}</Eyebrow>
        <p className="mt-6 font-mono text-6xl tracking-tighter text-accent sm:text-7xl"><CountUp value={value} format={format} /></p>
        <p className="mt-3 text-sm text-faint">{caption}</p>
        <h3 className="mt-8 text-2xl font-semibold leading-snug tracking-tight">{title}</h3>
        <p className="mt-4 leading-relaxed text-muted">{children}</p>
      </div>
      {chart}
    </li>
  )
}

/** The Overview story: four findings, each next to its chart. */
export default function Findings({ results, insights }: { results: Results; insights: Insights }) {
  const brier = (model: string) => results.brier.find((b) => b.model === model)!
  const compare = (model: string, other: string) =>
    results.comparisons.find((c) => c.model === model && c.comparison === other)!
  const early = compare('early', 'baseline')
  const sameDay = compare('same_day', 'baseline')
  const sameDayVsEarly = compare('same_day', 'early')
  const airport = (code: string) => insights.groups.find((g) => g.grouping === 'airport' && g.level === code)!
  const period = (split: string) => insights.split.find((s) => s.months === 'Jan-Aug' && s.split === split)!
  const before = period('TRAIN')
  const after = period('TEST')
  const at30 = insights.km.find((row) => row.minute === 30)!
  const hazard = results.eveningHazard
  const score = (value: number) => <Num>{value.toFixed(3)}</Num>

  return (
    <ul>
      <Finding
        topic="Time of day · 2023-24"
        value={hazard.ratio}
        format={(v) => v.toFixed(2)}
        chart={
          <Figure title="Share of flights still waiting to leave" sub="By scheduled time of day, 2023-24">
            <DepartureCurves rows={insights.km} />
          </Figure>
        }
        caption="how fast evening flights leave compared with morning flights (hazard ratio, 1 = same pace)"
        title="Delays build through the day"
      >
        Evening flights wait longer to leave than morning flights. In 2023-24, <Num>{pct(at30.EVENING)}</Num> of evening flights had still not left 30 minutes after their scheduled time. For
        morning flights it was <Num>{pct(at30.MORNING)}</Num>. The pace is an average, because the gap changes the longer flights wait.
      </Finding>
      <Finding
        topic="Airports · 2023-24"
        value={airport('EWR').cancelled_pct}
        format={(v) => pct(v)}
        chart={
          <Figure title="Cancelled flights by departure airport" sub="Share of flights, 2023-24">
            <DotRows
              stacked
              highlight={AIRPORTS.EWR}
              rows={Object.entries(AIRPORTS)
                .map(([code, label]) => ({ label, value: airport(code).cancelled_pct, flights: airport(code).flights }))
                .sort((a, b) => b.value - a.value)}
            />
          </Figure>
        }
        caption="of Newark flights cancelled, the most of the four airports"
        title="Newark was the worst of the four airports"
      >
        Newark had the most cancellations and the fewest flights leaving on time: <Num>{pct(airport('EWR').on_time_pct)}</Num> left less than
        15 minutes late. JFK had slightly more flights leave 30+ min late: <Num>{pct(airport('JFK').late_30_pct)}</Num>, against{' '}
        <Num>{pct(airport('EWR').late_30_pct)}</Num> at Newark.
      </Finding>
      <Finding
        topic="Forecast error · day-of"
        value={sameDay.difference}
        format={(v) => signed(v, 3)}
        chart={
          <Figure title="Forecast error (Brier score, lower is better)">
            <DotRows
              stacked
              highlight={MODEL_LABEL.same_day}
              format={(v) => v.toFixed(3)}
              rows={(['baseline', 'early', 'same_day'] as const).map((model) => ({
                label: MODEL_LABEL[model],
                value: brier(model).brier,
                note: model === 'same_day' ? 'The big drop comes on the day itself.' : undefined,
              }))}
            />
          </Figure>
        }
        caption={`change in forecast error compared with the simple average: ${pct(100 * (1 - brier('same_day').brier / brier('baseline').brier), 0)} less (Brier score, lower is better)`}
        title="The useful information comes on the day"
      >
        A week ahead, the model is only slightly better than a simple average of past flights: its error was {score(brier('early').brier)},
        against {score(brier('baseline').brier)}. That change of <Num>{signed(early.difference, 3)}</Num> is small but unlikely to be luck: the
        likely range is <Num>{signed(early.ci_lower, 3)}</Num> to <Num>{signed(early.ci_upper, 3)}</Num>{' '}
        <span className="text-sm text-faint">(95% confidence interval)</span>. Three hours ahead, the model also knows how the plane and the
        airports are running that day, and the error drops to {score(brier('same_day').brier)}, a change of{' '}
        <Num>{signed(sameDayVsEarly.difference, 3)}</Num> from the week-ahead forecast.
      </Finding>
      <Finding
        topic="Cancellations · 2026"
        value={after.cancelled_pct}
        format={(v) => pct(v)}
        chart={
          <Figure title="30+ min late and cancelled flights, by year" sub="Share of flights, January to August only">
            <PeriodLines
              height={360}
              rows={PERIODS.map(([split, label, detail]) => ({ label, detail, flights: period(split).flights }))}
              series={[
                { label: '30+ min late', color: '#7f8b9c', values: PERIODS.map(([split]) => period(split).late_30_pct) },
                {
                  label: 'Cancelled',
                  color: ACCENT,
                  values: PERIODS.map(([split]) => period(split).cancelled_pct),
                  remark: 'Cancellations jump in 2026',
                },
              ]}
            />
          </Figure>
        }
        caption="of flights cancelled, January to August 2026"
        title="Far more flights were cancelled in 2026 than in the years the model learned from"
      >
        In the same months of 2023-24, <Num>{pct(before.cancelled_pct)}</Num> of flights were cancelled. The share leaving 30+ min late barely
        changed: <Num>{pct(before.late_30_pct)}</Num> then, and <Num>{pct(after.late_30_pct)}</Num> in 2026.
      </Finding>
    </ul>
  )
}
