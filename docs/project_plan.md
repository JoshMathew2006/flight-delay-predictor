# Flight Delay Predictor: Project Plan

## Status
- Last session done: 8 (README), 2026-12-31; live site review fixes made after it (count-up numbers, wording, globe fallback, link previews), plus radar logo, matching favicon and nav hover; README live link and screenshot added, unused .streamlit/ removed (2027-01-01); site review fixes: AUC section, clearer labels, Start here links, Flights opens on Jan 26, 2026 (stormy, mixed outcomes), high-risk tag (day-of risk 30%+) and "no plane record" notes, site-wide wording pass (2027-01-02)
- Last dbt build: PASS=5; same_day_features 1,700,525 rows
- Final test (Brier): simple average 0.337, early 0.329 (PASS), same-day 0.271 (beats early, FAIL on calibration)
- Open issues: early model stopped at 22 rounds (noted, not changed); flights without a plane record get no day-of information (airport-only day-of forecast planned)
- Next step: site is live at flight-delay-predictor-sand.vercel.app; nothing required is left; Sessions 9 and 10 are optional

## Goal
For flights leaving EWR, JFK, LGA, or PHL, forecast the chance a flight:
1. leaves under 30 minutes late
2. leaves 30+ minutes late
3. gets cancelled

Two forecasts:
- **Early:** 7 days before departure, using schedule information only
- **Same-day:** 3 hours before departure, adding live conditions such as the plane's previous flight

Purpose: a portfolio project with a practical demo. It shows SQL and dbt, survival analysis,
leakage control, calibrated forecasts, and independent validation in R.

## Architecture
```text
BTS monthly flights (Parquet)
        │
     dbt-duckdb
        ▼
Silver: clean flights, UTC times, 9E removed, duplicates removed
        ▼
Gold: adflight, adtte, features (written to data/derived/*.parquet)
        ▼
Python: survival analysis + LightGBM forecasts ─► R validation
        ▼
Static React site + report
```

Optional later: BigQuery as a cloud dbt target, GitHub Actions monthly refresh, Open-Meteo weather.

## Done
- [x] One-month feasibility check
- [x] Analysis plan locked and tagged (sap-v1.0, sap-v1.1)
- [x] Downloaded Jan 2023 to Aug 2026 (25.7M flights)
- [x] Found and removed the Endeavor (9E) reporting gap
- [x] Built adflight (1,700,525 forecast flights) and adtte
- [x] Survival analysis: evening vs morning HR 0.63, proportional hazards violated
- [x] Time-window sensitivity analysis: HR 0.56, 0.89, 1.20
- [x] Feature SQL drafted (10_legs only); features are built directly in dbt

## Sessions
| # | Session | Result | Status |
|---|---|---|---|
| 1 | dbt setup + clean data | dbt rebuilds flight_network, adflight, adtte with tests; 1,700,525 flights | [x] |
| 2 | Early features | dbt models for UTC legs and 7-day predictors | [x] |
| 3 | Same-day features | dbt models for 3-hour predictors, plus leakage tests | [x] |
| 4 | Models | Baseline, early, and same-day LightGBM trained on TRAIN, calibrated on TUNE; tag models-frozen | [x] |
| 5 | Final test | One-time 2026 test: Brier score, bootstrap CIs, calibration, AUCs | [x] |
| 6 | R validation | R rebuilds counts, departure percentages, and the evening HR; comparison table | [x] |
| 7 | React site | Browse 2026 flights, see early and same-day risk vs what happened | [x] |
| 8 | README + report | Methods, results, limitations, deviations | [x] |
| 9 | BigQuery + GitHub Actions (optional) | Cloud dbt target and monthly refresh | [ ] |
| 10 | Weather (optional) | Open-Meteo weather as an exploratory test | [ ] |

Resume-ready after session 5.

## Evaluation (from the locked plan)
- Primary metric: multiclass Brier score on the 2026 test set
- 95% bootstrap intervals, resampling calendar dates
- Calibration curves and risk deciles
- Pass rule: beat the comparison, and observed vs predicted rates within 3 percentage points
  in at least 8 of 10 risk deciles for each outcome

## Session routine
1. Start with /clear
2. Paste the session prompt
3. Run long commands myself and paste only errors
4. Review with git diff, then commit
5. Check the session off above