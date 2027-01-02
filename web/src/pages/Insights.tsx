import { useState } from 'react'
import { ACCENT, BLOCKS, DepartureCurves, DotRows, PeriodLines, TrendLine } from '../components/charts'
import { Choice, Figure, Label, Note, Num, PageTitle, Pending, Section, TableToggle } from '../components/ui'
import type { Index, Insights as Data, Rates } from '../lib/data'
import { airlineName, count, MODEL_LABEL, pct, PERIODS, place, useData } from '../lib/data'
import { hourLabel, MONTHS, WEEKDAYS } from '../lib/time'

type Measure = 'on_time_pct' | 'late_30_pct' | 'cancelled_pct'
const MEASURES: [Measure, string][] = [
  ['on_time_pct', 'On time (under 15 min)'],
  ['late_30_pct', '30+ min late'],
  ['cancelled_pct', 'Cancelled'],
]
/** What a higher or longer line means, per measure. */
const MEANS: Record<Measure, string> = {
  on_time_pct: 'more flights on time',
  late_30_pct: 'more flights 30+ min late',
  cancelled_pct: 'more flights cancelled',
}
/** One remark per year-by-year chart. The rates are final, so these are fixed text. */
const REMARKS: Record<Measure, string> = {
  on_time_pct: 'Slightly lower',
  late_30_pct: 'Barely changed',
  cancelled_pct: 'Jumps in 2026',
}
const RATE_HEAD = ['Flights', ...MEASURES.map(([, label]) => label)]
const rateCells = (r: Rates) => [count(r.flights), ...MEASURES.map(([key]) => pct(r[key]))]
const MIN_GROUP_FLIGHTS = 500

type Grouping = 'airline' | 'airport' | 'hour' | 'month' | 'day_of_week'
const GROUPINGS: [Grouping, string][] = [
  ['airline', 'Airline'], ['airport', 'Airport'], ['hour', 'Scheduled hour'], ['month', 'Month'], ['day_of_week', 'Day of week'],
]

const FEATURES: Record<string, string> = {
  CRS_DEP_LOCAL_MIN: 'Scheduled departure time',
  CRS_ARR_LOCAL_MIN: 'Scheduled arrival time',
  MONTH: 'Month',
  DAY_OF_WEEK: 'Day of week',
  DAYS_TO_HOLIDAY: 'Days to nearest holiday',
  IS_HOLIDAY: 'Holiday',
  OP_UNIQUE_CARRIER: 'Airline',
  ORIGIN: 'Departure airport',
  DEST: 'Destination',
  DISTANCE: 'Distance',
  AIRLINE_LATE_RATE_90D: 'Airline: recent delays',
  AIRLINE_CXL_RATE_90D: 'Airline: recent cancellations',
  ROUTE_LATE_RATE_90D: 'Route: recent delays',
  ROUTE_CXL_RATE_90D: 'Route: recent cancellations',
  ORIGIN_SCHED_DEPS_HOUR: 'Flights leaving that hour',
  ORIGIN_SCHED_ARRS_HOUR: 'Flights arriving that hour',
  FIRST_FLIGHT_OF_DAY: "Plane's first flight of day",
  TURNAROUND_MIN: 'Time between flights',
  PREV_ARRIVED_BY_CUTOFF: 'Previous flight has arrived',
  PREV_DEP_DELAY_KNOWN: 'Previous flight left late',
  PREV_ARR_DELAY_KNOWN: 'Previous flight arrived late',
  EARLIER_FLIGHTS_TODAY: 'Earlier flights that day',
  EARLIER_MAX_DEP_DELAY_KNOWN: "Plane's worst delay that day",
  ORIGIN_NOT_DEP15_RATE_3H: 'Airport, past 3 hours: 15+ min late',
  ORIGIN_NOT_DEP30_RATE_3H: 'Airport, past 3 hours: 30+ min late',
  PREV_ORIGIN_NOT_DEP15_RATE_3H: 'Last airport: 15+ min late',
  PREV_ORIGIN_NOT_DEP30_RATE_3H: 'Last airport: 30+ min late',
}
const featureName = (code: string) => FEATURES[code] ?? code

function SplitSection({ data }: { data: Data }) {
  const rows = PERIODS.map(([split, label, detail]) => ({ label, detail, ...data.split.find((s) => s.months === 'Jan-Aug' && s.split === split)! }))
  const [first, , last] = rows
  return (
    <Section
      eyebrow="Year by year · January to August"
      title="How 2026 differs from earlier years"
      intro={
        <>
          Cancelled flights went from <Num className="text-ink">{pct(first.cancelled_pct)}</Num> of all flights in 2023-24 to{' '}
          <Num className="text-ink">{pct(last.cancelled_pct)}</Num> in 2026. Delays of 30+ minutes went from{' '}
          <Num className="text-ink">{pct(first.late_30_pct)}</Num> to <Num className="text-ink">{pct(last.late_30_pct)}</Num>.
        </>
      }
    >
      <div className="grid gap-x-10 gap-y-14 md:grid-cols-3">
        {MEASURES.map(([key, label]) => (
          <Figure key={key} title={label} read={`Higher point = ${MEANS[key]}.`}>
            <PeriodLines rows={rows} series={[{ label: 'Share', color: ACCENT, values: rows.map((r) => r[key]), remark: REMARKS[key] }]} />
          </Figure>
        ))}
      </div>
      <TableToggle
        head={['Period', 'Months', ...RATE_HEAD]}
        text={[1]}
        rows={data.split.map((s) => [
          <Label text={PERIODS.filter(([split]) => split === s.split).map(([, years, use]) => `${years} (${use})`)[0]} />,
          s.split === 'TEST' ? 'Jan-Aug' : s.months,
          ...rateCells(s),
        ])}
      />
      <Note>The 2026 records end in August, so every point covers January to August only. Each chart has its own scale, so compare points within a chart, not between charts.</Note>
    </Section>
  )
}

function GroupSection({ data, index }: { data: Data; index: Index }) {
  const [grouping, setGrouping] = useState<Grouping>('airline')
  const named = grouping === 'airline' || grouping === 'airport'
  const label = (level: string | number) => {
    if (grouping === 'airline') return airlineName(index, String(level))
    if (grouping === 'airport') return index.airports[level] ?? String(level)
    if (grouping === 'hour') return hourLabel(Number(level))
    return (grouping === 'month' ? MONTHS : WEEKDAYS)[Number(level) - 1]
  }
  const rows = data.groups
    .filter((g) => g.grouping === grouping && g.flights >= MIN_GROUP_FLIGHTS)
    .sort((a, b) => (named ? b.late_30_pct - a.late_30_pct : Number(a.level) - Number(b.level)))
  const ranked = [...rows].sort((a, b) => b.late_30_pct - a.late_30_pct)
  const worst = ranked[0]
  const best = ranked[ranked.length - 1]
  return (
    <Section
      eyebrow="Who, where and when"
      title="Which flights run late? 2023‑24 (learned from)"
      intro={
        <>
          Delays of 30+ minutes were most common for {label(worst.level)} (<Num className="text-ink">{pct(worst.late_30_pct)}</Num>) and
          least common for {label(best.level)} (<Num className="text-ink">{pct(best.late_30_pct)}</Num>).
        </>
      }
    >
      <Choice label="Group by" options={GROUPINGS} value={grouping} onChange={setGrouping} />
      <div className="mt-10 grid gap-x-14 gap-y-14 lg:grid-cols-3">
        {MEASURES.map(([key, title]) => {
          const points = rows.map((r) => ({ label: label(r.level), value: r[key], flights: r.flights }))
          const lowest = key === 'on_time_pct' // for on-time flights, the lowest share is the worst
          if (named) points.sort((a, b) => (lowest ? a.value - b.value : b.value - a.value)) // worst first
          const worstPoint = points.reduce((a, b) => ((lowest ? b.value < a.value : b.value > a.value) ? b : a))
          return (
            <Figure key={key} title={title} read={named ? `Longer line = ${MEANS[key]}. Worst at the top.` : `Higher line = ${MEANS[key]}.`} sub={named && <>{lowest ? 'Lowest' : 'Highest'}: <span className="text-accent">{worstPoint.label}</span></>}>
              {named ? <DotRows rows={points} highlight={worstPoint.label} /> : <TrendLine rows={points} worst={lowest ? 'lowest' : 'highest'} />}
            </Figure>
          )
        })}
      </div>
      <TableToggle head={['Group', ...RATE_HEAD]} rows={rows.map((r) => [label(r.level), ...rateCells(r)])} />
      <Note>
        Share of all scheduled flights. {named && 'Each chart has its own order, worst first. '}Flights that left 15 to 29 minutes late are not in any of the three charts. Airlines fly different
        routes at different times, so this is not a fair ranking. Groups with fewer than {MIN_GROUP_FLIGHTS} flights are hidden.
      </Note>
    </Section>
  )
}

function RouteSection({ data, index }: { data: Data; index: Index }) {
  const lists = (['worst', 'best'] as const).map((name) => ({
    name,
    rows: data.routes.filter((r) => r.list === name).sort((a, b) => a.rank - b.rank),
  }))
  const max = Math.max(...data.routes.map((r) => r.disrupted_pct)) // same scale for both lists
  const [worst, best] = lists.map((l) => l.rows[0])
  return (
    <Section
      eyebrow="Routes"
      title="Best and worst routes, 2023‑24 (learned from)"
      intro={
        <>
          {index.airports[worst.origin]} to {place(index, worst.dest)} was the worst, with{' '}
          <Num className="text-ink">{pct(worst.disrupted_pct)}</Num> of flights 30+ minutes late or cancelled.{' '}
          {index.airports[best.origin]} to {place(index, best.dest)} was the best, at{' '}
          <Num className="text-ink">{pct(best.disrupted_pct)}</Num>.
        </>
      }
    >
      <div className="grid gap-x-20 gap-y-14 lg:grid-cols-2">
        {lists.map(({ name, rows }) => (
          <Figure
            key={name}
            read="Longer line = more flights late or cancelled. Both charts use the same scale."
            title={`${name === 'worst' ? 'Worst' : 'Best'} ${rows.length}: 30+ min late or cancelled`}
            sub={<>{name === 'worst' ? 'Highest' : 'Lowest'}: <span className="text-accent">{index.airports[rows[0].origin]} to {place(index, rows[0].dest)}</span></>}
          >
            <DotRows mono labelWidth="4.5rem" max={max} highlight={`${rows[0].origin}\u2192${rows[0].dest}`} rows={rows.map((r) => ({ label: `${r.origin}\u2192${r.dest}`, value: r.disrupted_pct, flights: r.flights }))} />
          </Figure>
        ))}
      </div>
      <TableToggle
        head={['Route', 'To', ...RATE_HEAD, 'Late or cancelled']}
        text={[1]}
        rows={data.routes.map((r) => [<Num>{r.origin}→{r.dest}</Num>, place(index, r.dest), ...rateCells(r), pct(r.disrupted_pct)])}
      />
      <Note>Only routes with at least 500 flights. The very top and bottom of any ranking are partly down to luck.</Note>
    </Section>
  )
}

function ImportanceSection({ data }: { data: Data }) {
  const models = (['early', 'same_day'] as const).map((model) => ({
    title: MODEL_LABEL[model],
    rows: data.importance.filter((f) => f.model === model).sort((a, b) => b.gain_pct - a.gain_pct).slice(0, 10),
  }))
  const [early, sameDay] = models.map((m) => m.rows[0])
  return (
    <Section
      eyebrow="Inside the model"
      title="What the forecasts pay attention to (feature importance)"
      intro={
        <>
          Lines show each item's share of influence. The week-ahead forecast relies most on "{featureName(early.feature)}" (
          <Num className="text-ink">{pct(early.gain_pct, 0)}</Num>). The day-of forecast relies most on "{featureName(sameDay.feature)}" (
          <Num className="text-ink">{pct(sameDay.gain_pct, 0)}</Num>).
        </>
      }
    >
      <div className="grid gap-x-20 gap-y-14 lg:grid-cols-2">
        {models.map(({ title, rows }) => (
          <Figure key={title} read="Longer line = the forecast leans on it more." title={`Top 10: ${title}`} sub={<>Most influence: <span className="text-accent">{featureName(rows[0].feature)}</span></>}>
            <DotRows labelWidth="clamp(8.5rem, 38%, 12rem)" highlight={featureName(rows[0].feature)} rows={rows.map((r) => ({ label: featureName(r.feature), value: r.gain_pct }))} />
          </Figure>
        ))}
      </div>
      <TableToggle
        head={['Information used', 'Forecast', 'Name in the data', 'Share of influence (gain)']}
        text={[1, 2]}
        rows={data.importance.map((f) => [
          featureName(f.feature), <Label text={MODEL_LABEL[f.model]} />, <Num className="text-muted">{f.feature}</Num>, pct(f.gain_pct),
        ])}
      />
      <Note>
        Influence (gain) is how much each item helped the model while it was learning. It does not mean the item causes delays. It also
        tends to favor items with many possible values, such as destination.
      </Note>
    </Section>
  )
}

function CurveSection({ data }: { data: Data }) {
  const at30 = data.km.find((r) => r.minute === 30)!
  const ranked = [...BLOCKS].sort((a, b) => at30[b.key] - at30[a.key])
  const [slowest, fastest] = [ranked[0], ranked[ranked.length - 1]]
  const name = (block: (typeof BLOCKS)[number]) => block.key.toLowerCase()
  return (
    <Section
      eyebrow="Waiting time"
      title="How long flights wait to leave, 2023‑24 (learned from)"
      intro={
        <>
          Thirty minutes after their scheduled time, <Num className="text-ink">{pct(at30[slowest.key])}</Num> of {name(slowest)} flights had still not
          left, against <Num className="text-ink">{pct(at30[fastest.key])}</Num> of {name(fastest)} flights.
        </>
      }
    >
      <Figure title="Share of flights still waiting to leave" read="Higher line = more flights still waiting. A faster drop means flights leave sooner.">
        <DepartureCurves rows={data.km} height={480} />
      </Figure>
      <TableToggle
        head={['Minutes after scheduled time', ...BLOCKS.map((b) => `${b.label} (${b.hours})`)]}
        rows={data.km.filter((r) => r.minute % 15 === 0).map((r) => [<Num>{r.minute}</Num>, ...BLOCKS.map((b) => pct(r[b.key]))])}
      />
      <Note>Each line follows flights scheduled in one part of the day (Kaplan-Meier curves). Cancelled flights never leave, so the lines never reach zero.</Note>
    </Section>
  )
}

export default function Insights() {
  const insights = useData<Data>('insights.json')
  const index = useData<Index>('index.json')
  return (
    <>
      <PageTitle eyebrow="Background · exploratory" title="Insights">
        This page shows when, where and with whom flights run late, and what the forecasts pay attention to. It helps explain the results,
        but it was added after the final test, so treat it as background (exploratory analysis).
      </PageTitle>
      {insights.data && index.data ? (
        <>
          <SplitSection data={insights.data} />
          <GroupSection data={insights.data} index={index.data} />
          <RouteSection data={insights.data} index={index.data} />
          <ImportanceSection data={insights.data} />
          <CurveSection data={insights.data} />
        </>
      ) : (
        <Pending failed={insights.failed || index.failed} />
      )}
    </>
  )
}
