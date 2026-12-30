"""Final test (run once): score the frozen models on TEST (2026) flights.
1. Checks every frozen model file against output/model_hashes.txt and stops on any mismatch.
2. Refuses to run again if output/test_run_complete.txt exists.
3. Scores baseline, early, same-day and the early sensitivity model exactly as saved.
4. Writes Brier scores with 95% bootstrap CIs (resampling calendar dates), differences vs the
   comparisons, calibration by risk decile, the pass rule, AUCs and calibration plots to output/.
No model is refit, retuned or recalibrated here.
Run from the project root: python programs/13_final_test.py"""
import hashlib
import importlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import duckdb
import joblib
import lightgbm as lgb
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, roc_auc_score

from model_common import (ADFLIGHT, CLASSES, EARLY_CATEGORICAL, FEATURES, MODELS, OUT, SEED,
                          SAME_DAY_NUMERIC, TIME_BLOCK, apply_calibrator, set_categories)

baseline_model = importlib.import_module("09_baseline_model")

HASHES = OUT / "model_hashes.txt"
DONE = OUT / "test_run_complete.txt"
N_BOOT = 2000
N_DECILES = 10
MAX_GAP_PTS = 3.0
MIN_GOOD_DECILES = 8
OUTCOME_LABELS = {"UNDER_30": "Under 30 min late", "LATE_30_PLUS": "30+ min late",
                  "CANCELLED": "Cancelled"}
MODELS_SCORED = ["baseline", "early", "same_day", "early_sensitivity"]
# (model, comparison, role). Negative difference = model is better.
COMPARISONS = [
    ("early", "baseline", "primary 1"),
    ("same_day", "early", "primary 2"),
    ("same_day", "baseline", "supporting"),
    ("early_sensitivity", "early", "sensitivity analysis"),
]


def check_hashes():
    """Stop before any data is read if a frozen model file has changed."""
    bad = []
    for line in HASHES.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        expected, name = line.split(maxsplit=1)
        path = Path(name.lstrip("*"))
        actual = hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else "MISSING"
        status = "OK" if actual == expected else "DIFFERENT"
        print(f"{status:9} {path}")
        if actual != expected:
            bad.append(str(path))
    if bad:
        sys.exit(f"STOP: {len(bad)} model file(s) do not match {HASHES}: {bad}")


def load_test():
    """TEST flights only, joined to their features (filtered in SQL)."""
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
        WHERE a.SPLIT = 'TEST'
        ORDER BY a.FLIGHT_ID
    """).df()
    assert (data["SPLIT"] == "TEST").all()
    assert data["FL_DATE"].min() >= pd.Timestamp("2026-01-01"), "a pre-2026 flight in TEST"
    assert data["OUTCOME"].isin(CLASSES).all(), "unexpected outcome value"
    data["Y"] = data["OUTCOME"].map({c: i for i, c in enumerate(CLASSES)}).astype(int)
    data["HAS_PREV_LINK"] = data["HAS_PREV_LINK"].astype(bool)
    return data


def load_lgbm(name):
    config = json.loads((MODELS / f"{name}_config.json").read_text(encoding="utf-8"))
    booster = lgb.Booster(model_file=str(MODELS / f"{name}_lgbm.txt"))
    calibrator = joblib.load(MODELS / f"{name}_calibrator.joblib")
    return config, booster, calibrator


def predict_all(raw, test):
    """Calibrated probabilities for each model, built the same way as in programs 09-12.
    The baseline uses the raw codes (as in program 09); the LightGBM models use TRAIN categories."""
    probs = {}
    group_rates = pd.read_csv(MODELS / "baseline_rates.csv")
    airport_rates = pd.read_csv(MODELS / "baseline_airport_rates.csv")
    probs["baseline"] = baseline_model.predict(raw, group_rates, airport_rates)

    early_config, early, early_cal = load_lgbm("early")
    early_cols = early_config["categorical"] + early_config["numeric"]
    probs["early"] = apply_calibrator(early_cal, early.predict(test[early_cols]))

    linked = test["HAS_PREV_LINK"].to_numpy()
    for name in ["same_day", "early_sensitivity"]:
        config, booster, calibrator = load_lgbm(name)
        cols = config["categorical"] + config["numeric"]
        combined = probs["early"].copy()
        combined[linked] = apply_calibrator(calibrator,
                                            booster.predict(test.loc[linked, cols]))
        probs[name] = combined

    for name, p in probs.items():
        assert not np.isnan(p).any(), f"{name} has a missing probability"
        assert np.allclose(p.sum(axis=1), 1, atol=1e-6), f"{name} rows do not sum to 1"
    return probs


def brier_by_flight(y, p):
    onehot = np.eye(len(CLASSES))[np.asarray(y)]
    return np.sum((p - onehot) ** 2, axis=1)


def bootstrap(test, losses):
    """Paired bootstrap over calendar dates (FL_DATE). Every model and difference uses the
    same resampled dates. Brier for a draw = sum of flight losses / number of flights."""
    dates, date_idx = np.unique(test["FL_DATE"].to_numpy(), return_inverse=True)
    n_dates = len(dates)
    counts = np.bincount(date_idx, minlength=n_dates).astype(float)
    sums = {m: np.bincount(date_idx, weights=l, minlength=n_dates) for m, l in losses.items()}

    rng = np.random.default_rng(SEED)
    draws = rng.integers(0, n_dates, size=(N_BOOT, n_dates))
    weights = np.stack([np.bincount(row, minlength=n_dates) for row in draws]).astype(float)
    n_draw = weights @ counts

    def ci(day_sums):
        stats = (weights @ day_sums) / n_draw
        return np.percentile(stats, [2.5, 97.5])

    rows = []
    for m in MODELS_SCORED:
        lo, hi = ci(sums[m])
        rows.append({"model": m, "test_flights": len(test), "test_dates": n_dates,
                     "brier": losses[m].mean(), "ci_lower": lo, "ci_upper": hi})
    brier_table = pd.DataFrame(rows)

    rows = []
    for m, comp, role in COMPARISONS:
        lo, hi = ci(sums[m] - sums[comp])
        diff = losses[m].mean() - losses[comp].mean()
        rows.append({"model": m, "comparison": comp, "role": role,
                     "brier_model": losses[m].mean(), "brier_comparison": losses[comp].mean(),
                     "difference": diff, "ci_lower": lo, "ci_upper": hi,
                     "beats_comparison": bool(diff < 0 and hi < 0)})
    return brier_table, pd.DataFrame(rows)


def calibration_deciles(test, probs):
    """For each model and outcome: rank flights by predicted chance of that outcome, cut into
    10 equal-size groups, and compare mean predicted with observed rates."""
    rows = []
    for m in MODELS_SCORED:
        for k, outcome in enumerate(CLASSES):
            p = probs[m][:, k]
            observed = (test["Y"].to_numpy() == k).astype(float)
            rank = pd.Series(p).rank(method="first")
            decile = pd.qcut(rank, N_DECILES, labels=range(1, N_DECILES + 1)).astype(int)
            table = (pd.DataFrame({"decile": decile, "p": p, "obs": observed})
                     .groupby("decile").agg(flights=("p", "size"), predicted=("p", "mean"),
                                            observed=("obs", "mean"),
                                            p_min=("p", "min"), p_max=("p", "max"))
                     .reset_index())
            table["gap_pts"] = 100 * (table["observed"] - table["predicted"])
            table["within_3_pts"] = table["gap_pts"].abs() <= MAX_GAP_PTS
            table.insert(0, "outcome", outcome)
            table.insert(0, "model", m)
            rows.append(table)
    return pd.concat(rows, ignore_index=True)


def pass_rule(comparisons, deciles):
    """Pass = beats its comparison (CI excludes no improvement) and, for every outcome,
    observed vs predicted within 3 points in at least 8 of 10 deciles."""
    good = (deciles.groupby(["model", "outcome"])["within_3_pts"].sum()
            .unstack().reindex(columns=CLASSES))
    rows = []
    for m, comp, role in COMPARISONS:
        if comp == "baseline" and m == "same_day":
            continue  # the planned comparison for same-day is the early forecast
        row = {"model": m, "comparison": comp, "role": role,
               "beats_comparison": bool(comparisons.loc[
                   (comparisons["model"] == m) & (comparisons["comparison"] == comp),
                   "beats_comparison"].iloc[0])}
        for outcome in CLASSES:
            row[f"good_deciles_{outcome}"] = int(good.loc[m, outcome])
        row["calibration_ok"] = all(row[f"good_deciles_{o}"] >= MIN_GOOD_DECILES
                                    for o in CLASSES)
        row["passes"] = row["beats_comparison"] and row["calibration_ok"]
        rows.append(row)
    return pd.DataFrame(rows)


def aucs(test, probs):
    rows = []
    for m in MODELS_SCORED:
        for k, outcome in enumerate(CLASSES):
            truth = (test["Y"].to_numpy() == k).astype(int)
            rows.append({"model": m, "outcome": outcome, "observed_rate": truth.mean(),
                         "roc_auc": roc_auc_score(truth, probs[m][:, k]),
                         "pr_auc": average_precision_score(truth, probs[m][:, k])})
    return pd.DataFrame(rows)


def plot_calibration(deciles):
    """One figure per model: observed vs predicted by decile, one panel per outcome."""
    for m in MODELS_SCORED:
        fig, axes = plt.subplots(1, 3, figsize=(12, 4.2))
        for ax, outcome in zip(axes, CLASSES):
            d = deciles[(deciles["model"] == m) & (deciles["outcome"] == outcome)]
            pred, obs = 100 * d["predicted"], 100 * d["observed"]
            top = max(pred.max(), obs.max()) * 1.08
            line = np.array([0, top])
            ax.fill_between(line, line - MAX_GAP_PTS, line + MAX_GAP_PTS, color="#e6e6e6",
                            label="within 3 points")
            ax.plot(line, line, color="#9a9a9a", lw=1)
            ax.plot(pred, obs, "o-", color="#2a78d6", lw=2, ms=6, label="risk decile")
            ax.set_xlim(0, top)
            ax.set_ylim(0, top)
            ax.set_title(f"{OUTCOME_LABELS[outcome]}: {int(d['within_3_pts'].sum())}/10 within 3")
            ax.set_xlabel("Predicted (%)")
            ax.set_ylabel("Observed (%)")
            ax.grid(color="#f0f0f0")
            for side in ["top", "right"]:
                ax.spines[side].set_visible(False)
        axes[0].legend(frameon=False, loc="upper left")
        fig.suptitle(f"{m}: calibration by risk decile, TEST 2026")
        fig.tight_layout()
        fig.savefig(OUT / f"test_calibration_{m}.png", dpi=150)
        plt.close(fig)


def main():
    if DONE.exists():
        sys.exit(f"STOP: the final test has already run ({DONE}). It runs once.")
    check_hashes()

    raw = load_test()
    early_config = json.loads((MODELS / "early_config.json").read_text(encoding="utf-8"))
    unseen = {c: int((raw[c].notna() & ~raw[c].isin(early_config["categories"][c])).sum())
              for c in EARLY_CATEGORICAL}
    test = set_categories(raw, early_config["categories"])

    probs = predict_all(raw, test)
    losses = {m: brier_by_flight(test["Y"], probs[m]) for m in MODELS_SCORED}
    brier_table, comparisons = bootstrap(test, losses)
    deciles = calibration_deciles(test, probs)
    passes = pass_rule(comparisons, deciles)
    auc_table = aucs(test, probs)

    brier_table.round(5).to_csv(OUT / "test_brier.csv", index=False)
    comparisons.round(5).to_csv(OUT / "test_comparisons.csv", index=False)
    deciles.round(5).to_csv(OUT / "test_calibration_deciles.csv", index=False)
    passes.to_csv(OUT / "test_pass.csv", index=False)
    auc_table.round(5).to_csv(OUT / "test_auc.csv", index=False)
    plot_calibration(deciles)
    # Probabilities only (no outcomes), so later sessions need not re-score TEST.
    pred = pd.DataFrame({"FLIGHT_ID": test["FLIGHT_ID"]})
    for m in MODELS_SCORED:
        for k, outcome in enumerate(CLASSES):
            pred[f"{m}_{outcome}"] = probs[m][:, k]
    pred.to_parquet(OUT / "test_predictions.parquet", index=False)

    DONE.write_text(
        f"Final test run {datetime.now(timezone.utc).isoformat()} UTC\n"
        f"Model hashes verified against {HASHES}\n"
        f"TEST flights: {len(test)}, dates: {test['FL_DATE'].nunique()}, "
        f"linked: {int(test['HAS_PREV_LINK'].sum())}\n"
        f"Unseen category values (treated as missing): {unseen}\n"
        f"Bootstrap draws: {N_BOOT}, seed {SEED}\n", encoding="utf-8")

    pd.set_option("display.width", 200)
    print(DONE.read_text(encoding="utf-8"))
    print(brier_table.round(5).to_string(index=False))
    print(comparisons.round(5).to_string(index=False))
    print(passes.to_string(index=False))
    print(auc_table.round(4).to_string(index=False))


if __name__ == "__main__":
    main()
