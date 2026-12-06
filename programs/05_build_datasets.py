"""Build the clean flight network, flight-level dataset, and time-to-event dataset.
Run from the project root: python programs/05_build_datasets.py
Outcome counts are printed for the training period only."""
from pathlib import Path

import duckdb

SOURCE = "data/derived/flights/flights_*.parquet"
OUT = Path("data/derived")
TMP = OUT / "tmp"
NETWORK = OUT / "flight_network.parquet"
ADFLIGHT = OUT / "adflight.parquet"
ADTTE = OUT / "adtte.parquet"
STUDY_AIRPORTS = "('EWR', 'JFK', 'LGA', 'PHL')"
EXCLUDED_CARRIER = "9E"
SERIOUS_DELAY_MINUTES = 30
MAX_MINUTES = 1440


def scalar(con, sql):
    return con.execute(sql).fetchone()[0]


def main():
    TMP.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute("SET memory_limit = '4GB'")
    con.execute(f"SET temp_directory = '{TMP.as_posix()}'")
    con.execute("SET preserve_insertion_order = false")

    source_rows = scalar(con, f"SELECT count(*) FROM read_parquet('{SOURCE}')")
    carrier_rows = scalar(
        con,
        f"SELECT count(*) FROM read_parquet('{SOURCE}') "
        f"WHERE OP_UNIQUE_CARRIER = '{EXCLUDED_CARRIER}'",
    )

    con.execute(f"""
        COPY (
            WITH typed AS (
                SELECT coalesce(
                           try_strptime(FL_DATE, '%Y-%m-%d'),
                           try_strptime(FL_DATE, '%-m/%-d/%Y %-I:%M:%S %p')
                       )::DATE AS FL_DATE,
                       trim(OP_UNIQUE_CARRIER) AS OP_UNIQUE_CARRIER,
                       nullif(trim(TAIL_NUM), '') AS TAIL_NUM,
                       trim(ORIGIN) AS ORIGIN,
                       trim(DEST) AS DEST,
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
                FROM read_parquet('{SOURCE}')
                WHERE OP_UNIQUE_CARRIER <> '{EXCLUDED_CARRIER}'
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
        ) TO '{NETWORK.as_posix()}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """)

    con.execute(f"""
        COPY (
            SELECT *,
                   year(FL_DATE) AS YEAR,
                   month(FL_DATE) AS MONTH,
                   CASE WHEN year(FL_DATE) <= 2024 THEN 'TRAIN'
                        WHEN year(FL_DATE) = 2025 THEN 'TUNE'
                        ELSE 'TEST' END AS SPLIT,
                   CASE WHEN CANCELLED THEN 'CANCELLED'
                        WHEN DEP_DELAY_NEW >= {SERIOUS_DELAY_MINUTES} THEN 'LATE_30_PLUS'
                        ELSE 'UNDER_30' END AS OUTCOME
            FROM read_parquet('{NETWORK.as_posix()}')
            WHERE ORIGIN IN {STUDY_AIRPORTS}
              AND (CANCELLED OR DEP_DELAY_NEW IS NOT NULL)
        ) TO '{ADFLIGHT.as_posix()}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """)

    con.execute(f"""
        COPY (
            SELECT FLIGHT_ID, FL_DATE, SPLIT, ORIGIN, OP_UNIQUE_CARRIER, MONTH, CRS_DEP_TIME,
                   'TTDEP' AS PARAMCD,
                   'Time from scheduled to actual gate departure (minutes)' AS PARAM,
                   CASE WHEN CANCELLED THEN {MAX_MINUTES}
                        ELSE least(DEP_DELAY_NEW + 1, {MAX_MINUTES}) END AS AVAL,
                   CASE WHEN CANCELLED OR DEP_DELAY_NEW + 1 > {MAX_MINUTES}
                        THEN 1 ELSE 0 END AS CNSR,
                   CASE WHEN CANCELLED THEN 'CANCELLED'
                        WHEN DEP_DELAY_NEW + 1 > {MAX_MINUTES} THEN 'DEPARTED AFTER 1440'
                        ELSE 'DEPARTED' END AS EVNTDESC
            FROM read_parquet('{ADFLIGHT.as_posix()}')
        ) TO '{ADTTE.as_posix()}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """)

    network_rows = scalar(con, f"SELECT count(*) FROM read_parquet('{NETWORK.as_posix()}')")
    study_candidates = scalar(
        con,
        f"SELECT count(*) FROM read_parquet('{NETWORK.as_posix()}') "
        f"WHERE ORIGIN IN {STUDY_AIRPORTS}",
    )
    population = scalar(con, f"SELECT count(*) FROM read_parquet('{ADFLIGHT.as_posix()}')")
    unique_ids = scalar(
        con, f"SELECT count(DISTINCT FLIGHT_ID) FROM read_parquet('{ADFLIGHT.as_posix()}')"
    )
    adtte_rows = scalar(con, f"SELECT count(*) FROM read_parquet('{ADTTE.as_posix()}')")
    bad_times = scalar(
        con,
        f"SELECT count(*) FROM read_parquet('{ADTTE.as_posix()}') "
        f"WHERE AVAL IS NULL OR AVAL < 1 OR AVAL > {MAX_MINUTES}",
    )
    if unique_ids != population or adtte_rows != population or bad_times:
        raise SystemExit("Dataset check failed. Do not continue.")

    removed_duplicates = source_rows - carrier_rows - network_rows
    print(f"Source flights: {source_rows:,}")
    print(f"Removed {EXCLUDED_CARRIER}: {carrier_rows:,}")
    print(f"Removed duplicate rows: {removed_duplicates:,}")
    print(f"Clean network flights: {network_rows:,}")
    print(f"Study airport flights: {study_candidates:,}")
    print(f"Excluded for missing delay: {study_candidates - population:,}")
    print(f"Final forecast population: {population:,}\n")

    splits = con.execute(f"""
        SELECT SPLIT, count(*) AS flights, min(FL_DATE) AS first_date, max(FL_DATE) AS last_date
        FROM read_parquet('{ADFLIGHT.as_posix()}')
        GROUP BY SPLIT
        ORDER BY first_date
    """).df()
    print(splits.to_string(index=False), "\n")

    train = con.execute(f"""
        SELECT OUTCOME, count(*) AS flights,
               round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS percent
        FROM read_parquet('{ADFLIGHT.as_posix()}')
        WHERE SPLIT = 'TRAIN'
        GROUP BY OUTCOME
        ORDER BY flights DESC
    """).df()
    print("Training outcomes:")
    print(train.to_string(index=False))
    print("\nDataset checks passed.")


if __name__ == "__main__":
    main()