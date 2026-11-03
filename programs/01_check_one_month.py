"""Check one month of BTS flight data for the four study airports.
Run from the project root: python programs/01_check_one_month.py"""
import sys
from pathlib import Path

import duckdb

AIRPORTS = ("EWR", "JFK", "LGA", "PHL")
SERIOUS_DELAY_MINUTES = 30

# BTS uses different column names depending on the download type.
COLUMNS = {
    "flight_date": ["FlightDate", "FL_DATE"],
    "origin": ["Origin", "ORIGIN"],
    "delay": ["DepDelayMinutes", "DEP_DELAY_NEW"],
    "cancelled": ["Cancelled", "CANCELLED"],
    "tail": ["Tail_Number", "TAIL_NUM"],
}


def find_csv():
    files = sorted(Path("data/raw").glob("*.csv"))
    if not files:
        sys.exit("No CSV found in data/raw. Extract the BTS zip there first.")
    if len(files) > 1:
        print(f"Found {len(files)} CSVs. Using the first: {files[0].name}")
    return files[0]


def find_columns(available):
    lookup = {name.lower(): name for name in available}
    found, missing = {}, []
    for key, options in COLUMNS.items():
        match = next((lookup[o.lower()] for o in options if o.lower() in lookup), None)
        if match:
            found[key] = match
        else:
            missing.append(options[0])
    if missing:
        sys.exit(f"Missing {missing}.\nColumns in this file: {available}")
    return found


def main():
    csv = find_csv()
    con = duckdb.connect()
    con.execute(
        f"CREATE VIEW raw AS SELECT * FROM read_csv('{csv.as_posix()}', "
        "header=true, all_varchar=true, ignore_errors=true)"
    )
    available = [row[0] for row in con.execute("DESCRIBE raw").fetchall()]
    c = find_columns(available)
    airports = ", ".join(f"'{a}'" for a in AIRPORTS)

    con.execute(f"""
        CREATE VIEW flights AS
        SELECT "{c['flight_date']}" AS flight_date,
               trim("{c['origin']}") AS origin,
               try_cast("{c['delay']}" AS DOUBLE) AS delay,
               coalesce(try_cast("{c['cancelled']}" AS DOUBLE), 0) = 1 AS cancelled,
               nullif(trim("{c['tail']}"), '') AS tail
        FROM raw
        WHERE trim("{c['origin']}") IN ({airports})
    """)

    total = con.execute("SELECT count(*) FROM raw").fetchone()[0]
    print(f"File: {csv.name}")
    print(f"Rows in file: {total:,}")
    start, end = con.execute(
        "SELECT min(flight_date), max(flight_date) FROM flights"
    ).fetchone()
    print(f"Study airport dates: {start} to {end}\n")

    summary = con.execute(f"""
        SELECT origin AS airport,
               count(*) AS flights,
               count_if(NOT cancelled AND delay < {SERIOUS_DELAY_MINUTES}) AS under_30,
               count_if(NOT cancelled AND delay >= {SERIOUS_DELAY_MINUTES}) AS late_30_plus,
               count_if(cancelled) AS cancelled,
               count_if(NOT cancelled AND delay IS NULL) AS missing_delay,
               count_if(tail IS NULL) AS missing_tail
        FROM flights
        GROUP BY origin
        ORDER BY origin
    """).df()
    print(summary.to_string(index=False))

    print(f"\nStudy airport flights: {int(summary['flights'].sum()):,}")
    print(f"30+ minute delays: {int(summary['late_30_plus'].sum()):,}")
    print(f"Cancellations: {int(summary['cancelled'].sum()):,}")
    print(f"Missing delay: {int(summary['missing_delay'].sum()):,}")
    print(f"Missing tail number: {int(summary['missing_tail'].sum()):,}")


if __name__ == "__main__":
    main()
