-- One row per forecast flight with the predictors allowed in the 7-day (early) forecast.
-- Outcome rates use flights scheduled on the 90 UTC dates from 98 to 9 days before this
-- flight's UTC departure date. Every such flight left at least 8 full days before this one.
-- No outcome columns here: join to adflight on FLIGHT_ID when training.
{% set study_airports = "('EWR', 'JFK', 'LGA', 'PHL')" %}
WITH legs AS (
    SELECT * FROM {{ ref('legs') }}
),
outcomes AS (
    -- Each leg's outcome as 0/1 flags, by UTC date of scheduled departure.
    -- Legs with no known outcome add nothing to the counts.
    SELECT ORIGIN, DEST, OP_UNIQUE_CARRIER,
           SCHED_DEP_UTC // 1440 AS UTC_DAY,
           CASE WHEN CANCELLED OR DEP_DELAY_NEW IS NOT NULL THEN 1 ELSE 0 END AS IS_KNOWN,
           CASE WHEN CANCELLED THEN 1 ELSE 0 END AS IS_CXL,
           CASE WHEN NOT CANCELLED AND DEP_DELAY_NEW >= 30 THEN 1 ELSE 0 END AS IS_LATE
    FROM legs
),
route_days AS (
    -- Daily counts per route. Every day a forecast flight leaves has a row.
    SELECT ORIGIN, DEST, UTC_DAY,
           sum(IS_KNOWN) AS N, sum(IS_LATE) AS N_LATE, sum(IS_CXL) AS N_CXL
    FROM outcomes
    WHERE ORIGIN IN {{ study_airports }}
    GROUP BY ALL
),
route_rates AS (
    SELECT ORIGIN, DEST, UTC_DAY,
           CAST(sum(N) OVER w AS INTEGER) AS ROUTE_N_90D,
           sum(N_LATE) OVER w / nullif(sum(N) OVER w, 0)::DOUBLE AS ROUTE_LATE_RATE_90D,
           sum(N_CXL) OVER w / nullif(sum(N) OVER w, 0)::DOUBLE AS ROUTE_CXL_RATE_90D
    FROM route_days
    WINDOW w AS (PARTITION BY ORIGIN, DEST ORDER BY UTC_DAY
                 RANGE BETWEEN 98 PRECEDING AND 9 PRECEDING)
),
airline_days AS (
    -- Daily counts per airline across the whole US network.
    SELECT OP_UNIQUE_CARRIER, UTC_DAY,
           sum(IS_KNOWN) AS N, sum(IS_LATE) AS N_LATE, sum(IS_CXL) AS N_CXL
    FROM outcomes
    GROUP BY ALL
),
airline_rates AS (
    SELECT OP_UNIQUE_CARRIER, UTC_DAY,
           CAST(sum(N) OVER w AS INTEGER) AS AIRLINE_N_90D,
           sum(N_LATE) OVER w / nullif(sum(N) OVER w, 0)::DOUBLE AS AIRLINE_LATE_RATE_90D,
           sum(N_CXL) OVER w / nullif(sum(N) OVER w, 0)::DOUBLE AS AIRLINE_CXL_RATE_90D
    FROM airline_days
    WINDOW w AS (PARTITION BY OP_UNIQUE_CARRIER ORDER BY UTC_DAY
                 RANGE BETWEEN 98 PRECEDING AND 9 PRECEDING)
),
hour_deps AS (
    -- Scheduled departures from each study airport in each UTC hour (cancelled ones included).
    SELECT ORIGIN AS AIRPORT, SCHED_DEP_UTC // 60 AS UTC_HOUR, count(*) AS N
    FROM legs
    WHERE ORIGIN IN {{ study_airports }}
    GROUP BY ALL
),
hour_arrs AS (
    SELECT DEST AS AIRPORT, SCHED_ARR_UTC // 60 AS UTC_HOUR, count(*) AS N
    FROM legs
    WHERE DEST IN {{ study_airports }}
    GROUP BY ALL
),
holiday_days AS (
    SELECT d.FL_DATE,
           min(abs(date_diff('day', h.HOLIDAY_DATE, d.FL_DATE))) AS DAYS_TO_HOLIDAY
    FROM (SELECT DISTINCT FL_DATE FROM {{ ref('adflight') }}) d
    CROSS JOIN {{ ref('federal_holidays') }} h
    GROUP BY d.FL_DATE
)
SELECT a.FLIGHT_ID,
       a.SPLIT,
       a.OP_UNIQUE_CARRIER,
       a.ORIGIN,
       a.DEST,
       a.DISTANCE,
       l.CRS_DEP_LOCAL_MIN,
       l.CRS_ARR_LOCAL_MIN,
       a.MONTH,
       isodow(a.FL_DATE) AS DAY_OF_WEEK,
       r.ROUTE_N_90D, r.ROUTE_LATE_RATE_90D, r.ROUTE_CXL_RATE_90D,
       al.AIRLINE_N_90D, al.AIRLINE_LATE_RATE_90D, al.AIRLINE_CXL_RATE_90D,
       coalesce(hd.N, 0) AS ORIGIN_SCHED_DEPS_HOUR,
       coalesce(ha.N, 0) AS ORIGIN_SCHED_ARRS_HOUR,
       hol.DAYS_TO_HOLIDAY = 0 AS IS_HOLIDAY,
       hol.DAYS_TO_HOLIDAY
FROM {{ ref('adflight') }} a
JOIN legs l USING (FLIGHT_ID)
LEFT JOIN route_rates r
       ON r.ORIGIN = a.ORIGIN AND r.DEST = a.DEST AND r.UTC_DAY = l.SCHED_DEP_UTC // 1440
LEFT JOIN airline_rates al
       ON al.OP_UNIQUE_CARRIER = a.OP_UNIQUE_CARRIER AND al.UTC_DAY = l.SCHED_DEP_UTC // 1440
LEFT JOIN hour_deps hd ON hd.AIRPORT = a.ORIGIN AND hd.UTC_HOUR = l.SCHED_DEP_UTC // 60
LEFT JOIN hour_arrs ha ON ha.AIRPORT = a.ORIGIN AND ha.UTC_HOUR = l.SCHED_DEP_UTC // 60
LEFT JOIN holiday_days hol ON hol.FL_DATE = a.FL_DATE
