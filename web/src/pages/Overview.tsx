import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { HeroMap } from '../components/HeroMap'
import { Eyebrow, Label, Loading, Num, Pending, Section } from '../components/ui'
import type { Insights, Results } from '../lib/data'
import { count, pct, useData } from '../lib/data'
import { CountUp } from '../lib/motion'

// Loaded after the hero, because it brings in the chart library.
const Findings = lazy(() => import('./Findings'))

const STEPS: [string, string][] = [
  ['Collect', 'I started with public US airline records from January 2023 to August 2026. They were cleaned and checked for errors.'],
  ['Learn', 'A computer model looked for patterns in 2023-24 flights. Flights from 2025 were used only to fine-tune it.'],
  ['Test once', 'Then the model was locked. It was tested a single time on 2026 flights, against a success test set in advance.'],
  ['Double-check', 'The key counts and statistics were worked out again in a separate program, to catch mistakes.'],
]

const GLOSSARY: [string, string, string][] = [
  ['Forecast error', 'Brier score', 'How far the forecast chances were from what happened, on average. 0 is perfect and 2 is the worst possible.'],
  ['Do the percentages hold up?', 'calibration', 'Whether things given a 20% chance really happen about 20% of the time.'],
  ['Ranking accuracy', 'AUC', 'How often a model gives a higher risk to a flight that had the problem than to one that did not. 0.5 is a coin flip and 1 is perfect.'],
  ['Risk groups', 'deciles', 'All flights sorted from lowest to highest forecast risk, then cut into 10 equal groups.'],
  ['Likely range', '95% confidence interval', 'A range showing how much a result could shift by chance, because some days are much worse than others.'],
  ['Pace of leaving', 'hazard ratio', 'How quickly one group of waiting flights leaves compared with another. 1 means the same pace. Below 1 means slower.'],
  ['Waiting curve', 'Kaplan-Meier curve', 'A line showing what share of flights is still waiting to leave as the minutes pass.'],
  ['Simple average', 'baseline', 'The comparison to beat. It uses only past rates for the same airport, airline and time of day.'],
  ['2023-24, 2025 and 2026', 'training, tuning and test data', 'The model learned from 2023-24, was tuned on 2025, and was tested on 2026.'],
  ['The model', 'LightGBM', 'A program that combines many small yes-or-no rules, learned from past flights, into one forecast.'],
  ['Influence', 'gain', 'How much a piece of information helped the model while it was learning.'],
  ['Extra test', 'sensitivity analysis', 'The same question asked a slightly different way, to see whether the answer changes.'],
]

export default function Overview() {
  const results = useData<Results>('results.json')
  const insights = useData<Insights>('insights.json')
  const score = (model: string) => results.data?.brier.find((b) => b.model === model)
  const [average, dayOf] = [score('baseline'), score('same_day')]
  return (
    <>
      <div className="relative lg:min-h-[38rem]">
        <HeroMap className="right-0 top-6 hidden w-[56rem] max-w-none lg:absolute lg:block xl:-right-16 [mask-image:linear-gradient(to_right,transparent_12%,black_52%)]" />
        <div className="relative max-w-2xl pt-16 sm:pt-24 lg:pt-32">
          <Eyebrow>Newark · JFK · LaGuardia · Philadelphia</Eyebrow>
          <h1 className="display mt-6 text-[3.25rem] sm:text-7xl lg:text-[5.25rem]">
            Day-of forecasts cut error{' '}
            <span className="font-mono tracking-tighter text-accent">
              {average && dayOf ? <CountUp value={100 * (1 - dayOf.brier / average.brier)} format={(v) => pct(v, 0)} /> : <span className="invisible">00%</span>}
            </span>
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-relaxed text-muted">
            Compared with a simple average of past flights, on{' '}
            {average ? <Num className="text-ink">{count(average.test_flights)}</Num> : 'the'} flights from 2026.
          </p>
        </div>
        <HeroMap close className="mt-10 w-full lg:hidden [mask-image:linear-gradient(to_right,transparent,black_25%)]" />
      </div>

      <div className="grid gap-x-20 gap-y-6 border-t border-line py-14 leading-relaxed text-muted sm:py-20 lg:grid-cols-2">
        <p className="text-xl leading-relaxed text-ink">
          This site shows how well a computer model can forecast late and cancelled flights from Newark, JFK, LaGuardia and
          Philadelphia. An honest forecast helps you decide when to book, leave extra time, or make a backup plan.
        </p>
        <div>
          <p>
            Each flight gets two forecasts: one 7 days before and one 3 hours before. Both give the chance of leaving under 30 minutes
            late, leaving 30+ minutes late, or being cancelled. They were tested on flights from 2026 that the model had never seen.
          </p>
          <p className="mt-6 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <Link to="/flights" className="border-b border-accent pb-1 text-ink hover:text-accent">Look up 2026 flights</Link>
            <Link to="/results" className="border-b border-line pb-1 text-ink hover:border-accent hover:text-accent">See how well it did</Link>
          </p>
        </div>
      </div>

      <section>
        <h2 className="display border-t border-line pb-12 pt-14 text-3xl sm:pt-20 sm:text-4xl">Key findings</h2>
        {results.data && insights.data ? (
          <Suspense fallback={<Loading />}><Findings results={results.data} insights={insights.data} /></Suspense>
        ) : (
          <Pending failed={results.failed || insights.failed} />
        )}
      </section>

      <Section eyebrow="Method" title="How it was built">
        <ol className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, body], i) => (
            <li key={title}>
              <Num className="text-sm text-accent">{i + 1}</Num>
              <h3 className="mt-3 font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section eyebrow="Reference" title="Glossary" intro="The technical terms used on this site, in plain words.">
        <dl className="grid gap-x-20 lg:grid-cols-2">
          {GLOSSARY.map(([plain, term, meaning]) => (
            <div key={term} className="border-t border-line py-5 text-sm">
              <dt className="font-medium"><Label text={`${plain} (${term})`} /></dt>
              <dd className="mt-1.5 leading-relaxed text-muted">{meaning}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  )
}
