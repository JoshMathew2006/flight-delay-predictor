"""What-if forecast (exploratory): build the early model's inputs for a made-up future flight and
score it with the frozen, calibrated early model. Nothing is refit.
Known: airline, route, date, time, holidays. Everything else is estimated from the latest data."""
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import duckdb
import joblib
import lightgbm as lgb
import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "programs"))
from model_common import CLASSES, apply_calibrator, set_categories  # noqa: E402

LEGS = (ROOT / "data/derived/legs.parquet").as_posix()
AIRPORT_TZ = ROOT / "dbt/seeds/airport_tz.csv"
MODELS = ROOT / "models"
STUDY_AIRPORTS = "('EWR', 'JFK', 'LGA', 'PHL')"
ORIGIN_TZ = "America/New_York"  # all four study airports
RATE_DAYS = 90     # same window length as the model's route and airline rates
VOLUME_WEEKS = 12  # each weekday appears exactly 12 times


def load_model():
    config = json.loads((MODELS / "early_config.json").read_text(encoding="utf-8"))
    booster = lgb.Booster(model_file=str(MODELS / "early_lgbm.txt"))
    return config, booster, joblib.load(MODELS / "early_calibrator.joblib")


def load_recent():
    """Latest rates, schedules and hourly volumes, from the end of the available data."""
    con = duckdb.connect()
    last = con.execute("SELECT max(FL_DATE) FROM read_parquet(?)", [LEGS]).fetchone()[0]
    end_day = (last - date(1970, 1, 1)).days
    first_day = end_day - RATE_DAYS + 1

    # Same definitions as early_features.sql: UTC dates, legs with a known outcome.
    con.execute(f"""
        CREATE TEMP TABLE recent AS
        SELECT ORIGIN, DEST, OP_UNIQUE_CARRIER, DISTANCE,
               SCHED_ARR_UTC - SCHED_DEP_UTC AS BLOCK_MIN,
               CASE WHEN CANCELLED OR DEP_DELAY_NEW IS NOT NULL THEN 1 ELSE 0 END AS IS_KNOWN,
               CASE WHEN CANCELLED THEN 1 ELSE 0 END AS IS_CXL,
               CASE WHEN NOT CANCELLED AND DEP_DELAY_NEW >= 30 THEN 1 ELSE 0 END AS IS_LATE
        FROM read_parquet('{LEGS}')
        WHERE SCHED_DEP_UTC >= {first_day * 1440} AND SCHED_DEP_UTC < {(end_day + 1) * 1440}
    """)
    rates = """sum(IS_KNOWN) AS N, sum(IS_LATE) / nullif(sum(IS_KNOWN), 0)::DOUBLE AS LATE_RATE,
               sum(IS_CXL) / nullif(sum(IS_KNOWN), 0)::DOUBLE AS CXL_RATE"""
    routes = con.execute(f"""
        SELECT ORIGIN, DEST, {rates} FROM recent
        WHERE ORIGIN IN {STUDY_AIRPORTS} GROUP BY ORIGIN, DEST""").df()
    airlines = con.execute(f"""
        SELECT OP_UNIQUE_CARRIER, {rates} FROM recent GROUP BY OP_UNIQUE_CARRIER""").df()
    schedules = con.execute(f"""
        SELECT ORIGIN, OP_UNIQUE_CARRIER, DEST, median(DISTANCE) AS DISTANCE,
               median(BLOCK_MIN) AS BLOCK_MIN
        FROM recent WHERE ORIGIN IN {STUDY_AIRPORTS}
        GROUP BY ALL ORDER BY ALL""").df()

    # Average scheduled flights per airport, weekday and local clock hour.
    volume_start = last - timedelta(days=7 * VOLUME_WEEKS - 1)
    volume = con.execute(f"""
        WITH moves AS (
            SELECT ORIGIN AS AIRPORT, 'DEP' AS KIND, SCHED_DEP_UTC AS UTC_MIN
            FROM read_parquet('{LEGS}')
            WHERE ORIGIN IN {STUDY_AIRPORTS} AND SCHED_DEP_UTC >= {(first_day - 2) * 1440}
            UNION ALL
            SELECT DEST, 'ARR', SCHED_ARR_UTC
            FROM read_parquet('{LEGS}')
            WHERE DEST IN {STUDY_AIRPORTS} AND SCHED_ARR_UTC >= {(first_day - 2) * 1440}
        ),
        local_moves AS (
            SELECT AIRPORT, KIND, to_timestamp(UTC_MIN * 60) AT TIME ZONE '{ORIGIN_TZ}' AS T
            FROM moves
        )
        SELECT AIRPORT, KIND, isodow(T) AS DOW, hour(T) AS HOUR,
               count(*) / {VOLUME_WEEKS}::DOUBLE AS PER_HOUR
        FROM local_moves
        WHERE CAST(T AS DATE) BETWEEN DATE '{volume_start}' AND DATE '{last}'
        GROUP BY ALL""").df()

    timezones = pd.read_csv(AIRPORT_TZ, keep_default_na=False).set_index("IATA")["TZ"]
    return {
        "last": last,
        "rates_from": date(1970, 1, 1) + timedelta(days=first_day),
        "routes": routes.set_index(["ORIGIN", "DEST"]),
        "airlines": airlines.set_index("OP_UNIQUE_CARRIER"),
        "schedules": schedules,
        "volume": volume.set_index(["AIRPORT", "KIND", "DOW", "HOUR"])["PER_HOUR"].to_dict(),
        "timezones": timezones.to_dict(),
    }


def days_to_holiday(day):
    """Days to the nearest federal holiday (observed dates, as in the dbt holiday list)."""
    day = pd.Timestamp(day)
    near = USFederalHolidayCalendar().holidays(day - pd.Timedelta(days=120),
                                               day + pd.Timedelta(days=120))
    return int(abs(near - day).days.min())


def build_inputs(recent, airline, origin, dest, day, dep_time):
    """One row with every early predictor, plus the estimated arrival time for display."""
    s = recent["schedules"]
    schedule = s[(s["ORIGIN"] == origin) & (s["OP_UNIQUE_CARRIER"] == airline)
                 & (s["DEST"] == dest)].iloc[0]
    route = recent["routes"].loc[(origin, dest)]
    carrier = recent["airlines"].loc[airline]

    departs = datetime.combine(day, dep_time, tzinfo=ZoneInfo(ORIGIN_TZ))
    arrives = (departs.astimezone(timezone.utc)
               + timedelta(minutes=float(schedule["BLOCK_MIN"]))
               ).astimezone(ZoneInfo(recent["timezones"][dest]))
    slot = (day.isoweekday(), dep_time.hour)
    holiday_gap = days_to_holiday(day)
    row = {
        "OP_UNIQUE_CARRIER": airline, "ORIGIN": origin, "DEST": dest,
        "DISTANCE": schedule["DISTANCE"],
        "CRS_DEP_LOCAL_MIN": dep_time.hour * 60 + dep_time.minute,
        "CRS_ARR_LOCAL_MIN": arrives.hour * 60 + arrives.minute,
        "MONTH": day.month, "DAY_OF_WEEK": day.isoweekday(),
        "ROUTE_LATE_RATE_90D": route["LATE_RATE"], "ROUTE_CXL_RATE_90D": route["CXL_RATE"],
        "AIRLINE_LATE_RATE_90D": carrier["LATE_RATE"],
        "AIRLINE_CXL_RATE_90D": carrier["CXL_RATE"],
        # A real flight counts itself, so departures in its hour are never below 1.
        "ORIGIN_SCHED_DEPS_HOUR": max(1.0, recent["volume"].get((origin, "DEP", *slot), 0.0)),
        "ORIGIN_SCHED_ARRS_HOUR": recent["volume"].get((origin, "ARR", *slot), 0.0),
        "IS_HOLIDAY": holiday_gap == 0, "DAYS_TO_HOLIDAY": holiday_gap,
    }
    return row, arrives, int(route["N"])


def forecast(model, row):
    """Calibrated early probabilities, computed the same way as in the final test."""
    config, booster, calibrator = model
    data = set_categories(pd.DataFrame([row]), config["categories"])
    data[config["numeric"]] = data[config["numeric"]].astype(float)
    raw = booster.predict(data[config["categorical"] + config["numeric"]])
    return dict(zip(CLASSES, apply_calibrator(calibrator, raw)[0]))
