"""Early (7-day) forecast: multiclass LightGBM trained on TRAIN, tuned with a small grid and
calibrated on TUNE. Saves the model, calibrator and settings to models/ and prints TUNE Brier
scores only. Run from the project root: python programs/10_early_model.py"""
import joblib

from model_common import (EARLY_CATEGORICAL, EARLY_NUMERIC, MODELS, OUT, apply_calibrator,
                          brier, fit_calibrator, fit_lightgbm_grid, load_data, save_json,
                          save_score, save_tuning, set_categories)


def main():
    MODELS.mkdir(exist_ok=True)
    OUT.mkdir(exist_ok=True)
    data = load_data()
    categories = {c: sorted(data.loc[data["SPLIT"] == "TRAIN", c].dropna().unique().tolist())
                  for c in EARLY_CATEGORICAL}
    data = set_categories(data, categories)
    train = data[data["SPLIT"] == "TRAIN"]
    tune = data[data["SPLIT"] == "TUNE"]

    booster, raw, params, results = fit_lightgbm_grid("early", train, tune, EARLY_NUMERIC)
    save_tuning(results)
    calibrator = fit_calibrator(raw, tune["Y"])
    calibrated = apply_calibrator(calibrator, raw)

    booster.save_model(str(MODELS / "early_lgbm.txt"), num_iteration=booster.best_iteration)
    joblib.dump(calibrator, MODELS / "early_calibrator.joblib")
    save_json({"categorical": EARLY_CATEGORICAL, "numeric": EARLY_NUMERIC,
               "categories": categories, "params": params,
               "best_iteration": booster.best_iteration}, MODELS / "early_config.json")

    # Calibrated score is in-sample: the calibrator was fit on these same TUNE flights.
    save_score("early", len(tune), brier(tune["Y"], raw), brier(tune["Y"], calibrated))


if __name__ == "__main__":
    main()
