"""Run the planned time-to-departure analysis on the training period only.
Run from the project root: python programs/06_survival_analysis.py"""
import warnings
from pathlib import Path

import duckdb
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
from lifelines import CoxPHFitter
from lifelines.statistics import proportional_hazard_test

ADTTE = "data/derived/adtte.parquet"
OUT = Path("output")
AIRPORTS = ["EWR", "JFK", "LGA", "PHL"]
AIRPORT_COLORS = {"EWR": "#2a78d6", "JFK": "#eb6834", "LGA": "#1baf7a", "PHL": "#eda100"}
CHECK_MINUTES = [15, 30, 60, 120]
PLOT_MINUTES = 120
LABEL_GAP = 3.5
PH_SAMPLE_SIZE = 50_000
SEED = 2026

TIME_BLOCK = """CASE
    WHEN CRS_DEP_TIME BETWEEN '0500' AND '1159' THEN 'MORNING'
    WHEN CRS_DEP_TIME BETWEEN '1200' AND '1659' THEN 'AFTERNOON'
    WHEN CRS_DEP_TIME BETWEEN '1700' AND '2159' THEN 'EVENING'
    ELSE 'NIGHT'
END"""


def load_training_data(con):
    return con.execute(f"""
        SELECT ORIGIN AS AIRPORT,
               OP_UNIQUE_CARRIER AS AIRLINE,
               MONTH,
               dayname(FL_DATE) AS DAY,
               {TIME_BLOCK} AS TIME_BLOCK,
               CAST(AVAL AS FLOAT) AS AVAL,
               CAST(1 - CNSR AS TINYINT) AS DEPARTED
        FROM read_parquet('{ADTTE}')
        WHERE SPLIT = 'TRAIN'
    """).df()


def cumulative_incidence(con):
    rows = []
    for airport in AIRPORTS + ["ALL"]:
        where = "SPLIT = 'TRAIN'" if airport == "ALL" else f"SPLIT = 'TRAIN' AND ORIGIN = '{airport}'"
        total = con.execute(f"SELECT count(*) FROM read_parquet('{ADTTE}') WHERE {where}").fetchone()[0]
        row = {"airport": airport, "flights": total}
        for minutes in CHECK_MINUTES:
            departed = con.execute(f"""
                SELECT count(*) FROM read_parquet('{ADTTE}')
                WHERE {where} AND CNSR = 0 AND AVAL - 1 <= {minutes}
            """).fetchone()[0]
            row[f"by_{minutes}_min"] = round(100 * departed / total, 2)
        rows.append(row)
    return pd.DataFrame(rows)


def curve_data(con):
    return con.execute(f"""
        WITH totals AS (
            SELECT ORIGIN, count(*) AS total
            FROM read_parquet('{ADTTE}')
            WHERE SPLIT = 'TRAIN'
            GROUP BY ORIGIN
        ),
        counts AS (
            SELECT ORIGIN, AVAL - 1 AS minute, count(*) AS departures
            FROM read_parquet('{ADTTE}')
            WHERE SPLIT = 'TRAIN' AND CNSR = 0
            GROUP BY ORIGIN, minute
        )
        SELECT counts.ORIGIN, minute,
               100.0 * sum(departures) OVER (PARTITION BY counts.ORIGIN ORDER BY minute) / total
                   AS percent_departed
        FROM counts JOIN totals USING (ORIGIN)
        ORDER BY counts.ORIGIN, minute
    """).df()


def plot_curves(curves):
    fig, ax = plt.subplots(figsize=(8, 4.8), dpi=200)
    ends = []
    for airport in AIRPORTS:
        data = curves[(curves["ORIGIN"] == airport) & (curves["minute"] <= PLOT_MINUTES)]
        ax.step(data["minute"], data["percent_departed"], where="post", linewidth=2,
                color=AIRPORT_COLORS[airport], label=airport)
        ends.append((airport, data["percent_departed"].iloc[-1]))
    position = None
    for airport, value in sorted(ends, key=lambda item: item[1], reverse=True):
        position = value if position is None else min(value, position - LABEL_GAP)
        ax.annotate(airport, (PLOT_MINUTES, value), xytext=(PLOT_MINUTES + 3, position),
                    textcoords="data", color="#1a1a19", fontsize=9, va="center",
                    annotation_clip=False)
    ax.set_xlim(0, PLOT_MINUTES)
    ax.set_xticks(range(0, PLOT_MINUTES + 1, 30))
    ax.set_ylim(0, 100)
    ax.set_xlabel("Minutes after scheduled departure")
    ax.set_ylabel("Flights departed (%)")
    ax.set_title("Departure curves by airport, 2023–2024", loc="left", fontsize=13)
    ax.grid(axis="y", color="#e4e3dd", linewidth=0.8)
    ax.set_axisbelow(True)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.spines["left"].set_color("#b9b8ae")
    ax.spines["bottom"].set_color("#b9b8ae")
    ax.legend(frameon=False, ncol=4, loc="lower right")
    fig.tight_layout(rect=(0, 0, 0.95, 1))
    fig.savefig(OUT / "departure_curves_train.png")
    plt.close(fig)


def model_matrix(data):
    matrix = pd.get_dummies(
        data,
        columns=["AIRPORT", "AIRLINE", "MONTH", "DAY", "TIME_BLOCK"],
        dtype="float32",
    )
    reference = ["AIRPORT_EWR", "AIRLINE_AA", "MONTH_1", "DAY_Monday", "TIME_BLOCK_MORNING"]
    return matrix.drop(columns=reference)


def main():
    OUT.mkdir(exist_ok=True)
    con = duckdb.connect()

    incidence = cumulative_incidence(con)
    incidence.to_csv(OUT / "cumulative_incidence_train.csv", index=False)
    print("Percent departed by minutes after schedule:")
    print(incidence.to_string(index=False))

    plot_curves(curve_data(con))

    data = load_training_data(con)
    matrix = model_matrix(data)
    print(f"\nFitting Cox model on {len(matrix):,} flights...")
    cox = CoxPHFitter()
    cox.fit(matrix, duration_col="AVAL", event_col="DEPARTED")
    results = cox.summary[
        ["exp(coef)", "exp(coef) lower 95%", "exp(coef) upper 95%", "p"]
    ].rename(columns={
        "exp(coef)": "hazard_ratio",
        "exp(coef) lower 95%": "lower_95",
        "exp(coef) upper 95%": "upper_95",
    })
    results.to_csv(OUT / "cox_results_train.csv")

    evening = results.loc["TIME_BLOCK_EVENING"]
    print(
        "\nPrimary comparison, evening vs morning: "
        f"HR {evening['hazard_ratio']:.3f} "
        f"(95% CI {evening['lower_95']:.3f} to {evening['upper_95']:.3f})"
    )
    print("\nTime block results:")
    print(results.filter(like="TIME_BLOCK", axis=0).round(3).to_string())

    sample = matrix.sample(min(PH_SAMPLE_SIZE, len(matrix)), random_state=SEED)
    sample = sample.loc[:, sample.nunique() > 1]
    sample_cox = CoxPHFitter(penalizer=0.0001)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        sample_cox.fit(sample, duration_col="AVAL", event_col="DEPARTED")
        test = proportional_hazard_test(sample_cox, sample, time_transform="rank")
    assumptions = test.summary[["test_statistic", "p"]].sort_values("test_statistic", ascending=False)
    assumptions.to_csv(OUT / "ph_check_sample.csv")
    print(f"\nStrongest proportional hazards signals, sample of {len(sample):,}:")
    print(assumptions.head(5).round(4).to_string())
    print("\nSaved results in the output folder.")


if __name__ == "__main__":
    main()
