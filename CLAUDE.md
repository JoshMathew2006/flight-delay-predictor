# Flight Delay Predictor

Forecast whether flights from EWR, JFK, LGA, or PHL leave under 30 minutes late,
leave 30+ minutes late, or are cancelled. Forecasts are made 7 days before and
3 hours before scheduled departure.

## Current state
- Data: BTS on-time data, Jan 2023 to Aug 2026, in data/derived/flights/*.parquet
- Built: flight_network.parquet, adflight.parquet (1,700,525 flights), adtte.parquet
- Done: survival analysis (programs/06, 07). Feature SQL drafted (sql/10_legs.sql only, a reference);
  features are built directly in dbt.
- Plan: docs/project_plan.md. Locked analysis plan: docs/analysis_plan.md

## Layout
- Bronze: BTS monthly parquet files, read as the dbt source `bts.flights`
- Silver: `flight_network` (clean US flights)
- Gold: `adflight`, `adtte`, features
- dbt writes every model to data/derived/*.parquet

## Feature rules
- All times are UTC.
- Early forecast = 7 days ahead. Early features may only use data ending 8 days before
  scheduled departure.
- Same-day features may only use information known 3 hours before scheduled departure.
- Actual times come from DEP_DELAY_NEW and ARR_DELAY_NEW.
- Drop plane links where the previous flight's scheduled arrival is after this flight's
  scheduled departure.
- A flight's own departure time, delay, arrival values, and cancellation code are never predictors.
- Do not use a missing tail number as a predictor.

## Splits
- TRAIN 2023-24, TUNE 2025, TEST 2026.
- Never read TEST without my explicit OK. Never use it for training, tuning, or exploring.
  The final test runs once.
- Never print outcomes broken down by predictors for 2025 or 2026 data.

## Evaluation
- Multiclass Brier score
- 95% bootstrap CIs, resampling calendar dates
- Calibration by risk decile
- Pass = beat the comparison, and observed vs predicted within 3 points in 8 of 10 deciles
  for each outcome

## Habits
- I run dbt build and long commands myself, and paste errors.
- Keep tests minimal.
- docs/analysis_plan.md is locked. Any departure from it gets a deviation log row first
  (no blank lines between rows).
- Keep explanations short and plain. I'm learning, so explain each new file in a few sentences.
- Do not commit or push without asking.

## Session routine
1. Read CLAUDE.md.
2. Do only the next unchecked session in docs/project_plan.md.
3. List the changed files and the command for me to run.
4. Stop.

- At the end of every session, update a "## Status" section at the top of
  docs/project_plan.md: last session done, last dbt build result (pass count, key row
  counts), open issues, and the exact next step. Keep it under 10 lines.
- Check off the session in the Sessions table only after I confirm the build passed.
- End every session reply with a 3-line summary: done / I need to run / next session.
