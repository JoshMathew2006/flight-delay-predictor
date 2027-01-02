# Flight Delay Predictor

Built by Josh Mathew · [LinkedIn](https://linkedin.com/in/josh-mathew--/)

**How early can you tell if your flight will be delayed?**
A week ahead, barely. Three hours ahead, much better: knowing how the plane and airports are running that day cuts error 19% compared with a simple average of past flights.

**[Live site](https://flight-delay-predictor-sand.vercel.app/)**

![The site's Overview page: "How early can you tell if your flight will be delayed?" beside a dotted globe of flight routes](web/public/og.png)

The project forecasts flights leaving Newark (EWR), JFK, LaGuardia (LGA) and Philadelphia (PHL).
Each flight gets a week-ahead forecast (7 days before) and a day-of forecast (3 hours before).
Both give the chance of leaving under 30 min late, leaving 30+ min late, or being cancelled.

## Key findings

- **The useful information comes on the day.** With the day-of forecast, error drops to 0.271, from 0.337 for the simple average (Brier score, lower is better).
- **A week ahead, the gain is small.** Error was 0.329 against 0.337. The change of −0.008 is unlikely to be luck (95% confidence interval −0.011 to −0.005).
- **Delays build through the day.** In 2023-24, 24.4% of evening flights had still not left 30 minutes after their scheduled time, against 9.5% of morning flights. While waiting, evening flights left at 0.63 times the pace of morning flights (hazard ratio, an average over the wait).
- **Newark was the worst of the four airports.** In 2023-24 it had the most cancellations (2.6%) and the fewest flights leaving on time (75.4% left less than 15 minutes late).
- **Cancellations jumped in 2026.** From January to August, 4.8% of flights were cancelled, against 2.8% in the same months of 2023-24. The share leaving 30+ min late barely changed (16.0% then, 15.8% in 2026).

## How it was built

- **Data pipeline (dbt + DuckDB):** 25.7M US flight records from the Bureau of Transportation Statistics (BTS), January 2023 to August 2026. They move from raw files (Bronze) to clean flights (Silver) to analysis tables and model features (Gold). 1,700,525 flights leave the four airports.
- **Plan locked first:** the [analysis plan](docs/analysis_plan.md) was locked before any modeling. Git tags mark each stage: `sap-v1.0` (plan), `sap-v1.1` (early changes) and `models-frozen`. Every later change is in the plan's deviation log.
- **No peeking at the future (leakage controls):** each forecast uses only what was known when it was made. Automated dbt tests fail the build if a feature table contains an outcome, or uses an earlier flight's delay before it was known.
- **Models:** LightGBM learned from 2023-24, then was tuned and calibrated on 2025.
- **One-time test:** the frozen models were scored once on 306,561 flights from 2026.
- **Independent check in R:** R rebuilt the flight counts, departure percentages and time-of-day comparison. All 40 checks matched.
- **Website:** React and Three.js, served as static files with no backend.

## Results

Final test on 306,561 flights over 243 days in 2026:

| Forecast | Forecast error (likely range) | Change vs simple average (likely range) |
|---|---|---|
| Simple average (comparison) | 0.337 (0.307 to 0.368) | – |
| Week-ahead (7 days before) | 0.329 (0.302 to 0.358) | −0.008 (−0.011 to −0.005) |
| Day-of (3 hours before) | **0.271** (0.250 to 0.294) | **−0.066** (−0.075 to −0.057) |

Forecast error is the multiclass Brier score: 0 is perfect and 2 is the worst possible.
The simple average uses 2023-24 rates for the same airport, airline and time of day.
The likely range is a 95% confidence interval, from resampling whole days (bootstrap). The error ranges overlap because some days are hard for every forecast. The last column compares the forecasts on the same days, so it is the fairer test.

**Do the percentages hold up? (calibration)** When a forecast says 20%, it should happen about 20% of the time. I split flights into 10 risk groups and counted those where the forecast was within 3 points of what really happened. The target, set before the test, was at least 8 of 10 for every outcome.

| Forecast | Under 30 min late | 30+ min late | Cancelled | Met the target? |
|---|---|---|---|---|
| Week-ahead | 10/10 | 10/10 | 9/10 | Yes |
| Day-of | 7/10 | 9/10 | 7/10 | No |

The day-of forecast is much more accurate, but it missed the calibration target, so it did not pass the full pre-set rule. It mostly underestimated cancellations.

## Limitations and next steps

- **2026 looked different (calibration drift).** Cancellations rose from 2.8% to 4.8% (January to August, 2023-24 vs 2026), so cancellation forecasts learned from earlier years ran too low.
- **Day-of results may be slightly optimistic.** The data shows the plane that actually flew, and airlines sometimes swap planes in the last 3 hours.
- **No plane record, no day-of information.** Flights without a usable record of the plane's earlier flight get the week-ahead forecast again, without even the airport's conditions that day. A day-of forecast that uses airport conditions only is a planned improvement.
- **August 2026 was partly seen.** Its overall outcome counts were reviewed in an early data check, before any model existed.
- **Coverage:** domestic flights only. Endeavor Air (`9E`) is removed from the forecast flights and the predictor data in all periods, because it disappears from BTS reporting after 2024.
- **No live data:** the site shows past 2026 flights, not today's.
- **Next step:** recalibrate on recent months, then test on fresh September and October 2026 flights.

## Repo map

| Folder | What it is |
|---|---|
| `dbt/` | Data pipeline: models, lookup tables and tests |
| `programs/` | Python scripts, numbered in order: download, survival analysis, models, final test, site export |
| `r/` | Independent R validation |
| `output/` | Saved results; the numbers above come from here |
| `web/` | React site and its data files |
| `docs/` | Locked analysis plan, deviation log and project plan |
| `sql/` | Early SQL draft, kept for reference |

`data/` and `models/` are created locally and are too large for Git.

## How to reproduce

**Just the site** (its data is included; needs Node.js):

```bash
cd web
npm install
npm run dev
```

**The full pipeline** (from the project root; needs Python, and R with `arrow`, `dplyr` and `survival`):

```bash
pip install -r requirements.txt
python programs/02_download_flights.py          # BTS monthly files
cd dbt && dbt build && cd ..                    # clean data, features, tests
python programs/06_survival_analysis.py         # time-to-departure analysis
python programs/07_sensitivity_time_windows.py
python programs/09_baseline_model.py            # simple average
python programs/10_early_model.py               # week-ahead model
python programs/11_same_day_model.py            # day-of model
python programs/12_early_sensitivity.py         # extra test
Rscript r/validate.R                            # independent check
python programs/14_insights.py                  # background charts
python programs/15_export_web_data.py           # data for the site
```

The final test (`programs/13_final_test.py`) is left out on purpose. It refuses to run twice, and it stops if a model file differs from the frozen originals. Its saved results are in `output/`.

## Tech stack

Python · SQL · dbt · DuckDB · LightGBM · scikit-learn · lifelines · R · React · TypeScript · Three.js · Tailwind CSS · Recharts
