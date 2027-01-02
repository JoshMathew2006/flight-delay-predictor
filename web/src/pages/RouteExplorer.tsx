import { useState } from 'react'
import { PairLines } from '../components/charts'
import { Choice, Figure, Label, Note, Num, PageTitle, Pending, Section, Select, TableToggle } from '../components/ui'
import type { Cell, Index, RouteFile } from '../lib/data'
import { airlineName, count, MODEL_LABEL, pct, place, useData } from '../lib/data'
import { CountUp } from '../lib/motion'
import { hourLabel, WEEKDAYS } from '../lib/time'

/** Combine cells into one average, weighted by flights. */
function average(cells: Cell[]) {
  const flights = cells.reduce((sum, c) => sum + c[1], 0)
  const mean = (i: 2 | 3 | 4 | 5) => cells.reduce((sum, c) => sum + c[1] * c[i], 0) / flights / 100
  return { flights, earlyLate: mean(2), earlyCancelled: mean(3), sameDayLate: mean(4), sameDayCancelled: mean(5) }
}

function Explorer({ index }: { index: Index }) {
  const [origin, setOrigin] = useState('EWR')
  const [chosenDest, setDest] = useState('ORD')
  const [chosenAirline, setAirline] = useState('')
  const [by, setBy] = useState<'hour' | 'weekday'>('hour')
  const { data, failed } = useData<RouteFile>(`routes/${origin}.json`)

  const dests = Object.keys(data ?? {}).sort((a, b) => place(index, a).localeCompare(place(index, b)))
  const dest = data && !(chosenDest in data) ? dests[0] : chosenDest
  const route = data?.[dest] ?? {}
  const airlines = Object.keys(route).sort((a, b) => airlineName(index, a).localeCompare(airlineName(index, b)))
  const airline = airlines.includes(chosenAirline) ? chosenAirline : ''
  const cells = airlines.filter((a) => !airline || a === airline).flatMap((a) => route[a][by])
  const levels = [...new Set(cells.map((c) => c[0]))].sort((a, b) => a - b)
  const label = (level: number) => (by === 'hour' ? hourLabel(level) : WEEKDAYS[level - 1])
  const rows = levels.map((level) => ({ label: label(level), ...average(cells.filter((c) => c[0] === level)) }))
  // The charts also need the empty hours in between, so gaps are drawn at their true width.
  const first = levels[0] ?? 0
  const span = Array.from({ length: (levels[levels.length - 1] ?? 0) - first + 1 }, (_, i) => label(first + i))
  const line = (early: 'earlyLate' | 'earlyCancelled', sameDay: 'sameDayLate' | 'sameDayCancelled') =>
    span.map((name) => {
      const row = rows.find((r) => r.label === name)
      return { label: name, flights: row?.flights ?? 0, early: row?.[early] ?? null, sameDay: row?.[sameDay] ?? null }
    })

  return (
    <>
      <div className="holo-rule border-t border-line pb-16 pt-16">
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-3">
          <Select label="From" value={origin} onChange={setOrigin} options={Object.entries(index.airports).map(([code, name]) => [code, `${name} (${code})`])} />
          <Select label="To" value={dest} onChange={setDest} options={dests.map((code) => [code, `${place(index, code)} (${code})`])} />
          <Select label="Airline" value={airline} onChange={setAirline} options={[['', 'All airlines'], ...airlines.map((code): [string, string] => [code, airlineName(index, code)])]} />
        </div>
      </div>

      {!data ? (
        <Pending failed={failed} />
      ) : (
          <Section
            eyebrow={`Route \u00b7 ${origin} \u2192 ${dest}`}
            title={`${index.airports[origin]} to ${place(index, dest)}`}
            intro={
              <>
                These are the average forecasts for <Num className="text-ink">{count(average(cells).flights)}</Num> flights on{' '}
                {airline ? airlineName(index, airline) : 'all airlines'}, January to August <Num>2026</Num>.
              </>
            }
          >
            <Totals cells={cells} />
            <div className="mb-10 mt-16">
              <Choice label="Break down by" options={[['hour', 'By scheduled hour'], ['weekday', 'By weekday']]} value={by} onChange={setBy} />
            </div>
            <div className="grid gap-x-16 gap-y-14 lg:grid-cols-2">
              <Figure title="Average chance of leaving 30+ min late" read="Higher line = more likely to leave 30+ min late.">
                <PairLines rows={line('earlyLate', 'sameDayLate')} />
              </Figure>
              <Figure title="Average chance of being cancelled" read="Higher line = more likely to be cancelled.">
                <PairLines rows={line('earlyCancelled', 'sameDayCancelled')} />
              </Figure>
            </div>
            <TableToggle
              head={[by === 'hour' ? 'Hour' : 'Weekday', 'Flights', 'Week-ahead: 30+ min late (7 days before)', 'Day-of: 30+ min late (3 hours before)', 'Week-ahead: cancelled (7 days before)', 'Day-of: cancelled (3 hours before)']}
              rows={rows.map((r) => [
                by === 'hour' ? <Num>{r.label}</Num> : r.label, count(r.flights), pct(r.earlyLate), pct(r.sameDayLate), pct(r.earlyCancelled), pct(r.sameDayCancelled),
              ])}
            />
            <Note>
              These are averages of what the forecasts said, not of what happened. Hours with few flights are less certain. In 2026 the
              day-of forecast's chances ran a few points off in some risk groups, so treat them with more care. The two
              charts have different scales. Only routes with at least {index.minRouteFlights} flights in 2026 are listed.
            </Note>
          </Section>
      )}
    </>
  )
}

function Totals({ cells }: { cells: Cell[] }) {
  const all = average(cells)
  const items: [string, number, number][] = [
    ['30+ min late', all.earlyLate, all.sameDayLate],
    ['Cancelled', all.earlyCancelled, all.sameDayCancelled],
  ]
  return (
    <div className="grid gap-x-16 gap-y-10 sm:grid-cols-2">
      {items.map(([label, early, sameDay]) => (
        <div key={label}>
          <h3 className="font-medium">{label}</h3>
          <dl className="mt-5 grid grid-cols-2 gap-6">
            {([[MODEL_LABEL.early, early], [MODEL_LABEL.same_day, sameDay]] as const).map(([name, value]) => (
              <div key={name}>
                <dt className="text-xs text-muted"><Label text={name} /></dt>
                <dd className={`mt-2 font-mono text-4xl tracking-tighter sm:text-5xl ${name === MODEL_LABEL.same_day ? 'text-accent' : ''}`}>
                  <CountUp value={value} format={(v) => pct(v)} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}

export default function RouteExplorer() {
  const { data, failed } = useData<Index>('index.json')
  return (
    <>
      <PageTitle eyebrow="By hour and weekday · 2026" title="Route Explorer">
        This page shows which hours and weekdays the forecasts rated riskiest on each route. When you
        are planning a trip, use the week-ahead line. The day-of line shows how risk looked 3 hours before departure, which you
        can't see when booking.
      </PageTitle>
      {data ? <Explorer index={data} /> : <Pending failed={failed} />}
    </>
  )
}
