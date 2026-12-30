"""Baseline (comparison) forecast: TRAIN outcome rates by origin airport, airline and scheduled
time block. Groups with fewer than 100 TRAIN flights use the origin airport's TRAIN rates.
Saves models/baseline_rates.csv and prints the TUNE Brier score only.
Run from the project root: python programs/09_baseline_model.py"""
from model_common import CLASSES, MODELS, OUT, brier, load_data, save_score

MIN_GROUP = 100
GROUP = ["ORIGIN", "OP_UNIQUE_CARRIER", "TIME_BLOCK"]


def rates(train, keys):
    table = train.groupby(keys)["OUTCOME"].value_counts().unstack(fill_value=0)
    table = table.reindex(columns=CLASSES, fill_value=0)
    n = table.sum(axis=1)
    table = table.div(n, axis=0)
    table["N_TRAIN"] = n
    return table.reset_index()


def predict(data, group_rates, airport_rates):
    out = data[GROUP].merge(group_rates, on=GROUP, how="left")
    airport = data[["ORIGIN"]].merge(airport_rates, on="ORIGIN", how="left")
    use_airport = (out["N_TRAIN"].fillna(0) < MIN_GROUP).to_numpy()
    probs = out[CLASSES].to_numpy()
    probs[use_airport] = airport[CLASSES].to_numpy()[use_airport]
    return probs


def main():
    MODELS.mkdir(exist_ok=True)
    OUT.mkdir(exist_ok=True)
    data = load_data()
    train = data[data["SPLIT"] == "TRAIN"]
    tune = data[data["SPLIT"] == "TUNE"]

    group_rates = rates(train, GROUP)
    airport_rates = rates(train, ["ORIGIN"])
    group_rates.assign(LEVEL="GROUP").to_csv(MODELS / "baseline_rates.csv", index=False)
    airport_rates.assign(LEVEL="AIRPORT").to_csv(MODELS / "baseline_airport_rates.csv", index=False)

    probs = predict(tune, group_rates, airport_rates)
    assert not (probs != probs).any(), "baseline has a missing probability"
    save_score("baseline", len(tune), brier(tune["Y"], probs), None)


if __name__ == "__main__":
    main()
