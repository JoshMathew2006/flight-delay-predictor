import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { HeroGlobe } from '../components/HeroGlobe'
import { Eyebrow, Label, Loading, Num, Pending, Section } from '../components/ui'
import type { Insights, Results } from '../lib/data'
import { count, pct, useData } from '../lib/data'
import { CountUp } from '../lib/motion'

// Loaded after the hero, because it brings in the chart library.
const Findings = lazy(() => import('./Findings'))

/** How the project was built, one checkable fact per point. */
const builtPoints = (checks: string): [string, string][] => [
  ['25.7M flights cleaned', 'US airline records from January 2023 to August 2026, cleaned with dbt and DuckDB and tested for errors.'],
  ['Plan locked first', 'The analysis plan was locked before any results. Every later change is logged with its reason.'],
  ['No peeking at the future', 'Every forecast was checked to make sure it uses only what was known when it was made.'],
  ['Tested once on 2026', 'The model learned from 2023-24 and was tuned on 2025. Flights from 2026 stayed untouched until one final test.'],
  [checks, 'R, a second programming language, rebuilt the key results independently: flight counts, departure curves and the time-of-day comparison.'],
]

const GLOSSARY: [string, string, string][] = [
  ['Forecast error', 'Brier score', 'How far the forecast chances were from what happened, on average. 0 is perfect and 2 is the worst possible.'],
  ['Ranking accuracy', 'AUC', 'How often a model gives a higher risk to a flight that had the problem than to one that did not. 0.5 is a coin flip and 1 is perfect.'],
  ['Likely range', '95% confidence interval', 'A range showing how much a result could shift by chance, because some days are much worse than others.'],
  ['Pace of leaving', 'hazard ratio', 'How quickly one group of waiting flights leaves compared with another. 1 means the same pace. Below 1 means slower.'],
  ['Waiting curve', 'Kaplan-Meier curve', 'A line showing what share of flights is still waiting to leave as the minutes pass.'],
  ['Simple average', "baseline, shown as 'comparison'", 'The comparison to beat. It uses only past rates for the same airport, airline and time of day.'],
  ['2023-24, 2025 and 2026', 'training, tuning and test data', 'The model learned from 2023-24, was tuned on 2025, and was tested on 2026.'],
  ['The model', 'LightGBM', 'A program that combines many small yes-or-no rules, learned from past flights, into one forecast.'],
  ['Influence', 'gain', 'How much a piece of information helped the model while it was learning.'],
  ['Extra test', 'sensitivity analysis', 'The same question asked a slightly different way, to see whether the answer changes.'],
]

const START: [string, string, string][] = [
  ['/flights', 'See a real day of flights', 'Flights'],
  ['/results', 'How accurate is it?', 'Results'],
  ['/insights', 'When and where are delays worst?', 'Insights'],
]

/** Shown until results.json loads, so the headline is complete from the first paint. Same final result. */
const ERROR_CUT = 19

export default function Overview() {
  const results = useData<Results>('results.json')
  const insights = useData<Insights>('insights.json')
  const score = (model: string) => results.data?.brier.find((b) => b.model === model)
  const [average, dayOf] = [score('baseline'), score('same_day')]
  const checked = results.data?.rValidation
  return (
    <>
      <div className="relative lg:min-h-[38rem]">
        <div className="pointer-events-none relative z-10 max-w-2xl pt-16 sm:pt-24 lg:pt-32">
          <Eyebrow>Newark · JFK · LaGuardia · Philadelphia</Eyebrow>
          <h1 className="display mt-6 text-[3.25rem] sm:text-7xl lg:text-[5.25rem]">
            How early can you tell if your flight will be delayed?
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-relaxed text-ink">
            A week ahead, barely. Three hours ahead, much better: the day-of forecast, which uses the plane's earlier flight
            and how the airport is running, cuts error{' '}
            <span className="font-mono text-accent">
              <CountUp value={average && dayOf ? 100 * (1 - dayOf.brier / average.brier) : ERROR_CUT} format={(v) => pct(v, 0)} />
            </span>
            .
          </p>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-faint">
            Compared with a simple average of past flights, tested on{' '}
            {average ? <Num>{count(average.test_flights)}</Num> : 'the'} flights from 2026.
          </p>
        </div>
        <HeroGlobe insights={insights.data} className="mt-10 pb-10 lg:absolute lg:-right-36 lg:top-2 lg:mt-0 lg:pb-0 lg:w-[44rem] xl:-right-48" />
      </div>

      <nav aria-label="Start here" className="border-t border-line pb-14 pt-8 sm:pb-20">
        <Eyebrow>Start here</Eyebrow>
        <ul className="mt-4 grid gap-x-10 sm:grid-cols-[1fr_1fr_1.2fr]">
          {START.map(([to, question, page]) => (
            <li key={to}>
              <Link to={to} className="group flex h-full items-baseline justify-between gap-4 border-b border-line py-4 hover:border-accent hover:text-accent">
                <span className="font-medium">{question}</span>
                <span className="whitespace-nowrap text-sm text-muted group-hover:text-accent">{page} <span aria-hidden>→</span></span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section>
        <h2 className="display holo-rule border-t border-line pb-12 pt-14 text-3xl sm:pt-20 sm:text-4xl">Key findings</h2>
        {results.data && insights.data ? (
          <Suspense fallback={<Loading />}><Findings results={results.data} insights={insights.data} /></Suspense>
        ) : (
          <Pending failed={results.failed || insights.failed} />
        )}
      </section>

      <Section eyebrow="Method" title="How it was built">
        <ol className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
          {builtPoints(checked ? `${checked.matched} of ${checked.checks} checks matched` : 'Double-checked in R').map(([title, body], i) => (
            <li key={title}>
              <Num className="text-sm text-accent">{i + 1}</Num>
              <h3 className="mt-3 font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <div className="grid gap-x-20 gap-y-6 holo-rule border-t border-line py-14 leading-relaxed text-muted sm:py-20 lg:grid-cols-2">
        <p className="text-xl leading-relaxed text-ink">
          This site shows how well a computer model can forecast late and cancelled flights from Newark, JFK, LaGuardia and
          Philadelphia. A good day-of forecast helps you decide on the day whether to leave extra time or make a backup plan.
        </p>
        <div>
          <p>
            Each flight gets a week-ahead forecast (7 days before) and a day-of forecast (3 hours before). Both give the chance of leaving
            under 30 min late, leaving 30+ min late, or being cancelled. They were tested on flights from 2026 that the model had never seen.
          </p>
          <p className="mt-6 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <Link to="/flights" className="border-b border-accent pb-1 text-ink hover:text-accent">Look up 2026 flights</Link>
            <Link to="/results" className="border-b border-line pb-1 text-ink hover:border-accent hover:text-accent">See how well it did</Link>
          </p>
        </div>
      </div>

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
