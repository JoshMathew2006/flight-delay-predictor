/** Fixed inputs for the hero globe, taken from public/data. Positions are [latitude, longitude].
 *  `at` is nudged by 1 to 2 degrees: at this zoom the real New York airports would be one dot. */
export const GLOBE_AIRPORTS = [
  { code: 'EWR', name: 'Newark', flights2026: 80689, at: [41.5, -75.7], routes: ['ATL', 'SFO', 'ANC'] },
  { code: 'JFK', name: 'New York JFK', flights2026: 67736, at: [39.9, -71.7], routes: ['LAX', 'HNL', 'SJU'] },
  { code: 'LGA', name: 'LaGuardia', flights2026: 88925, at: [42.2, -72.6], routes: ['ORD', 'DEN', 'MIA'] },
  { code: 'PHL', name: 'Philadelphia', flights2026: 69211, at: [39.0, -76.9], routes: ['ATL', 'SFO', 'SEA'] },
] as const

export type AirportCode = (typeof GLOBE_AIRPORTS)[number]['code']

/** Destinations in `routes`: each airport's busiest 2026 route, its longest, and one more that spreads the arcs out. */
export const DEST_AT: Record<string, readonly [number, number]> = {
  ANC: [61.17, -150.00],
  ATL: [33.64, -84.43],
  DEN: [39.86, -104.67],
  HNL: [21.32, -157.92],
  LAX: [33.94, -118.41],
  MIA: [25.80, -80.29],
  ORD: [41.98, -87.91],
  SEA: [47.45, -122.31],
  SFO: [37.62, -122.38],
  SJU: [18.44, -66.00],
}
