"""unplanned sensitivity analysis: time block hazard ratios
within time windows.  Each window gets its own cox model, Flights enter at the window start if they had not
departed yet, and are censored at the window end if they still had not departed.
Training period only. Run from the project root:
python programs/07_sensitivity_time_windows.py"""

import importlib.util
from pathlib import Path

import duckdb
import pandas as pd
from lifelines import CoxPHFitter

OUT = Path("output")
WINDOWS = [(0, 15) , (15,60) , (60,1440)]

spec = importlib.util.spec_from_file_location("survival", "programs/06_survival_analysis.py")
survival = importlib.util.module_from_spec(spec)
spec.loader.exec_module(survival)


def window_data(matrix, start, end):
    data = matrix[matrix["AVAL"] > start].copy()
    data["ENTRY"] = float(start)
    data["DEPARTED"] = ((data["DEPARTED"] == 1) & (data["AVAL"] <= end)).astype("int8")
    data["AVAL"] = data["AVAL"].clip(upper=end)
    keep = [c for c in data.columns if c in ("AVAL" , "DEPARTED" , "ENTRY") or data[c].nunique() > 1]
    return data[keep]

def main():
    OUT.mkdir(exist_ok = True)
    con = duckdb.connect()
    matrix = survival.model_matrix(survival.load_training_data(con))
    rows = []
    for start, end in WINDOWS:
        data = window_data(matrix, start, end)
        label = f"{start}-{end} min"
        print(f"Fitting {label}: {len(data):,} flights at risk, " f"{int(data['DEPARTED'].sum()):,} departures...")
        cox = CoxPHFitter()
        cox.fit(data, duration_col = "AVAL", event_col = "DEPARTED", entry_col = "ENTRY")
        for term in ["TIME_BLOCK_AFTERNOON", "TIME_BLOCK_EVENING", "TIME_BLOCK_NIGHT"]:
            if term not in cox.summary.index:
                continue
            result = cox.summary.loc[term]
            rows.append({
                "window": label,
                "at_risk": len(data),
                "departures": int(data["DEPARTED"].sum()),
                "comparison": term.replace("TIME_BLOCK_", "").lower() + " vs morning",
                "hazard_ratio": round(result["exp(coef)"], 3),
                "lower_95": round(result["exp(coef) lower 95%"], 3),
                "upper_95": round(result["exp(coef) upper 95%"], 3),
            })

    results = pd.DataFrame(rows)
    results.to_csv(OUT / "sensitivity_time_windows_train.csv", index=False)
    print("\n" + results.to_string(index=False))
    print("\nSaved output/sensitivity_time_windows_train.csv")

if __name__ == "__main__":
    main()