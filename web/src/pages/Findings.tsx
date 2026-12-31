import type { ReactNode } from 'react'
import { ACCENT, CalibrationChart, DepartureCurves, DotRows, PeriodLines } from '../components/charts'
import { Eyebrow, Figure, Num } from '../components/ui'
import type { Insights, Results } from '../lib/data'
import { MODEL_LABEL, pct, PERIODS, signed } from '../lib/data'
import { CountUp } from '../lib/motion'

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
    <li className="grid items-center gap-x-20 gap-y-12 border-t border-line py-16 sm:py-24 lg:grid-cols-[5fr_6fr]">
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

/** The Overview story: five findings, each next to its chart. */
export default function Findings({ results, insights }: { results: Results; insights: Insights }) {
  const brier = (model: string) => results.brier.find((b) => b.model === model)!
  const compare = (model: string, other: string) =>
    results.comparisons.find((c) => c.model === model && c.comparison === other)!
  const early = compare('early', 'baseline')
  const sameDay = compare('same_day', 'early')
  const rule = results.pass.find((p) => p.model === 'same_day')!
  const period = (split: string) => insights.split.find((s) => s.months === 'Jan-Aug' && s.split === split)!
  const before = period('TRAIN')
  const after = period('TEST')
  const at30 = insights.km.find((row) => row.minute === 30)!
  const hazard = results.eveningHazard
  const score = (value: number) => <Num>{value.toFixed(3)}</Num>

  return (
    <ul>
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
        caption="change in forecast error (Brier score, lower is better)"
        title="Waiting until the day makes the forecast much better, but its percentages were not reliable enough"
      >
        The error drops from {score(brier('early').brier)} for the week-ahead forecast to {score(brier('same_day').brier)} for the day-of
        forecast. But a 20% risk should also come true about 20% of the time. To check that, flights were sorted into 10 risk groups. The
        day-of forecast was close enough in <Num>{rule.good_deciles_UNDER_30}</Num> groups for leaving under 30 minutes late,{' '}
        <Num>{rule.good_deciles_LATE_30_PLUS}</Num> for 30+ minutes late, and <Num>{rule.good_deciles_CANCELLED}</Num> for cancelled. It
        needed 8 each time, so it failed the success test.
      </Finding>
      <Finding
        topic="Forecast error · week-ahead"
        value={early.difference}
        format={(v) => signed(v, 3)}
        chart={
          <Figure
            title="Do the percentages hold up? (calibration)"
            sub="Week-ahead chance of leaving 30+ min late, against how often it really happened. Each dot is a tenth of flights."
          >
            <CalibrationChart height={400} deciles={results.calibration.filter((d) => d.model === 'early' && d.outcome === 'LATE_30_PLUS')} />
          </Figure>
        }
        caption="change in forecast error (Brier score, lower is better)"
        title="A week ahead, the model is slightly better than a simple average"
      >
        Its error was {score(brier('early').brier)}, against {score(brier('baseline').brier)} for the simple average of past flights. The
        improvement is small but unlikely to be luck: the likely range is <Num>{signed(early.ci_lower, 3)}</Num> to{' '}
        <Num>{signed(early.ci_upper, 3)}</Num> <span className="text-sm text-faint">(95% confidence interval)</span>. Its percentages held
        up too, so it passed the success test.
      </Finding>
      <Finding
        topic="Cancellations · 2026"
        value={after.cancelled_pct}
        format={(v) => pct(v)}
        chart={
          <Figure title="Late and cancelled flights by year" sub="Share of flights, January to August only">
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
        In the same months of 2023-24, <Num>{pct(before.cancelled_pct)}</Num> of flights were cancelled. Long delays barely changed:{' '}
        <Num>{pct(before.late_30_pct)}</Num> of flights left 30+ minutes late then, and <Num>{pct(after.late_30_pct)}</Num> in 2026.
      </Finding>
      <Finding
        topic="Time of day · 2023-24"
        value={hazard.ratio}
        format={(v) => v.toFixed(2)}
        chart={
          <Figure title="Share of flights still waiting to leave" sub="By scheduled time of day, 2023-24">
            <DepartureCurves rows={insights.km} />
          </Figure>
        }
        caption="pace of leaving, evening vs morning (hazard ratio, 1 = same pace)"
        title="Evening flights wait longer to leave than morning flights"
      >
        In 2023-24, <Num>{pct(at30.EVENING)}</Num> of evening flights had still not left 30 minutes after their scheduled time. For
        morning flights it was <Num>{pct(at30.MORNING)}</Num>. The pace figure is an average, because the gap changes the longer flights
        wait.
      </Finding>
      <Finding
        topic="Double-check · second program"
        value={results.rValidation.matched}
        format={(v) => `${Math.round(v)}/${results.rValidation.checks}`}
        chart={
          <Figure title="Every check, one dot each" sub="Teal means both programs gave the same answer">
            <ul aria-hidden className="grid max-w-md grid-cols-10 gap-x-3 gap-y-5">
              {Array.from({ length: results.rValidation.checks }, (_, i) => (
                <li key={i} className={`size-2.5 rounded-full ${i < results.rValidation.matched ? 'bg-accent' : 'border border-faint'}`} />
              ))}
            </ul>
          </Figure>
        }
        caption="checks matched (independent validation in R)"
        title="A second program got the same answers"
      >
        I recalculated the flight counts, the share of flights that had left, and the evening result in a different programming language.
        Every one matched.
      </Finding>
    </ul>
  )
}
