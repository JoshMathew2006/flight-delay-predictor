"""Check the downloaded flight files without looking at flight outcomes.
Run from the project root: python programs/03_check_all_months.py"""
import sys
from pathlib import Path

import duckdb

FILES = Path("data/derived/flights")
PATTERN = (FILES / "flights_*.parquet").as_posix()
EXPECTED_MONTHS = 44
AIRPORTS = "('EWR', 'JFK', 'LGA', 'PHL')"
DATE = """coalesce(
    try_strptime(FL_DATE, '%Y-%m-%d'),
    try_strptime(FL_DATE, '%-m/%-d/%Y %-I:%M:%S %p')
)"""

if not list(FILES.glob("flights_*.parquet")):
    sys.exit("No flight files found. Run 02_download_flights.py first.")

con = duckdb.connect()
monthly = con.execute(f"""
    SELECT regexp_extract(filename, 'flights_([0-9]{{4}}_[0-9]{{2}})', 1) AS file_month,
           strftime(min({DATE}), '%Y-%m-%d') AS first_date,
           strftime(max({DATE}), '%Y-%m-%d') AS last_date,
           count(DISTINCT {DATE}) AS days,
           count(*) AS all_flights,
           count_if(ORIGIN IN {AIRPORTS}) AS study_flights,
           count_if({DATE} IS NULL) AS bad_dates
    FROM read_parquet('{PATTERN}', filename=true)
    GROUP BY file_month
    ORDER BY file_month
""").df()
print(monthly.to_string(index=False))

wrong_month = monthly[
    monthly["first_date"].str[:7].str.replace("-", "_") != monthly["file_month"]
]
duplicates = con.execute(f"""
    SELECT coalesce(sum(n - 1), 0) FROM (
        SELECT count(*) AS n
        FROM read_parquet('{PATTERN}')
        WHERE TAIL_NUM IS NOT NULL
        GROUP BY FL_DATE, OP_UNIQUE_CARRIER, TAIL_NUM, ORIGIN, DEST, CRS_DEP_TIME
        HAVING count(*) > 1
    )
""").fetchone()[0]

print(f"\nMonths: {len(monthly)} of {EXPECTED_MONTHS}")
print(f"All flights: {int(monthly['all_flights'].sum()):,}")
print(f"Study flights: {int(monthly['study_flights'].sum()):,}")
print(f"Bad dates: {int(monthly['bad_dates'].sum()):,}")
print(f"Months with mismatched dates: {len(wrong_month)}")
print(f"Possible duplicate rows: {int(duplicates):,}")