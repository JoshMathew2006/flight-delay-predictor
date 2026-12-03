-- one row per clean US flight leg, with all times as UTC minutes from 1970 onwards
--actual times use DEP_DELAY_NEW and ARR_DELAY_NEW, which never undercount lateness, meaning "known by" checks are conservative

CREATE OR REPLACE TABLE legs AS
WITH  base AS (
    SELECT n.FLIGHT_ID AS flight_id,
    n.FL_DATE AS fl_date,
    n.OP_UNIQUE_CARRIER AS carrier,
    n.TAIL_NUM AS tail,
    n.ORIGIN AS origin,
    n.DEST AS dest,
    n.DISTNCE AS distance,
    n.CANCELLED AS cancelled,
    n.DEP_DELAY_NEW AS dep_delay,
    n.ARR_DELAY_NEW AS arr_delay,
    date_diff('day', DATE '1970-01-01', n.FL_DATE) * 1440 AS day_m,
    CAST(substr(n.CRS_DEP_TIME, 1, 2) * 60
        + CAST(substr(n.CRS_DEP_TIME, 3, 2) AS INTEGER) AS dep_local_min,
    CAST(subtr(n.CRS_ARR_TIME, 1, 2) AS INTEGER) * 60
        + CAST(subtr)

)


