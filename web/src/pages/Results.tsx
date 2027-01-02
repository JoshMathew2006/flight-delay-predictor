import { useState } from 'react'
import { CalibrationChart } from '../components/charts'
import { Choice, Figure, Label, Note, Num, PageTitle, Pending, Section, StackedTable, TableToggle } from '../components/ui'
import type { Model, Outcome, Results as Data } from '../lib/data'
import { count, MODEL_LABEL, OUTCOME_LABEL, OUTCOMES, pct, signed, useData } from '../lib/data'
import { CountUp } from '../lib/motion'

const PLAN = 'https://github.com/JoshMathew2006/flight-delay-predictor/blob/main/docs/analysis_plan.md'
const MODELS = Object.entries(MODEL_LABEL) as [Model, string][]
const ROLES: Record<string, string> = {
  'primary 1': 'Main comparison 1 (primary)',
  'primary 2': 'Main comparison 2 (primary)',
  'sensitivity analysis': 'Extra test (sensitivity analysis)',
}
const versus = (c: { model: Model; comparison: Model }) => (
  <><Label text={MODEL_LABEL[c.model]} /><br /><span className="text-muted">vs</span> <Label text={MODEL_LABEL[c.comparison]} /></>
)
/** Did the percentages hold up? The extra test is labeled as one. */
const heldUp = (p: Data['pass'][number]) =>
  (OUTCOMES.every((o) => p[`good_deciles_${o}`] >= 8) ? 'Yes' : 'Partly') + (p.model === 'early_sensitivity' ? ' (extra test)' : '')

function Accuracy({ data }: { data: Data }) {
  return (
    <Section
      eyebrow="Test score · 2026"
      title="Accuracy: did each forecast beat its comparison?"
      intro="Each forecast was compared with a simpler one. Below zero means it made smaller errors. The likely range shows how much the improvement could shift by chance."
    >
      <StackedTable
        head={['Forecast', 'Beat it?', 'Change in error', 'Likely range (95% confidence interval)']}
        text={[1]}
        rows={data.comparisons.map((c) => [
          versus(c),
          c.beats_comparison ? <span><span aria-hidden className="text-accent">✓</span> Yes</span> : 'No',
          signed(c.difference, 3),
          `${signed(c.ci_lower, 3)} to ${signed(c.ci_upper, 3)}`,
        ])}
      />
      <Note>Every likely range stays below zero, so none of these improvements looks like luck.</Note>
      <h3 className="mt-16 text-xl font-semibold tracking-tight"><Label text="Forecast error (Brier score, lower is better)" /></h3>
      <p className="mb-10 mt-3 max-w-2xl text-sm leading-relaxed text-muted">
        How far the forecast chances were from what really happened, on average. 0 is perfect and 2 is the worst possible.
      </p>
      <div className="grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
        {data.brier.map((row) => (
          <div key={row.model}>
            <h3 className="text-sm leading-snug lg:min-h-12"><Label text={MODEL_LABEL[row.model]} /></h3>
            <Num className={`mt-4 block text-5xl tracking-tighter ${row.model === 'same_day' ? 'text-accent' : ''}`}>
              <CountUp value={row.brier} format={(v) => v.toFixed(3)} />
            </Num>
            <p className="mt-3 text-xs text-faint">
              Likely range <Num>{row.ci_lower.toFixed(3)}</Num> to <Num>{row.ci_upper.toFixed(3)}</Num>
            </p>
          </div>
        ))}
      </div>
    </Section>
  )
}

/** How well each forecast sorts flights from low to high risk, from output/test_auc.csv. */
function Ranking({ data }: { data: Data }) {
  const auc = (model: Model, outcome: Outcome) => data.auc.find((a) => a.model === model && a.outcome === outcome)!.roc_auc
  const link = 'text-ink underline decoration-line underline-offset-4 hover:text-accent'
  return (
    <Section
      eyebrow="Test score · 2026"
      title="Ranking accuracy (AUC)"
      intro={
        <>
          How well each forecast tells apart the flights that had that outcome (for example, were cancelled) from those that did not. 0.5 is a coin flip and 1 is perfect.
          For cancellations, the day-of forecast scores{' '}
          <Num className="text-accent">{auc('same_day', 'CANCELLED').toFixed(2)}</Num>.
        </>
      }
    >
      <StackedTable
        head={['Forecast', ...OUTCOMES.map((o) => OUTCOME_LABEL[o])]}
        rows={MODELS.map(([model, label]) => [<Label text={label} />, ...OUTCOMES.map((o) => auc(model, o).toFixed(2))])}
      />
      <TableToggle
        head={['Forecast', 'Outcome', 'Share of flights', 'ROC AUC', 'PR AUC']}
        text={[1]}
        rows={data.auc.map((a) => [
          <Label text={MODEL_LABEL[a.model]} />, OUTCOME_LABEL[a.outcome], pct(100 * a.observed_rate), a.roc_auc.toFixed(3), a.pr_auc.toFixed(3),
        ])}
      />
      <Note>The table adds PR AUC, a second score that suits rare outcomes. There, a coin flip scores the same as the "Share of flights" column, not 0.5.</Note>
      <p className="mt-8 text-sm text-muted">
        Methods: read the <a className={link} href={PLAN} target="_blank" rel="noreferrer">analysis plan</a> and its{' '}
        <a className={link} href={`${PLAN}#9-deviation-log`} target="_blank" rel="noreferrer">log of changes</a> (deviation log) on GitHub.
      </p>
    </Section>
  )
}

function Calibration({ data }: { data: Data }) {
  const [model, setModel] = useState<Model>('early')
  const rows = data.calibration.filter((d) => d.model === model)
  return (
    <section className="holo-rule border-t border-line pb-12 pt-16">
      <h2 className="text-xl font-semibold tracking-tight"><Label text="Do the percentages hold up? (calibration)" /></h2>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
        When the forecast says 20%, does it really happen about 20% of the time? Flights were sorted from lowest to highest risk and cut into
        10 equal risk groups (deciles). The table counts the groups where the forecast was within 3 points of what really happened.
      </p>
      <div className="mt-8">
        <StackedTable
          head={['Forecast', `Groups within 3 points: ${OUTCOMES.map((o) => OUTCOME_LABEL[o].toLowerCase()).join(' / ')}`, 'Did they hold up?']}
          rows={data.pass.map((p) => [
            <Label text={MODEL_LABEL[p.model]} />,
            `${OUTCOMES.map((o) => p[`good_deciles_${o}`]).join(' / ')} of 10`,
            <Label text={heldUp(p)} />,
          ])}
        />
      </div>
      <p className="mb-10 mt-6 max-w-2xl text-sm leading-relaxed text-muted">
        In 2026, cancellations rose sharply (2.8% to 4.8% of flights, January to August), so the day-of forecast's chances ran a few points
        off in some groups. The natural next step is to adjust the forecasts using recent
        months (recalibration).
      </p>
      <Choice label="Forecast" options={MODELS.map(([key, label]) => [key, <Label key={key} text={label} />])} value={model} onChange={setModel} />
      <p className="mt-6 max-w-2xl text-sm leading-relaxed text-faint">
        Each dot is one of the 10 risk groups. Left to right is what the forecast said. Bottom to top is how often it really happened. Dots on
        the dashed line are a perfect match, and filled dots in the gray band are within 3 points. Hollow dots are further off.
      </p>
      <div className="mt-8 grid gap-x-10 gap-y-14 lg:grid-cols-3">
        {OUTCOMES.map((outcome) => {
          const deciles = rows.filter((d) => d.outcome === outcome)
          return (
            <Figure
              key={outcome}
              title={OUTCOME_LABEL[outcome]}
              sub={<><Num className="text-ink">{deciles.filter((d) => d.within_3_pts).length}/10</Num> groups within 3 points</>}
            >
              <CalibrationChart height={260} deciles={deciles} />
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
    </section>
  )
}

/** Everything the plan asked for before the test, collapsed at the bottom of the page. */
function FullResults({ data }: { data: Data }) {
  const metRule = (p: Data['pass'][number]) => (p.passes ? 'Yes' : p.beats_comparison ? 'No (met part 1 only)' : 'No')
  return (
    <details className="holo-rule border-t border-line pb-10 pt-16">
      <summary className="w-fit text-muted hover:text-ink">Full results against the rule set before the test (pre-registered)</summary>
      <p className="mt-6 max-w-2xl text-sm leading-relaxed text-muted">
        The rule was written down before the test, so it could not be bent to fit the results. Part 1: a forecast must beat its comparison.
        Part 2: its percentages must be within 3 points of what really happened in at least 8 of 10 risk groups, for all three outcomes. The
        week-ahead forecast met both parts. The day-of forecast met part 1 but not part 2, so it did not meet the full rule. Neither did the
        extra test.
      </p>
      <div className="mt-8">
        <StackedTable
          head={['Forecast', 'Purpose', 'Beat it?', ...OUTCOMES.map((o) => OUTCOME_LABEL[o]), 'Met the rule?']}
          text={[1, 2]}
          rows={data.pass.map((p) => [
            versus(p),
            <Label text={ROLES[p.role] ?? p.role} />,
            p.beats_comparison ? 'Yes' : 'No',
            ...OUTCOMES.map((o) => {
              const good = p[`good_deciles_${o}`]
              return <span className={good >= 8 ? '' : 'text-faint'}>{good}/10</span>
            }),
            <Label text={metRule(p)} />,
          ])}
        />
      </div>
      <Note>Day-of vs the simple average is a supporting comparison, so the rule was not applied to it.</Note>
    </details>
  )
}

export default function Results() {
  const { data, failed } = useData<Data>('results.json')
  return (
    <>
      <PageTitle eyebrow="The test · 2026" title="Results">
        <p className="text-ink">
          Both forecasts beat their comparison on 2026 flights the model had never seen, and so did one extra test. The day-of forecast cut error
          19% compared with the simple average.
        </p>
        <p className="mt-4 text-base">
          {data ? (
            <>
              The test covered <Num className="text-ink">{count(data.brier[0].test_flights)}</Num> flights over{' '}
              <Num className="text-ink">{data.brier[0].test_dates}</Num> days in 2026. The model was locked first and tested only once.
            </>
          ) : (
            'The model was locked first and tested only once.'
          )}
        </p>
      </PageTitle>
      {data ? <><Accuracy data={data} /><Ranking data={data} /><Calibration data={data} /><FullResults data={data} /></> : <Pending failed={failed} />}
    </>
  )
}
