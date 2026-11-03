"""Compare study-airport flight counts before and after 2025 and show possible duplicates.
This script does not read outcome columns.
Run from the project root: python programs/04_check_traffic_change.py"""
import duckdb
import pandas as pd

pd.set_option("display.width", 200)
pd.set_option("display.max_columns", 30)
FILES = "data/derived/flights/flights_*.parquet"
AIRPORTS = "('EWR', 'JFK', 'LGA', 'PHL')"
con = duckdb.connect()

for label, column in [("airport", "ORIGIN"), ("airline", "OP_UNIQUE_CARRIER")]:
    table = con.execute(f"""
        SELECT {column} AS {label},
               count_if(regexp_matches(filename, 'flights_2024_')) AS flights_2024,
               count_if(regexp_matches(filename, 'flights_2025_')) AS flights_2025
        FROM read_parquet('{FILES}', filename=true)
        WHERE ORIGIN IN {AIRPORTS}
        GROUP BY {column}
        ORDER BY flights_2024 DESC
    """).df()
    table["change"] = table["flights_2025"] - table["flights_2024"]
    table["percent"] = (100 * table["change"] / table["flights_2024"].clip(lower=1)).round(1)
    print(table.to_string(index=False), "\n")

duplicates = con.execute(f"""
    SELECT FL_DATE, OP_UNIQUE_CARRIER, TAIL_NUM, ORIGIN, DEST, CRS_DEP_TIME,
           count(*) AS copies,
           count(DISTINCT CRS_ARR_TIME) AS arrival_times
    FROM read_parquet('{FILES}')
    WHERE TAIL_NUM IS NOT NULL
    GROUP BY ALL
    HAVING count(*) > 1
    ORDER BY FL_DATE
""").df()
print(duplicates.to_string(index=False))