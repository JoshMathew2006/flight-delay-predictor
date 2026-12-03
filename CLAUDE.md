# Flight Delay Predictor

Forecast whether flights from EWR, JFK, LGA, or PHL leave under 30 minutes late,
leave 30+ minutes late, or are cancelled. Forecasts are made 7 days before and
3 hours before scheduled departure.

## Current state
- Data: BTS on-time data, Jan 2023 to Aug 2026, in data/derived/flights/*.parquet
- Built: flight_network.parquet, adflight.parquet (1,700,525 flights), adtte.parquet
- Done: survival analysis (programs/06, 07). Feature SQL in sql/ is written but has not been run.
- Plan: docs/project_plan.md. Locked analysis plan: docs/analysis_plan.md

## Rules
- docs/analysis_plan.md is locked. Any change to definitions or methods goes in its deviation log first.
- Splits: TRAIN 2023-2024, TUNE 2025, TEST 2026. Never use TEST for training, tuning, or exploring.
  The final test runs once.
- Never print outcomes broken down by predictors for 2025 or 2026 data.
- Predictors may only use information known at the forecast time.
- Do not use a missing tail number as a predictor.
- Keep explanations short and plain. I'm learning, so explain each new file in a few sentences.
- Do not commit or push without asking.
- I run long commands myself and paste errors.