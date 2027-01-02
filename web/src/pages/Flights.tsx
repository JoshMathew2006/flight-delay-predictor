import { Fragment, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Flag, OUTCOME_COLOR, OutcomeBar, OutcomeKey } from '../components/charts'
import { Choice, inputClass, Label, Note, Num, PageTitle, Pending, Select } from '../components/ui'
import type { FlightRow, Index } from '../lib/data'
import { airlineName, clock, count, MODEL_LABEL, OUTCOME_LABEL, OUTCOMES, pct, place, useData } from '../lib/data'

const REASONS: Record<string, string> = { A: 'airline', B: 'weather', C: 'air traffic control', D: 'security' }

const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })

function whatHappened(flight: FlightRow) {
  const [, , , , , , , , outcome, depTime, delay, reason, diverted] = flight
  if (outcome === 2) return `Cancelled${reason && REASONS[reason] ? ` (reason: ${REASONS[reason]})` : ''}`
  const text = `Left at ${clock(depTime)}, ${delay ? `${count(delay)} min late` : 'on time or early'}`
  return diverted ? `${text}. It was later diverted to another airport` : text
}

function Forecast({ title, late, cancelled }: { title: string; late: number; cancelled: number }) {
  const values = [100 - late - cancelled, late, cancelled]
  return (
    <div>
      <h3 className="mb-3 text-sm text-ink"><Label text={title} /></h3>
      <OutcomeBar late={late} cancelled={cancelled} />
      <dl className="mt-4 space-y-2 text-sm">
        {OUTCOMES.map((outcome, i) => (
          <div key={outcome} className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-2 text-muted">
              <span aria-hidden className="size-2" style={{ background: OUTCOME_COLOR[outcome] }} />
              {OUTCOME_LABEL[outcome]}
            </dt>
            <dd><Num>{pct(values[i])}</Num></dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** The flight as one row of an airport departure board, with its forecasts below. */
function Detail({ flight, origin, index }: { flight: FlightRow; origin: string; index: Index }) {
  const [sched, airline, dest, earlyLate, earlyCancelled, sameDayLate, sameDayCancelled, linked] = flight
  const miles = index.miles[origin]?.[dest]
  const cells: [string, string, string][] = [
    ['Scheduled', clock(sched), ''],
    ['To', `${dest} ${place(index, dest)}`, ''],
    ['Airline', airlineName(index, airline), ''],
    ['Miles', miles ? count(miles) : 'unknown', ''],
    ['What happened', whatHappened(flight), 'col-span-2 lg:col-span-1'],
  ]
  return (
    <div className="border-l border-accent bg-panel px-5 py-8 sm:px-8">
      <dl className="grid grid-cols-2 gap-x-8 gap-y-6 font-mono uppercase tabular-nums lg:grid-cols-[auto_1.3fr_auto_auto_1.7fr]">
        {cells.map(([name, value, span]) => (
          <div key={name} className={span}>
            <dt className="eyebrow">{name}</dt>
            <dd className="mt-2 text-base leading-snug tracking-wide">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-8 grid gap-x-16 gap-y-10 border-t border-line pt-8 md:grid-cols-2">
        <Forecast title={MODEL_LABEL.early} late={earlyLate / 100} cancelled={earlyCancelled / 100} />
        <Forecast title={MODEL_LABEL.same_day} late={sameDayLate / 100} cancelled={sameDayCancelled / 100} />
      </div>
      {!linked && (
        <Note>The records do not show which flight this plane flew before, so the day-of forecast repeats the week-ahead forecast.</Note>
      )}
    </div>
  )
}

const dayOfRisk = (flight: FlightRow) => flight[5] + flight[6]

/** The day-of risk that puts a flight in the top 10% of all that day's flights from the airport. */
function flagLine(flights: FlightRow[]) {
  const risks = flights.map(dayOfRisk).sort((a, b) => b - a)
  return risks[Math.max(0, Math.round(risks.length / 10) - 1)]
}

function FlightList({ flights, flagFrom, origin, index }: { flights: FlightRow[]; flagFrom: number; origin: string; index: Index }) {
  const [open, setOpen] = useState<number | null>(0) // the first flight starts open as an example
  const columns = 'grid w-full grid-cols-[3rem_1fr_auto] items-center gap-x-3 sm:grid-cols-[3.5rem_1.3fr_1fr_6rem_6rem_4.5rem_10.5rem] sm:gap-x-4'
  return (
    <div className="border-b border-line">
      <div className={`${columns} eyebrow items-end pb-3`}>
        <span>Time</span>
        <span>To</span>
        <span className="hidden sm:block">Airline</span>
        <span className="hidden text-right sm:block">Week-ahead risk*</span>
        <span className="hidden text-right sm:block">Day-of risk*</span>
        <span className="hidden sm:block" />
        <span className="text-right">What happened</span>
        <span className="col-span-full mt-2 font-sans text-xs normal-case tracking-normal text-muted">
          *Risk = chance of leaving 30+ min late or being cancelled
        </span>
      </div>
      {flights.map((flight, i) => {
        const [sched, airline, dest, earlyLate, earlyCancelled, sameDayLate, sameDayCancelled, , outcome] = flight
        const early = pct((earlyLate + earlyCancelled) / 100)
        const sameDay = pct((sameDayLate + sameDayCancelled) / 100)
        const flag = dayOfRisk(flight) >= flagFrom && <Flag hit={outcome !== 0} />
        return (
          <Fragment key={i}>
            <button
              type="button"
              aria-expanded={open === i}
              onClick={() => setOpen(open === i ? null : i)}
              className={`${columns} border-t border-line py-4 text-left font-mono text-sm uppercase tabular-nums hover:bg-panel`}
            >
              <span className={open === i ? 'text-accent' : ''}>{clock(sched)}</span>
              <span className="min-w-0 break-words">{dest} <span className="text-muted">{place(index, dest)}</span></span>
              <span className="hidden truncate text-muted sm:block">{airlineName(index, airline)}</span>
              <span className="hidden text-right text-muted sm:block">{early}</span>
              <span className="hidden text-right sm:block">{sameDay}</span>
              <span className="hidden sm:block">{flag}</span>
              <span className="flex items-center justify-end gap-2 whitespace-nowrap text-right text-xs">
                <span aria-hidden className="size-2.5 shrink-0" style={{ background: OUTCOME_COLOR[OUTCOMES[outcome]] }} />
                {OUTCOME_LABEL[OUTCOMES[outcome]]}
              </span>
              <span className="col-span-2 col-start-2 mt-1.5 text-xs normal-case text-muted sm:hidden">
                Risk: week-ahead {early}, day-of <span className="mr-2 text-ink">{sameDay}</span> {flag}
              </span>
            </button>
            {open === i && <Detail flight={flight} origin={origin} index={index} />}
          </Fragment>
        )
      })}
    </div>
  )
}

function Browser({ index }: { index: Index }) {
  const [params, setParams] = useSearchParams()
  const [airline, setAirline] = useState('')
  const [dest, setDest] = useState('')
  const asked = params.get('date') ?? ''
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked >= index.firstDate && asked <= index.lastDate
  const date = valid ? asked : index.defaultDate
  const askedOrigin = params.get('airport') ?? params.get('from') ?? '' // older links used `from`
  const origin = askedOrigin in index.airports ? askedOrigin : 'EWR'
  const { data, failed } = useData<FlightRow[]>(`flights/${origin}/${date}.json`)

  // A filter that does not exist on the new day falls back to "all".
  const airlines = [...new Set(data?.map((f) => f[1]))].sort((a, b) => airlineName(index, a).localeCompare(airlineName(index, b)))
  const dests = [...new Set(data?.map((f) => f[2]))].sort((a, b) => place(index, a).localeCompare(place(index, b)))
  const byAirline = airlines.includes(airline) ? airline : ''
  const byDest = dests.includes(dest) ? dest : ''
  const shown = data?.filter((f) => (!byAirline || f[1] === byAirline) && (!byDest || f[2] === byDest))
  const cancelled = data?.filter((f) => f[8] === 2).length ?? 0
  const go = (airport: string, day: string) => setParams({ airport, date: day }, { replace: true })

  return (
    <>
      <div className="holo-rule border-t border-line pt-16">
        <p className="eyebrow mb-1">From</p>
        <Choice
          label="Departure airport"
          options={Object.entries(index.airports).map(([code, name]) => [code, `${name} (${code})`])}
          value={origin}
          onChange={(code) => go(code, date)}
        />
        <div className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-3">
          <label className="block min-w-0">
            <span className="eyebrow">Date</span>
            <input
              type="date"
              className={`${inputClass} font-mono`}
              value={date}
              min={index.firstDate}
              max={index.lastDate}
              onChange={(event) => event.target.value && go(origin, event.target.value)}
            />
          </label>
          <Select
            label="Airline"
            value={byAirline}
            onChange={setAirline}
            options={[['', 'All airlines'], ...airlines.map((code): [string, string] => [code, airlineName(index, code)])]}
          />
          <Select
            label="To"
            value={byDest}
            onChange={setDest}
            options={[['', 'All destinations'], ...dests.map((code): [string, string] => [code, `${place(index, code)} (${code})`])]}
          />
        </div>
        {!valid && data && (
          <p className="mt-8 text-ink">
            Showing a stormy day; pick any date. <span className="text-muted">
              <Num>{count(cancelled)}</Num> of <Num>{count(data.length)}</Num> flights from {index.airports[origin]} were cancelled on {longDate(date)}
              {origin === 'EWR' && ', the most of any day in the 2026 data'}.
            </span>
          </p>
        )}
      </div>

      <div className="mb-8 mt-14 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {shown && <><Num className="text-ink">{count(shown.length)}</Num> {shown.length === 1 ? 'flight' : 'flights'}. Select one to see its full forecast.</>}
        </p>
        <OutcomeKey />
        <p className="w-full text-xs text-faint">
          Risk = chance of leaving 30+ min late or being cancelled. Flagged = day-of risk in the top 10% of that day's flights from this airport.
        </p>
      </div>
      {!data || !shown ? (
        <Pending failed={failed} />
      ) : shown.length === 0 ? (
        <p className="border-t border-line py-10 text-muted">No flights match these filters.</p>
      ) : (
        <FlightList key={`${origin} ${date} ${byAirline} ${byDest}`} flights={shown} flagFrom={flagLine(data)} origin={origin} index={index} />
      )}
      <Note>
        Times are local. One flight cannot tell you whether a forecast
        is good. Even a 20% risk should come true about 1 time in 5.
      </Note>
    </>
  )
}

export default function Flights() {
  const { data, failed } = useData<Index>('index.json')
  return (
    <>
      <PageTitle eyebrow="Look up · January to August 2026" title="Flights">
        Pick an airport and a day in 2026 to see what the model expected for each flight and what really happened. It lets you judge the
        forecasts on real flights, hits and misses alike.
      </PageTitle>
      {data ? <Browser index={data} /> : <Pending failed={failed} />}
    </>
  )
}
