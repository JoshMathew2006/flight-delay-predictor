-- Every clean US flight: typed columns, 9E removed, duplicates removed.
WITH typed AS (
    SELECT coalesce(
               try_strptime(FL_DATE, '%Y-%m-%d'),
               try_strptime(FL_DATE, '%-m/%-d/%Y %-I:%M:%S %p')
           )::DATE AS FL_DATE,
           trim(OP_UNIQUE_CARRIER) AS OP_UNIQUE_CARRIER,
           nullif(trim(TAIL_NUM), '') AS TAIL_NUM,
           -- Palm Beach changed its code from PBI to DJT in Aug 2026. Keep one code for the airport.
           CASE WHEN trim(ORIGIN) = 'DJT' THEN 'PBI' ELSE trim(ORIGIN) END AS ORIGIN,
           CASE WHEN trim(DEST) = 'DJT' THEN 'PBI' ELSE trim(DEST) END AS DEST,
           try_cast(DISTANCE AS DOUBLE) AS DISTANCE,
           lpad(trim(CRS_DEP_TIME), 4, '0') AS CRS_DEP_TIME,
           lpad(trim(CRS_ARR_TIME), 4, '0') AS CRS_ARR_TIME,
           nullif(lpad(trim(DEP_TIME), 4, '0'), '0000') AS DEP_TIME,
           try_cast(DEP_DELAY_NEW AS DOUBLE) AS DEP_DELAY_NEW,
           nullif(lpad(trim(ARR_TIME), 4, '0'), '0000') AS ARR_TIME,
           try_cast(ARR_DELAY_NEW AS DOUBLE) AS ARR_DELAY_NEW,
           coalesce(try_cast(CANCELLED AS DOUBLE), 0) = 1 AS CANCELLED,
           nullif(trim(CANCELLATION_CODE), '') AS CANCELLATION_CODE,
           coalesce(try_cast(DIVERTED AS DOUBLE), 0) = 1 AS DIVERTED
    FROM {{ source('bts', 'flights') }}
    WHERE OP_UNIQUE_CARRIER <> '9E'
),
numbered AS (
    SELECT *,
           row_number() OVER (
               PARTITION BY FL_DATE, OP_UNIQUE_CARRIER, TAIL_NUM,
                            ORIGIN, DEST, CRS_DEP_TIME
               ORDER BY DEP_TIME, ARR_TIME, DEP_DELAY_NEW, ARR_DELAY_NEW,
                        CRS_ARR_TIME, DISTANCE, CANCELLED,
                        CANCELLATION_CODE, DIVERTED
           ) AS COPY_NUMBER
    FROM typed
)
SELECT * EXCLUDE (COPY_NUMBER),
       concat_ws('|', FL_DATE, OP_UNIQUE_CARRIER, coalesce(TAIL_NUM, 'NOTAIL'),
                 ORIGIN, DEST, CRS_DEP_TIME, COPY_NUMBER) AS FLIGHT_ID
FROM numbered
WHERE TAIL_NUM IS NULL OR COPY_NUMBER = 1
