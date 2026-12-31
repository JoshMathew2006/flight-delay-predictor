import { useState } from 'react'
import { CalibrationChart } from '../components/charts'
import { Choice, Figure, Label, Note, Num, PageTitle, Pending, Section, StackedTable, TableToggle, Tag } from '../components/ui'
import type { Model, Results as Data } from '../lib/data'
import { count, MODEL_LABEL, OUTCOME_LABEL, OUTCOMES, pct, signed, useData } from '../lib/data'
import { CountUp } from '../lib/motion'

const MODELS = Object.entries(MODEL_LABEL) as [Model, string][]
const ROLES: Record<string, string> = {
  'primary 1': 'Main comparison 1 (primary)',
  'primary 2': 'Main comparison 2 (primary)',
  supporting: 'Supporting comparison',
  'sensitivity analysis': 'Extra test (sensitivity analysis)',
}
const verdict = (passes: boolean) => <Tag accent={passes}>{passes ? 'Pass' : 'Fail'}</Tag>

function Scores({ data }: { data: Data }) {
  return (
    <Section
      eyebrow="Test score · 2026"
      title="Forecast error (Brier score, lower is better)"
      intro="How far the forecast chances were from what really happened, on average. 0 is perfect and 2 is the worst possible. The likely range shows how much each score could shift by chance (95% confidence interval)."
    >
      <div className="grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
        {data.brier.map((row) => {
          const rule = data.pass.find((p) => p.model === row.model)
          return (
            <div key={row.model}>
              <div className="flex items-start justify-between gap-3 lg:min-h-12">
                <h3 className="text-sm leading-snug"><Label text={MODEL_LABEL[row.model]} /></h3>
                {rule ? verdict(rule.passes) : <span className="whitespace-nowrap font-mono text-xs uppercase tracking-widest text-faint">To beat</span>}
              </div>
              <Num className={`mt-4 block text-5xl tracking-tighter ${row.model === 'same_day' ? 'text-accent' : ''}`}>
                <CountUp value={row.brier} format={(v) => v.toFixed(3)} />
              </Num>
              <p className="mt-3 text-xs text-faint">
                Likely range <Num>{row.ci_lower.toFixed(3)}</Num> to <Num>{row.ci_upper.toFixed(3)}</Num>
              </p>
            </div>
          )
        })}
      </div>
      <h3 className="mb-4 mt-16 text-xl font-semibold tracking-tight">How much better is one than the other?</h3>
      <StackedTable
        head={['Comparison', 'Purpose', 'Change in error', 'Likely range (95% confidence interval)']}
        text={[1]}
        rows={data.comparisons.map((c) => [
          <><Label text={MODEL_LABEL[c.model]} /><br /><span className="text-muted">vs</span> <Label text={MODEL_LABEL[c.comparison]} /></>,
          <Label text={ROLES[c.role] ?? c.role} />,
          signed(c.difference, 3),
          `${signed(c.ci_lower, 3)} to ${signed(c.ci_upper, 3)}`,
        ])}
      />
      <Note>Below zero means the first one made smaller errors. Every likely range stays below zero, so none of these improvements looks like luck.</Note>
    </Section>
  )
}

function PassRule({ data }: { data: Data }) {
  return (
    <Section
      eyebrow="Pass or fail"
      title="Success test set in advance"
      intro="The rules were written down before the test, so they could not be bent to fit the results. A forecast must beat its comparison. Its percentages must also be within 3 points of what really happened in at least 8 of 10 risk groups, for all three outcomes. Risk groups (deciles) are flights sorted from lowest to highest risk and cut into 10 equal parts. The table counts how many groups were close enough."
    >
      <StackedTable
        head={['Forecast', 'Compared with', 'Beats it?', ...OUTCOMES.map((o) => OUTCOME_LABEL[o]), 'Result']}
        text={[1, 2]}
        rows={data.pass.map((p) => [
          <Label text={MODEL_LABEL[p.model]} />,
          <Label text={MODEL_LABEL[p.comparison]} />,
          p.beats_comparison ? 'Yes' : 'No',
          ...OUTCOMES.map((o) => {
            const good = p[`good_deciles_${o}`]
            return <span className={good >= 8 ? '' : 'text-faint'}>{good}/10</span>
          }),
          verdict(p.passes),
        ])}
      />
    </Section>
  )
}

function Calibration({ data }: { data: Data }) {
  const [model, setModel] = useState<Model>('early')
  const rows = data.calibration.filter((d) => d.model === model)
  return (
    <Section
      eyebrow="Reliability"
      title="Do the percentages hold up? (calibration)"
      intro="When the forecast says 20%, does it really happen about 20% of the time? Each dot is one of the 10 risk groups. Left to right is what the forecast said. Bottom to top is how often it really happened. Dots on the dashed line are a perfect match, and filled dots in the gray band are within 3 points. Hollow dots are further off."
    >
      <Choice label="Forecast" options={MODELS.map(([key, label]) => [key, <Label key={key} text={label} />])} value={model} onChange={setModel} />
      <div className="mt-10 grid gap-x-10 gap-y-14 lg:grid-cols-3">
        {OUTCOMES.map((outcome) => {
          const deciles = rows.filter((d) => d.outcome === outcome)
          return (
            <Figure
              key={outcome}
              title={OUTCOME_LABEL[outcome]}
              sub={<><Num className="text-ink">{deciles.filter((d) => d.within_3_pts).length}/10</Num> groups within 3 points</>}
            >
              <CalibrationChart deciles={deciles} />
            </Figure>
          )
        })}
      </div>
      <TableToggle
        head={['Outcome', 'Risk group (decile)', 'Flights', 'Forecast said (predicted)', 'Really happened (observed)', 'Gap (points)', 'Within 3 points']}
        rows={rows.map((d) => [
          OUTCOME_LABEL[d.outcome], d.decile, count(d.flights), pct(100 * d.predicted), pct(100 * d.observed),
          signed(d.gap_pts), d.within_3_pts ? 'Yes' : 'No',
        ])}
      />
      <Note>
        Day-of results may look a little better than they would in real life. The records show the plane that flew in the end, and airlines
        sometimes swap planes in the last 3 hours. "Week-ahead + plane schedule" is an extra test, not a main result.
      </Note>
    </Section>
  )
}

export default function Results() {
  const { data, failed } = useData<Data>('results.json')
  return (
    <>
      <PageTitle eyebrow="The test · 2026" title="Results">
        {data ? (
          <>
            This page shows how close the forecasts came on <Num className="text-ink">{count(data.brier[0].test_flights)}</Num> flights
            over <Num className="text-ink">{data.brier[0].test_dates}</Num> days in 2026. The model was locked first and tested only once,
            so these scores are a fair picture of how it does on new flights.
          </>
        ) : (
          'This page shows how close the forecasts came on 2026 flights. The model was locked first and tested only once.'
        )}
      </PageTitle>
      {data ? <><Scores data={data} /><PassRule data={data} /><Calibration data={data} /></> : <Pending failed={failed} />}
    </>
  )
}
