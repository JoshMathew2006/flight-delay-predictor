-- One row per clean US flight, with scheduled and actual times as UTC minutes since 1970.
-- Actual time = scheduled time + DEP_DELAY_NEW or ARR_DELAY_NEW. Early flights count as on time,
-- so a flight never looks earlier than it really was and later "known by" checks are conservative.
WITH base AS (
    SELECT f.*,
           CASE WHEN o.TZ IS NULL THEN error('No time zone for airport ' || f.ORIGIN)
                ELSE o.TZ END AS ORIGIN_TZ,
           CASE WHEN d.TZ IS NULL THEN error('No time zone for airport ' || f.DEST)
                ELSE d.TZ END AS DEST_TZ,
           CAST(substr(f.CRS_DEP_TIME, 1, 2) AS INTEGER) * 60
               + CAST(substr(f.CRS_DEP_TIME, 3, 2) AS INTEGER) AS CRS_DEP_LOCAL_MIN,
           CAST(substr(f.CRS_ARR_TIME, 1, 2) AS INTEGER) * 60
               + CAST(substr(f.CRS_ARR_TIME, 3, 2) AS INTEGER) AS CRS_ARR_LOCAL_MIN
    FROM {{ ref('flight_network') }} f
    LEFT JOIN {{ ref('airport_tz') }} o ON o.IATA = f.ORIGIN
    LEFT JOIN {{ ref('airport_tz') }} d ON d.IATA = f.DEST
),
utc AS (
    SELECT *,
           CAST(epoch((FL_DATE::TIMESTAMP + to_minutes(CRS_DEP_LOCAL_MIN))
                      AT TIME ZONE ORIGIN_TZ) AS BIGINT) // 60 AS SCHED_DEP_UTC,
           -- Arrival on the departure date. BTS gives no arrival date, so this is fixed below.
           CAST(epoch((FL_DATE::TIMESTAMP + to_minutes(CRS_ARR_LOCAL_MIN))
                      AT TIME ZONE DEST_TZ) AS BIGINT) // 60 AS ARR_SAME_DATE_UTC
    FROM base
),
times AS (
    SELECT *,
           -- Move the arrival by whole days so it lands within 24 hours after departure.
           SCHED_DEP_UTC
               + ((ARR_SAME_DATE_UTC - SCHED_DEP_UTC) % 1440 + 1440) % 1440 AS SCHED_ARR_UTC
    FROM utc
)
SELECT FLIGHT_ID, FL_DATE, OP_UNIQUE_CARRIER, TAIL_NUM, ORIGIN, DEST, DISTANCE,
       CANCELLED, DIVERTED, DEP_DELAY_NEW, ARR_DELAY_NEW,
       CRS_DEP_LOCAL_MIN, CRS_ARR_LOCAL_MIN,
       SCHED_DEP_UTC, SCHED_ARR_UTC,
       CASE WHEN NOT CANCELLED
            THEN SCHED_DEP_UTC + CAST(DEP_DELAY_NEW AS BIGINT) END AS ACT_DEP_UTC,
       CASE WHEN NOT CANCELLED
            THEN SCHED_ARR_UTC + CAST(ARR_DELAY_NEW AS BIGINT) END AS ACT_ARR_UTC
FROM times
