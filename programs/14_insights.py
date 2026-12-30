"""Exploratory insights, added after the final test. Not part of the pre-registered analysis.
Reads data/derived and the frozen models, and writes small CSVs to output/insights/.
Outcome rates by predictor use TRAIN (2023-24) only. TUNE and TEST are summarized overall only.
Run from the project root: python programs/14_insights.py"""
import importlib

import duckdb
import lightgbm as lgb
import pandas as pd
from lifelines import KaplanMeierFitter

from model_common import ADFLIGHT, MODELS, OUT, TIME_BLOCK

ADTTE = "data/derived/adtte.parquet"
INSIGHTS = OUT / "insights"
MIN_ROUTE_FLIGHTS = 500
N_ROUTES = 15
KM_MINUTES = 180

# Percent of all scheduled flights. Flights 15-29 minutes late are in none of the three.
RATES = """count(*) AS flights,
           100.0 * avg(CASE WHEN NOT CANCELLED AND DEP_DELAY_NEW < 15 THEN 1 ELSE 0 END)
               AS on_time_pct,
           100.0 * avg(CASE WHEN OUTCOME = 'LATE_30_PLUS' THEN 1 ELSE 0 END) AS late_30_pct,
           100.0 * avg(CASE WHEN OUTCOME = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_pct"""

GROUPS = {
    "airline": "OP_UNIQUE_CARRIER",
    "airport": "ORIGIN",
    "hour": "CAST(substr(CRS_DEP_TIME, 1, 2) AS INTEGER) % 24",
    "month": "MONTH",
    "day_of_week": "isodow(FL_DATE)",  # 1 = Monday
}


def rates_by_group():
    """TRAIN rates for each level of each grouping, in one long table."""
    parts = [duckdb.sql(f"""
        SELECT '{name}' AS grouping, CAST({column} AS VARCHAR) AS level, {RATES}
        FROM read_parquet('{ADFLIGHT}')
        WHERE SPLIT = 'TRAIN'
        GROUP BY {column}
        ORDER BY {column}
    """).df() for name, column in GROUPS.items()]
    return pd.concat(parts, ignore_index=True)


def rates_by_split():
    """Overall rates per split. TEST has only January to August, so the same months are also
    compared: otherwise a seasonal difference could look like a 2026 change."""
    parts = [duckdb.sql(f"""
        SELECT '{months}' AS months, SPLIT AS split, {RATES}
        FROM read_parquet('{ADFLIGHT}')
        WHERE {where}
        GROUP BY SPLIT
        ORDER BY min(FL_DATE)
    """).df() for months, where in [("All months", "true"), ("Jan-Aug", "MONTH <= 8")]]
    return pd.concat(parts, ignore_index=True)


def best_and_worst_routes():
    """TRAIN routes ranked by the share of flights 30+ minutes late or cancelled."""
    routes = duckdb.sql(f"""
        SELECT ORIGIN AS origin, DEST AS dest, {RATES}
        FROM read_parquet('{ADFLIGHT}')
        WHERE SPLIT = 'TRAIN'
        GROUP BY ORIGIN, DEST
        HAVING count(*) >= {MIN_ROUTE_FLIGHTS}
    """).df()
    routes["disrupted_pct"] = routes["late_30_pct"] + routes["cancelled_pct"]
    routes = routes.sort_values(["disrupted_pct", "origin", "dest"], ignore_index=True)
    assert len(routes) >= 2 * N_ROUTES, "too few routes for separate best and worst lists"
    best = routes.head(N_ROUTES).assign(list="best")
    worst = routes.tail(N_ROUTES).iloc[::-1].assign(list="worst")
    result = pd.concat([worst, best], ignore_index=True)
    result["rank"] = result.groupby("list").cumcount() + 1
    return result


def feature_importance():
    """Share of total gain per predictor. The saved model files are only read."""
    parts = []
    for name in ["early", "same_day"]:
        booster = lgb.Booster(model_file=str(MODELS / f"{name}_lgbm.txt"))
        gain = booster.feature_importance(importance_type="gain")
        parts.append(pd.DataFrame({"model": name, "feature": booster.feature_name(),
                                   "gain_pct": 100 * gain / gain.sum()})
                     .sort_values("gain_pct", ascending=False))
    return pd.concat(parts, ignore_index=True)


def km_by_time_block():
    """Kaplan-Meier percent of TRAIN flights not yet departed, by scheduled time block.
    AVAL is delay + 1, so survival at AVAL = m + 1 is the share still waiting after minute m.
    Cancelled flights stay in the waiting group (censored at 1,440 minutes), as in the plan."""
    counts = duckdb.sql(f"""
        SELECT {TIME_BLOCK} AS time_block, a.AVAL, 1 - a.CNSR AS departed, count(*) AS n
        FROM read_parquet('{ADTTE}') a
        WHERE a.SPLIT = 'TRAIN'
        GROUP BY ALL
        ORDER BY ALL
    """).df()
    minutes = list(range(KM_MINUTES + 1))
    parts = []
    for block in ["MORNING", "AFTERNOON", "EVENING", "NIGHT"]:
        d = counts[counts["time_block"] == block]
        km = KaplanMeierFitter().fit(d["AVAL"], d["departed"], weights=d["n"])
        waiting = km.survival_function_at_times([m + 1 for m in minutes])
        parts.append(pd.DataFrame({"time_block": block, "flights": int(d["n"].sum()),
                                   "minute": minutes,
                                   "not_departed_pct": 100 * waiting.to_numpy()}))
    return pd.concat(parts, ignore_index=True)


def main():
    # Reuse the final test's check: stop if any frozen model file has changed.
    importlib.import_module("13_final_test").check_hashes()
    INSIGHTS.mkdir(parents=True, exist_ok=True)
    tables = {
        "train_rates_by_group": rates_by_group(),
        "rates_by_split": rates_by_split(),
        "train_routes": best_and_worst_routes(),
        "feature_importance": feature_importance(),
        "train_km_time_block": km_by_time_block(),
    }
    for name, table in tables.items():
        table.round(3).to_csv(INSIGHTS / f"{name}.csv", index=False)
        print(f"{name}.csv: {len(table)} rows")
    print(tables["rates_by_split"].round(2).to_string(index=False))


if __name__ == "__main__":
    main()
