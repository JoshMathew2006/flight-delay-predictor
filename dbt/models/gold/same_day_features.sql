-- One row per forecast flight: the early (7-day) predictors plus same-day predictors that are
-- known at the cutoff, 3 hours (180 minutes) before scheduled departure, in UTC.
-- Plane predictors follow the tail number within its airline. "Day" is the BTS flight date.
-- A delay counts as known only if that flight had actually left (or landed) by the cutoff.
-- HAS_PREV_LINK and PREV_FLIGHT_ID are for routing and tests, not predictors: flights with no
-- tail number or no usable previous flight use the early forecast.
-- No outcome columns here: join to adflight on FLIGHT_ID when training.
WITH flights AS (
    SELECT e.FLIGHT_ID, l.FL_DATE, l.OP_UNIQUE_CARRIER, l.TAIL_NUM, l.ORIGIN,
           l.SCHED_DEP_UTC, l.SCHED_DEP_UTC - 180 AS CUTOFF_UTC
    FROM {{ ref('early_features') }} e
    JOIN {{ ref('legs') }} l ON l.FLIGHT_ID = e.FLIGHT_ID
),
plane_legs AS (
    -- Each plane's previous leg, ordered by schedule only. Cancelled legs stay in the chain,
    -- because whether a leg was cancelled may not be known by the cutoff.
    SELECT FLIGHT_ID,
           lag(FLIGHT_ID) OVER w AS PREV_FLIGHT_ID,
           lag(ORIGIN) OVER w AS PREV_ORIGIN,
           lag(SCHED_ARR_UTC) OVER w AS PREV_SCHED_ARR_UTC,
           lag(ACT_DEP_UTC) OVER w AS PREV_ACT_DEP_UTC,
           lag(ACT_ARR_UTC) OVER w AS PREV_ACT_ARR_UTC,
           lag(DEP_DELAY_NEW) OVER w AS PREV_DEP_DELAY_NEW,
           lag(ARR_DELAY_NEW) OVER w AS PREV_ARR_DELAY_NEW
    FROM {{ ref('legs') }}
    WHERE TAIL_NUM IS NOT NULL
    WINDOW w AS (PARTITION BY OP_UNIQUE_CARRIER, TAIL_NUM ORDER BY SCHED_DEP_UTC, FLIGHT_ID)
),
prev AS (
    -- Usable links only: drop a link when the previous leg is scheduled to land after this
    -- flight is scheduled to leave.
    SELECT f.FLIGHT_ID, f.CUTOFF_UTC, p.PREV_FLIGHT_ID, p.PREV_ORIGIN,
           f.SCHED_DEP_UTC - p.PREV_SCHED_ARR_UTC AS TURNAROUND_MIN,
           coalesce(p.PREV_ACT_DEP_UTC <= f.CUTOFF_UTC, false) AS PREV_DEPARTED_BY_CUTOFF,
           coalesce(p.PREV_ACT_ARR_UTC <= f.CUTOFF_UTC, false) AS PREV_ARRIVED_BY_CUTOFF,
           CASE WHEN p.PREV_ACT_DEP_UTC <= f.CUTOFF_UTC
                THEN p.PREV_DEP_DELAY_NEW END AS PREV_DEP_DELAY_KNOWN,
           CASE WHEN p.PREV_ACT_ARR_UTC <= f.CUTOFF_UTC
                THEN p.PREV_ARR_DELAY_NEW END AS PREV_ARR_DELAY_KNOWN
    FROM flights f
    JOIN plane_legs p ON p.FLIGHT_ID = f.FLIGHT_ID
    WHERE p.PREV_FLIGHT_ID IS NOT NULL
      AND p.PREV_SCHED_ARR_UTC <= f.SCHED_DEP_UTC
),
earlier_today AS (
    -- The plane's legs earlier on the same flight date, and the largest departure delay
    -- among those that had left by the cutoff.
    SELECT f.FLIGHT_ID,
           count(l.FLIGHT_ID) AS EARLIER_FLIGHTS_TODAY,
           max(CASE WHEN l.ACT_DEP_UTC <= f.CUTOFF_UTC THEN l.DEP_DELAY_NEW END)
               AS EARLIER_MAX_DEP_DELAY_KNOWN
    FROM flights f
    LEFT JOIN {{ ref('legs') }} l
           ON l.OP_UNIQUE_CARRIER = f.OP_UNIQUE_CARRIER
          AND l.TAIL_NUM = f.TAIL_NUM
          AND l.FL_DATE = f.FL_DATE
          AND l.SCHED_DEP_UTC < f.SCHED_DEP_UTC
    WHERE f.TAIL_NUM IS NOT NULL
    GROUP BY f.FLIGHT_ID
),
airport_hours AS (
    -- Hourly counts per US airport, by UTC hour of scheduled departure. A flight "not departed
    -- within N minutes" was cancelled or left N+ minutes late; that is known N minutes after
    -- its scheduled departure. Legs with no known outcome add nothing.
    SELECT ORIGIN AS AIRPORT, SCHED_DEP_UTC // 60 AS UTC_HOUR,
           count(*) AS N,
           count(*) FILTER (WHERE CANCELLED OR DEP_DELAY_NEW >= 15) AS N_NOT_DEP15,
           count(*) FILTER (WHERE CANCELLED OR DEP_DELAY_NEW >= 30) AS N_NOT_DEP30
    FROM {{ ref('legs') }}
    WHERE CANCELLED OR DEP_DELAY_NEW IS NOT NULL
    GROUP BY ALL
),
rate_requests AS (
    -- END_HOUR starts at or before 30 minutes before the cutoff. The window is the three whole
    -- UTC hours before END_HOUR, so every counted flight's status is known by the cutoff.
    SELECT FLIGHT_ID, 'ORIGIN' AS ROLE, ORIGIN AS AIRPORT, (CUTOFF_UTC - 30) // 60 AS END_HOUR
    FROM flights
    UNION ALL
    SELECT FLIGHT_ID, 'PREV', PREV_ORIGIN, (CUTOFF_UTC - 30) // 60
    FROM prev
),
airport_rates AS (
    SELECT r.FLIGHT_ID, r.ROLE,
           coalesce(sum(h.N), 0) AS N,
           sum(h.N_NOT_DEP15) / nullif(sum(h.N), 0)::DOUBLE AS NOT_DEP15_RATE,
           sum(h.N_NOT_DEP30) / nullif(sum(h.N), 0)::DOUBLE AS NOT_DEP30_RATE
    FROM rate_requests r
    CROSS JOIN (VALUES (1), (2), (3)) k(BACK)
    LEFT JOIN airport_hours h
           ON h.AIRPORT = r.AIRPORT AND h.UTC_HOUR = r.END_HOUR - k.BACK
    GROUP BY r.FLIGHT_ID, r.ROLE
)
SELECT e.*,
       f.CUTOFF_UTC AS SAMEDAY_CUTOFF_UTC,
       p.FLIGHT_ID IS NOT NULL AS HAS_PREV_LINK,
       p.PREV_FLIGHT_ID,
       p.PREV_ORIGIN,
       t.EARLIER_FLIGHTS_TODAY = 0 AS FIRST_FLIGHT_OF_DAY,
       t.EARLIER_FLIGHTS_TODAY,
       t.EARLIER_MAX_DEP_DELAY_KNOWN,
       p.TURNAROUND_MIN,
       p.PREV_DEPARTED_BY_CUTOFF,
       p.PREV_ARRIVED_BY_CUTOFF,
       p.PREV_DEP_DELAY_KNOWN,
       p.PREV_ARR_DELAY_KNOWN,
       o.N AS ORIGIN_N_3H,
       o.NOT_DEP15_RATE AS ORIGIN_NOT_DEP15_RATE_3H,
       o.NOT_DEP30_RATE AS ORIGIN_NOT_DEP30_RATE_3H,
       po.N AS PREV_ORIGIN_N_3H,
       po.NOT_DEP15_RATE AS PREV_ORIGIN_NOT_DEP15_RATE_3H,
       po.NOT_DEP30_RATE AS PREV_ORIGIN_NOT_DEP30_RATE_3H
FROM {{ ref('early_features') }} e
JOIN flights f ON f.FLIGHT_ID = e.FLIGHT_ID
LEFT JOIN prev p ON p.FLIGHT_ID = e.FLIGHT_ID
LEFT JOIN earlier_today t ON t.FLIGHT_ID = e.FLIGHT_ID
LEFT JOIN airport_rates o ON o.FLIGHT_ID = e.FLIGHT_ID AND o.ROLE = 'ORIGIN'
LEFT JOIN airport_rates po ON po.FLIGHT_ID = e.FLIGHT_ID AND po.ROLE = 'PREV'
