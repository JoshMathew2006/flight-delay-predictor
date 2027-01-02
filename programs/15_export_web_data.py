"""Export everything the static React site needs to web/public/data/ as compact JSON.
Reads saved files only: nothing is re-scored and no result file is changed.
  index.json               airports, airlines, city names, route miles, date range, default day
  results.json             final test results, evening hazard ratio, R validation count
  insights.json            the five tables in output/insights/
  flights/EWR/2026-01-01.json   one airport-day of 2026 flights: forecasts and what happened
  routes/EWR.json          Route Explorer: average forecasts only, never outcomes
Tail numbers are left out: a missing one would give away a cancellation.
Run from the project root: python programs/15_export_web_data.py"""
import json
from pathlib import Path

import airportsdata
import duckdb
import pandas as pd

ADFLIGHT = "data/derived/adflight.parquet"
FEATURES = "data/derived/same_day_features.parquet"
PREDICTIONS = "output/test_predictions.parquet"
OUT = Path("output")
WEB = Path("web/public/data")
MIN_ROUTE_FLIGHTS = 100

AIRPORTS = {"EWR": "Newark", "JFK": "New York JFK", "LGA": "LaGuardia", "PHL": "Philadelphia"}
AIRLINES = {"AA": "American", "AS": "Alaska", "B6": "JetBlue", "DL": "Delta", "F9": "Frontier",
            "G4": "Allegiant", "HA": "Hawaiian", "MQ": "Envoy Air", "NK": "Spirit",
            "OH": "PSA Airlines", "OO": "SkyWest", "UA": "United", "WN": "Southwest",
            "YX": "Republic"}

# Probabilities are stored as whole hundredths of a percent (1234 = 12.34%). The chance of
# leaving under 30 minutes late is 10000 minus the other two, so it is not stored.
FORECASTS = ["early_LATE_30_PLUS", "early_CANCELLED", "same_day_LATE_30_PLUS",
             "same_day_CANCELLED"]
FLIGHT_FIELDS = ["schedDep", "airline", "dest", "earlyLate", "earlyCancelled", "sameDayLate",
                 "sameDayCancelled", "linked", "outcome", "depTime", "delay", "cancelReason",
                 "diverted"]
CELL_FIELDS = ["level", "flights", "earlyLate", "earlyCancelled", "sameDayLate",
               "sameDayCancelled"]


def write(name, obj):
    path = WEB / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def records(path):
    """A saved CSV as a list of rows. pandas writes the JSON, so blanks become null."""
    return json.loads(pd.read_csv(path).to_json(orient="records"))


def load_flights(con):
    """Every 2026 flight with its saved forecasts, as a temp table."""
    con.execute(f"""
        CREATE TEMP TABLE flights AS
        SELECT a.FLIGHT_ID, a.FL_DATE, a.ORIGIN, a.DEST, a.OP_UNIQUE_CARRIER AS AIRLINE,
               a.DISTANCE, a.CRS_DEP_TIME, a.OUTCOME, a.DEP_TIME, a.DEP_DELAY_NEW,
               a.CANCELLATION_CODE, a.DIVERTED, f.HAS_PREV_LINK,
               CAST(substr(a.CRS_DEP_TIME, 1, 2) AS INTEGER) % 24 AS HOUR,
               isodow(a.FL_DATE) AS WEEKDAY,
               p.early_UNDER_30, p.same_day_UNDER_30, {", ".join(f"p.{c}" for c in FORECASTS)}
        FROM read_parquet('{ADFLIGHT}') a
        JOIN read_parquet('{PREDICTIONS}') p USING (FLIGHT_ID)
        JOIN read_parquet('{FEATURES}') f USING (FLIGHT_ID)
        WHERE a.SPLIT = 'TEST'
    """)
    n, bad = con.execute("""
        SELECT count(*), count(*) FILTER (
            abs(early_UNDER_30 + early_LATE_30_PLUS + early_CANCELLED - 1) > 1e-6
            OR abs(same_day_UNDER_30 + same_day_LATE_30_PLUS + same_day_CANCELLED - 1) > 1e-6)
        FROM flights""").fetchone()
    expected = int(pd.read_csv(OUT / "test_brier.csv")["test_flights"].iloc[0])
    assert n == expected, f"{n} flights joined, but the final test had {expected}"
    assert bad == 0, f"{bad} flights have probabilities that do not sum to 1"
    return n


def most_cancelled_day(origin="EWR"):
    """The day with the most cancelled flights at one airport, from the exported flight files.
    The Flights page opens on it."""
    outcome = FLIGHT_FIELDS.index("outcome")
    cancelled = {path.stem: sum(f[outcome] == 2 for f in json.loads(path.read_text(encoding="utf-8")))
                 for path in sorted((WEB / "flights" / origin).glob("*.json"))}
    return max(cancelled, key=cancelled.get)


def export_index(con):
    cities = airportsdata.load("IATA")
    first, last = con.execute("SELECT min(FL_DATE), max(FL_DATE) FROM flights").fetchone()
    miles = {}
    for origin, dest, distance in con.execute("""
            SELECT ORIGIN, DEST, max(DISTANCE) FROM flights GROUP BY ALL ORDER BY ALL
            """).fetchall():
        miles.setdefault(origin, {})[dest] = round(distance)
    dests = sorted({d for by_dest in miles.values() for d in by_dest})
    write("index.json", {
        "airports": AIRPORTS, "airlines": AIRLINES,
        "cities": {d: cities[d]["city"] for d in dests if d in cities},
        "miles": miles, "firstDate": str(first), "lastDate": str(last),
        "defaultDate": most_cancelled_day(),
        "minRouteFlights": MIN_ROUTE_FLIGHTS,
        "flightFields": FLIGHT_FIELDS, "cellFields": CELL_FIELDS,
    })


def export_results():
    cox = pd.read_csv(OUT / "cox_results_train.csv").set_index("covariate")
    evening = cox.loc["TIME_BLOCK_EVENING"]
    checks = pd.read_csv(OUT / "r_validation.csv")
    write("results.json", {
        "brier": records(OUT / "test_brier.csv"),
        "comparisons": records(OUT / "test_comparisons.csv"),
        "pass": records(OUT / "test_pass.csv"),
        "calibration": records(OUT / "test_calibration_deciles.csv"),
        "auc": records(OUT / "test_auc.csv"),
        "eveningHazard": {"ratio": round(float(evening["hazard_ratio"]), 4),
                          "lower": round(float(evening["lower_95"]), 4),
                          "upper": round(float(evening["upper_95"]), 4)},
        "rValidation": {"checks": len(checks), "matched": int((checks["match"] == "yes").sum())},
    })


def export_insights():
    folder = OUT / "insights"
    km = pd.read_csv(folder / "train_km_time_block.csv")
    curves = km.pivot(index="minute", columns="time_block", values="not_departed_pct")
    write("insights.json", {
        "split": records(folder / "rates_by_split.csv"),
        "groups": records(folder / "train_rates_by_group.csv"),
        "routes": records(folder / "train_routes.csv"),
        "importance": records(folder / "feature_importance.csv"),
        "km": json.loads(curves.reset_index().to_json(orient="records")),
    })


def export_flights(con):
    """One file per airport and day. Each flight is a list in FLIGHT_FIELDS order."""
    forecasts = ", ".join(f"CAST(round(10000 * {c}) AS INTEGER)" for c in FORECASTS)
    rows = con.execute(f"""
        SELECT ORIGIN, CAST(FL_DATE AS VARCHAR), CRS_DEP_TIME, AIRLINE, DEST, {forecasts},
               CAST(HAS_PREV_LINK AS INTEGER),
               CASE OUTCOME WHEN 'UNDER_30' THEN 0 WHEN 'LATE_30_PLUS' THEN 1 ELSE 2 END,
               CASE WHEN OUTCOME <> 'CANCELLED' THEN DEP_TIME END,
               CASE WHEN OUTCOME <> 'CANCELLED' THEN CAST(DEP_DELAY_NEW AS INTEGER) END,
               CASE WHEN OUTCOME = 'CANCELLED' THEN CANCELLATION_CODE END,
               CAST(DIVERTED AS INTEGER)
        FROM flights
        ORDER BY ORIGIN, FL_DATE, CRS_DEP_TIME, AIRLINE, DEST, FLIGHT_ID
    """).fetchall()
    days = {}
    for origin, date, *flight in rows:
        assert len(flight) == len(FLIGHT_FIELDS)
        days.setdefault((origin, date), []).append(flight)
    for (origin, date), flights in days.items():
        write(f"flights/{origin}/{date}.json", flights)
    return len(days)


def export_routes(con):
    """Average forecasts by airline and route, by scheduled hour and by weekday (1 = Monday).
    Only routes with enough 2026 flights. The queries never touch the outcome."""
    averages = ", ".join(f"CAST(round(10000 * avg({c})) AS INTEGER)" for c in FORECASTS)
    result = {origin: {} for origin in AIRPORTS}
    for name, column in [("hour", "HOUR"), ("weekday", "WEEKDAY")]:
        for origin, dest, airline, *cell in con.execute(f"""
                SELECT ORIGIN, DEST, AIRLINE, {column}, count(*), {averages}
                FROM flights
                WHERE (ORIGIN, DEST) IN (SELECT (ORIGIN, DEST) FROM flights
                                         GROUP BY ORIGIN, DEST
                                         HAVING count(*) >= {MIN_ROUTE_FLIGHTS})
                GROUP BY ORIGIN, DEST, AIRLINE, {column}
                ORDER BY ORIGIN, DEST, AIRLINE, {column}""").fetchall():
            by_airline = result[origin].setdefault(dest, {})
            by_airline.setdefault(airline, {"hour": [], "weekday": []})[name].append(cell)
    for origin, routes in result.items():
        write(f"routes/{origin}.json", routes)
    return sum(len(routes) for routes in result.values())


def main():
    con = duckdb.connect()
    n = load_flights(con)
    export_results()
    export_insights()
    days = export_flights(con)
    export_index(con)  # reads the flight files written just above
    routes = export_routes(con)
    files = [p for p in WEB.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files)
    print(f"{n:,} flights in {days} airport-day files, {routes} routes in the Route Explorer")
    print(f"Total size of {WEB.as_posix()}: {size / 1e6:.1f} MB in {len(files):,} files")


if __name__ == "__main__":
    main()
