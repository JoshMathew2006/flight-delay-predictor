"""Same-day (3-hour) forecast: multiclass LightGBM trained on TRAIN flights with a usable
previous-flight link, tuned with a small grid and calibrated on linked TUNE flights. Flights
without a link get the calibrated early forecast. Run programs/10_early_model.py first.
Prints the TUNE Brier score over all TUNE flights only.
Run from the project root: python programs/11_same_day_model.py"""
import json

import joblib
import lightgbm as lgb

from model_common import (EARLY_CATEGORICAL, MODELS, OUT, SAME_DAY_NUMERIC, apply_calibrator,
                          brier, fit_calibrator, fit_lightgbm_grid, load_data, save_json,
                          save_score, save_tuning, set_categories)


def main():
    OUT.mkdir(exist_ok=True)
    early_config = json.loads((MODELS / "early_config.json").read_text(encoding="utf-8"))
    early = lgb.Booster(model_file=str(MODELS / "early_lgbm.txt"))
    early_calibrator = joblib.load(MODELS / "early_calibrator.joblib")

    data = set_categories(load_data(), early_config["categories"])
    train = data[(data["SPLIT"] == "TRAIN") & data["HAS_PREV_LINK"]]
    tune = data[data["SPLIT"] == "TUNE"]
    tune_linked = tune[tune["HAS_PREV_LINK"]]

    booster, raw, params, results = fit_lightgbm_grid("same_day", train, tune_linked,
                                                      SAME_DAY_NUMERIC)
    save_tuning(results)
    calibrator = fit_calibrator(raw, tune_linked["Y"])

    booster.save_model(str(MODELS / "same_day_lgbm.txt"), num_iteration=booster.best_iteration)
    joblib.dump(calibrator, MODELS / "same_day_calibrator.joblib")
    save_json({"categorical": EARLY_CATEGORICAL, "numeric": SAME_DAY_NUMERIC,
               "categories": early_config["categories"], "params": params,
               "best_iteration": booster.best_iteration,
               "trained_on": "TRAIN flights with HAS_PREV_LINK"}, MODELS / "same_day_config.json")

    # Combined same-day forecast: same-day model where linked, early forecast otherwise.
    early_cols = early_config["categorical"] + early_config["numeric"]
    early_raw = early.predict(tune[early_cols])
    combined_raw = early_raw.copy()
    combined_cal = apply_calibrator(early_calibrator, early_raw)
    linked = tune["HAS_PREV_LINK"].to_numpy()
    combined_raw[linked] = raw
    combined_cal[linked] = apply_calibrator(calibrator, raw)

    # Calibrated score is in-sample: the calibrators were fit on these same TUNE flights.
    # "Uncalibrated" uses the uncalibrated early forecast for unlinked flights.
    save_score("same_day", len(tune), brier(tune["Y"], combined_raw),
               brier(tune["Y"], combined_cal))


if __name__ == "__main__":
    main()
