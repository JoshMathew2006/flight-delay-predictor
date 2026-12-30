"""Shared code for the forecast model scripts (09, 10, 11): loading TRAIN and TUNE data,
the predictor lists, the Brier score, and calibration. TEST rows are never loaded."""
import json
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression

ADFLIGHT = "data/derived/adflight.parquet"
FEATURES = "data/derived/same_day_features.parquet"
MODELS = Path("models")
OUT = Path("output")
SCORES = OUT / "tune_brier.csv"
SEED = 2026

CLASSES = ["UNDER_30", "LATE_30_PLUS", "CANCELLED"]

# Early (7-day) predictors from analysis plan section 6. Count columns are not predictors.
EARLY_CATEGORICAL = ["OP_UNIQUE_CARRIER", "ORIGIN", "DEST"]
EARLY_NUMERIC = [
    "DISTANCE", "CRS_DEP_LOCAL_MIN", "CRS_ARR_LOCAL_MIN", "MONTH", "DAY_OF_WEEK",
    "ROUTE_LATE_RATE_90D", "ROUTE_CXL_RATE_90D", "AIRLINE_LATE_RATE_90D", "AIRLINE_CXL_RATE_90D",
    "ORIGIN_SCHED_DEPS_HOUR", "ORIGIN_SCHED_ARRS_HOUR", "IS_HOLIDAY", "DAYS_TO_HOLIDAY",
]
# Same-day predictors add these (3-hour cutoff).
SAME_DAY_NUMERIC = EARLY_NUMERIC + [
    "FIRST_FLIGHT_OF_DAY", "TURNAROUND_MIN", "PREV_ARRIVED_BY_CUTOFF",
    "PREV_DEP_DELAY_KNOWN", "PREV_ARR_DELAY_KNOWN",
    "EARLIER_FLIGHTS_TODAY", "EARLIER_MAX_DEP_DELAY_KNOWN",
    "ORIGIN_NOT_DEP15_RATE_3H", "ORIGIN_NOT_DEP30_RATE_3H",
    "PREV_ORIGIN_NOT_DEP15_RATE_3H", "PREV_ORIGIN_NOT_DEP30_RATE_3H",
]

# LightGBM settings and the small tuning grid (deviation log, 2026-12-30).
BASE_PARAMS = {
    "objective": "multiclass", "num_class": len(CLASSES), "metric": "multi_logloss",
    "learning_rate": 0.05, "feature_fraction": 0.8, "bagging_fraction": 0.8, "bagging_freq": 1,
    "seed": SEED, "deterministic": True, "force_row_wise": True, "verbose": -1,
}
GRID = {"num_leaves": [31, 127], "min_child_samples": [100, 1000]}
MAX_ROUNDS = 3000
EARLY_STOP = 100

TIME_BLOCK = """CASE
    WHEN a.CRS_DEP_TIME BETWEEN '0500' AND '1159' THEN 'MORNING'
    WHEN a.CRS_DEP_TIME BETWEEN '1200' AND '1659' THEN 'AFTERNOON'
    WHEN a.CRS_DEP_TIME BETWEEN '1700' AND '2159' THEN 'EVENING'
    ELSE 'NIGHT'
END"""


def load_data():
    """Features joined to adflight on FLIGHT_ID, TRAIN and TUNE only (filtered in SQL)."""
    numeric = ",\n               ".join(f"CAST(f.{c} AS DOUBLE) AS {c}" for c in SAME_DAY_NUMERIC)
    cats = ", ".join(f"f.{c}" for c in EARLY_CATEGORICAL)
    data = duckdb.sql(f"""
        SELECT a.FLIGHT_ID, a.SPLIT, a.FL_DATE, a.OUTCOME,
               {TIME_BLOCK} AS TIME_BLOCK,
               f.HAS_PREV_LINK,
               {cats},
               {numeric}
        FROM read_parquet('{ADFLIGHT}') a
        JOIN read_parquet('{FEATURES}') f ON f.FLIGHT_ID = a.FLIGHT_ID
        WHERE a.SPLIT IN ('TRAIN', 'TUNE')
        ORDER BY a.FLIGHT_ID
    """).df()
    assert set(data["SPLIT"]) == {"TRAIN", "TUNE"}, "unexpected split values"
    assert (data["SPLIT"] != "TEST").all(), "TEST rows reached Python"
    assert data["FL_DATE"].max() < pd.Timestamp("2026-01-01"), "a 2026 flight reached Python"
    data["Y"] = data["OUTCOME"].map({c: i for i, c in enumerate(CLASSES)}).astype(int)
    data["HAS_PREV_LINK"] = data["HAS_PREV_LINK"].astype(bool)
    return data


def set_categories(data, categories):
    """Use the TRAIN category lists so codes match between TRAIN, TUNE and later TEST."""
    data = data.copy()
    for col in EARLY_CATEGORICAL:
        data[col] = pd.Categorical(data[col], categories=categories[col])
    return data


def brier(y, probs):
    """Multiclass Brier: sum over outcomes of squared error, averaged over flights (0 to 2)."""
    onehot = np.eye(len(CLASSES))[np.asarray(y)]
    return float(np.mean(np.sum((probs - onehot) ** 2, axis=1)))


def fit_calibrator(probs, y):
    """Multinomial logistic regression on log probabilities (near-unpenalized)."""
    model = LogisticRegression(C=1e6, max_iter=1000)
    model.fit(np.log(np.clip(probs, 1e-6, 1)), y)
    return model


def apply_calibrator(model, probs):
    return model.predict_proba(np.log(np.clip(probs, 1e-6, 1)))


def save_score(model, n_flights, raw, calibrated):
    """Add or replace one model's row in output/tune_brier.csv."""
    row = pd.DataFrame([{"model": model, "tune_flights": n_flights,
                         "brier_uncalibrated": round(raw, 5),
                         "brier_calibrated": None if calibrated is None else round(calibrated, 5)}])
    if SCORES.exists():
        old = pd.read_csv(SCORES)
        row = pd.concat([old[old["model"] != model], row], ignore_index=True)
    row.to_csv(SCORES, index=False)
    print(row.to_string(index=False))


def fit_lightgbm_grid(name, train, tune, numeric):
    """Fit the small documented grid on TRAIN with early stopping on TUNE. Returns the booster
    with the lowest uncalibrated TUNE Brier, its TUNE probabilities, and the grid results."""
    import lightgbm as lgb

    columns = EARLY_CATEGORICAL + numeric
    train_set = lgb.Dataset(train[columns], train["Y"], categorical_feature=EARLY_CATEGORICAL,
                            free_raw_data=False)
    tune_set = lgb.Dataset(tune[columns], tune["Y"], reference=train_set)
    results, best = [], None
    for num_leaves in GRID["num_leaves"]:
        for min_child in GRID["min_child_samples"]:
            params = {**BASE_PARAMS, "num_leaves": num_leaves, "min_child_samples": min_child}
            booster = lgb.train(params, train_set, num_boost_round=MAX_ROUNDS,
                                valid_sets=[tune_set], valid_names=["tune"],
                                callbacks=[lgb.early_stopping(EARLY_STOP, verbose=False)])
            probs = booster.predict(tune[columns], num_iteration=booster.best_iteration)
            score = brier(tune["Y"], probs)
            results.append({"model": name, "num_leaves": num_leaves,
                            "min_child_samples": min_child,
                            "best_iteration": booster.best_iteration,
                            "tune_brier_uncalibrated": round(score, 5)})
            print(results[-1])
            if best is None or score < best[0]:
                best = (score, booster, probs, params)
    return best[1], best[2], best[3], pd.DataFrame(results)


def save_tuning(results):
    """Add or replace one model's rows in output/tuning_results.csv."""
    path = OUT / "tuning_results.csv"
    if path.exists():
        old = pd.read_csv(path)
        results = pd.concat([old[~old["model"].isin(results["model"])], results],
                            ignore_index=True)
    results.to_csv(path, index=False)


def save_json(obj, path):
    Path(path).write_text(json.dumps(obj, indent=2), encoding="utf-8")
