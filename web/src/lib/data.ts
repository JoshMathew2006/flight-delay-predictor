import { useEffect, useState } from 'react'

export type Outcome = 'UNDER_30' | 'LATE_30_PLUS' | 'CANCELLED'
export type Model = 'baseline' | 'early' | 'same_day' | 'early_sensitivity'

export const OUTCOMES: Outcome[] = ['UNDER_30', 'LATE_30_PLUS', 'CANCELLED']
export const OUTCOME_LABEL: Record<Outcome, string> = {
  UNDER_30: 'Under 30 min late',
  LATE_30_PLUS: '30+ min late',
  CANCELLED: 'Cancelled',
}
export const MODEL_LABEL: Record<Model, string> = {
  baseline: 'Simple average (comparison)',
  early: 'Week-ahead forecast (7 days before)',
  same_day: 'Day-of forecast (3 hours before)',
  early_sensitivity: 'Week-ahead + plane schedule (extra test)',
}
/** Period and what it was used for, in the order TRAIN, TUNE, TEST. */
export const PERIODS = [
  ['TRAIN', '2023-24', 'learned from'],
  ['TUNE', '2025', 'tuned on'],
  ['TEST', '2026', 'tested on'],
] as const

export interface Index {
  airports: Record<string, string>
  airlines: Record<string, string>
  cities: Record<string, string>
  miles: Record<string, Record<string, number>>
  firstDate: string
  lastDate: string
  /** The day with the most cancellations at Newark. The Flights page opens on it. */
  defaultDate: string
  minRouteFlights: number
}

export interface Results {
  brier: { model: Model; test_flights: number; test_dates: number; brier: number; ci_lower: number; ci_upper: number }[]
  comparisons: {
    model: Model
    comparison: Model
    role: string
    difference: number
    ci_lower: number
    ci_upper: number
    beats_comparison: boolean
  }[]
  pass: {
    model: Model
    comparison: Model
    role: string
    beats_comparison: boolean
    good_deciles_UNDER_30: number
    good_deciles_LATE_30_PLUS: number
    good_deciles_CANCELLED: number
    passes: boolean
  }[]
  calibration: {
    model: Model
    outcome: Outcome
    decile: number
    flights: number
    predicted: number
    observed: number
    gap_pts: number
    within_3_pts: boolean
  }[]
  auc: { model: Model; outcome: Outcome; observed_rate: number; roc_auc: number; pr_auc: number }[]
  eveningHazard: { ratio: number; lower: number; upper: number }
  rValidation: { checks: number; matched: number }
}

export interface Rates {
  flights: number
  on_time_pct: number
  late_30_pct: number
  cancelled_pct: number
}

export type KmRow = { minute: number } & Record<'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT', number>

export interface Insights {
  split: (Rates & { months: string; split: 'TRAIN' | 'TUNE' | 'TEST' })[]
  groups: (Rates & { grouping: string; level: string | number })[]
  routes: (Rates & { origin: string; dest: string; disrupted_pct: number; list: 'best' | 'worst'; rank: number })[]
  importance: { model: 'early' | 'same_day'; feature: string; gain_pct: number }[]
  km: KmRow[]
}

/** One flight, in the order written by programs/15_export_web_data.py. */
export type FlightRow = [
  schedDep: string,
  airline: string,
  dest: string,
  earlyLate: number,
  earlyCancelled: number,
  sameDayLate: number,
  sameDayCancelled: number,
  linked: 0 | 1,
  outcome: 0 | 1 | 2,
  depTime: string | null,
  delay: number | null,
  cancelReason: string | null,
  diverted: 0 | 1,
]

/** Hour or weekday, flights, then average forecasts in hundredths of a percent. */
export type Cell = [
  level: number,
  flights: number,
  earlyLate: number,
  earlyCancelled: number,
  sameDayLate: number,
  sameDayCancelled: number,
]
export type RouteFile = Record<string, Record<string, { hour: Cell[]; weekday: Cell[] }>>

const cache = new Map<string, Promise<unknown>>()

function load(path: string) {
  let request = cache.get(path)
  if (!request) {
    request = fetch(`${import.meta.env.BASE_URL}data/${path}`).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    })
    request.catch(() => cache.delete(path)) // let a failed download be tried again
    cache.set(path, request)
  }
  return request
}

/** Load one JSON file from public/data. Data for a previous path is never returned. */
export function useData<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; failed?: boolean }>({ path })
  useEffect(() => {
    let current = true
    load(path).then(
      (data) => current && setState({ path, data: data as T }),
      () => current && setState({ path, failed: true }),
    )
    return () => {
      current = false
    }
  }, [path])
  return state.path === path ? state : { path }
}

export const count = (n: number) => n.toLocaleString('en-US')
export const pct = (value: number, digits = 1) => `${value.toFixed(digits)}%`
export const signed = (value: number, digits = 1) =>
  `${value > 0 ? '+' : value < 0 ? '\u2212' : ''}${Math.abs(value).toFixed(digits)}`
export const clock = (hhmm: string | null) => (hhmm ? `${hhmm.slice(0, 2)}:${hhmm.slice(2)}` : 'unknown')
export const place = (index: Index, code: string) => index.cities[code] ?? code
export const airlineName = (index: Index, code: string) => index.airlines[code] ?? code
