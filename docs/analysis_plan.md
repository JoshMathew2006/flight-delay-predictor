# Flight Disruption Forecast: Analysis Plan
Version: 1.0

Status: Locked
Lock this plan with a tagged Git commit before downloading the remaining data or fitting any model. Record every later change in the deviation log.
## 1. Objective
Estimate the probability that a scheduled US flight will:
1. leave under 30 minutes late
2. leave 30 or more minutes late
3. be cancelled
Forecasts are made at two times:
- **Early forecast:** 7 days before scheduled departure
- **Same-day forecast:** 3 hours before scheduled departure
The results describe predictive associations. They do not prove what caused a delay or cancellation.
## 2. Data
Source: BTS Reporting Carrier On-Time Performance, using monthly CSV files.
Forecast population: all reported flights departing EWR, JFK, LGA, or PHL.
Feature network: all reported US flights in the BTS files. Flights from other airports are used only to build predictors, such as a plane's earlier flights. They are not forecast or evaluated.
Study period: January 2023 through August 2026, or the latest month available when the data is downloaded.
Columns: `FL_DATE`, `OP_UNIQUE_CARRIER`, `TAIL_NUM`, `ORIGIN`, `DEST`, `DISTANCE`, `CRS_DEP_TIME`, `CRS_ARR_TIME`, `DEP_TIME`, `DEP_DELAY_NEW`, `ARR_TIME`, `ARR_DELAY_NEW`, `CANCELLED`, `CANCELLATION_CODE`, `DIVERTED`.
A flight appearing twice with the same date, airline, tail number, origin, destination, and scheduled departure time is reviewed before any row is removed.
## 3. Outcome
Apply these rules in order:
| Priority | Rule | Outcome |
|---|---|---|
| 1 | `CANCELLED = 1` | Cancelled |
| 2 | `DEP_DELAY_NEW >= 30` | 30+ minutes late |
| 3 | `DEP_DELAY_NEW < 30` | Under 30 minutes late |
- A cancelled flight stays cancelled even if it has a departure time or delay value.
- A diverted flight still counts by its departure delay.
- A non-cancelled flight with no delay value is excluded and counted in the data flow table.
## 4. Data split
| Use | Period |
|---|---|
| Train | January 2023 to December 2024 |
| Tune and calibrate | January to December 2025 |
| Final test | January 2026 onward |
The final test is run once, after the code and models are frozen.
Disclosure: August 2026 outcome counts were reviewed during the feasibility check. No model was fitted, and no outcome comparison by predictor was made.
## 5. Survival analysis
BTS does not record when a flight was cancelled. Cancellation therefore cannot have a real event time, and a cause-specific Cox model for cancellation is not used.
Time-to-event dataset:
- Time zero: scheduled departure
- Event: gate departure
- `AVAL`: `DEP_DELAY_NEW + 1` minutes, capped at 1,440
- `CNSR = 0`: departed within 1,440 minutes
- `CNSR = 1`: cancelled, or departed after 1,440 minutes
Cancelled flights stay in the risk set through 1,440 minutes because they can never depart. With no other censoring, this gives the Fine-Gray subdistribution hazard for departure using a standard Cox model.
Analyses, using the training period only:
- Cumulative incidence of departure by airport
- Cox model for departure with airport, airline, month, day of week, and scheduled time block
- Primary reported comparison: evening versus morning departures
- Check of proportional hazards, with any violation reported
## 6. Forecast models
Baseline: outcome rates from the training period by airport, airline, and scheduled time block. Use broader airport rates for groups with fewer than 100 flights.
Model: multiclass LightGBM.
Early forecast predictors:
- Airline, origin, destination, distance
- Scheduled departure and arrival time
- Month and day of week
- Route and airline outcome rates from flights completed at least 7 days before the flight
- Scheduled departures and arrivals at the origin during the same hour
- Federal holiday flag and days to the nearest federal holiday
Same-day forecast predictors add:
- First scheduled flight of the day for that plane
- Scheduled turnaround time from the plane's previous flight
- Whether the previous flight by the same plane had arrived by the 3-hour cutoff
- That flight's delay, only if known by the cutoff
- Number of the plane's earlier flights that day and their largest delay known by the cutoff
- Delay and cancellation rates in the past 3 hours at the origin airport
- Delay and cancellation rates in the past 3 hours at the previous flight's origin airport
Rules:
- All times are converted to UTC before cutoff logic is applied.
- A flight's own departure time, delay, arrival values, cancellation code, and any later information are never predictors.
- `TAIL_NUM` missingness is not a predictor. In August 2026, all 224 study flights without a tail number were cancelled, so it would leak the outcome.
- Flights without a usable previous-flight link use the early forecast in the same-day evaluation.
Early-forecast limitation: a plane's assignment may not be known 7 days ahead. First-flight and turnaround predictors are therefore excluded from the primary early forecast and tested only as a labeled sensitivity analysis.
Exploratory test: after the primary results are complete, add origin and destination weather observations known at the 3-hour cutoff. This cannot replace the primary same-day result.
Known limitation: BTS shows the plane that actually operated the flight. That plane may not have been assigned at the 3-hour cutoff, so same-day results may be somewhat optimistic.
## 7. Evaluation
Primary metric: multiclass Brier score on the final test.
Primary comparisons:
1. Early forecast versus baseline
2. Same-day forecast versus early forecast
Confidence intervals: 95% bootstrap intervals, resampling calendar dates.
Calibration:
- Calibration curves by outcome
- Observed and predicted rates by risk decile
- Probabilities are calibrated on 2025 data only
Supporting metrics:
- One-versus-rest ROC AUC and PR AUC
- Outcome rates in the highest and lowest risk deciles
A forecast is considered reliable if:
- Its Brier score beats the comparison and the 95% interval excludes no improvement
- Observed and predicted rates differ by no more than 3 percentage points in at least 8 of 10 risk deciles for each outcome
## 8. Independent validation
R rebuilds the outcome rules from the shared flight data and reproduces:
- Population and outcome counts
- Cumulative incidence at 15, 30, 60, and 120 minutes
- The primary Cox hazard ratio
- One summary table
Counts must match exactly. Other results must match to 3 decimal places, or the difference must be explained in a comparison log.
## 9. Deviation log
| Date | Change | Reason | Results seen before change? |
| 2026-11-03 | Remove Endeavor Air (`9E`) from the forecast population and predictor network in all periods. | `9E` disappears from BTS reporting after 2024, which would create inconsistent training, testing, and airport-count features. | Flight counts only. No model results or outcomes by airline. |
| 2026-11-03 | Keep one copy of the 8 flights with matching date, airline, tail number, route, and scheduled departure. | These appear to be repeated records. None depart from a study airport. | Flight counts only. No model results or outcomes. |
| 2026-11-03 | Define scheduled time blocks: morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–04:59. Check proportional hazards on a 50,000-flight random sample. | The plan needed exact definitions before the Cox model could run. | Fake test data only. No real survival results. |
| 2026-11-19 | Add an unplanned sensitivity analysis estimating time block hazard ratios separately for 0–15, 15–60, and 60+ minutes after scheduled departure, using training data only. | The proportional hazards check showed the time block effect changes over follow-up. | Yes. The primary Cox results and proportional hazards check had been reviewed. Results are reported as exploratory. |
| 2026-12-03 | Make `FLIGHT_ID` deterministic: when flights tie on departure and arrival time, sort on every remaining column. | Tied flights without a tail number could swap IDs between runs. | No results were seen for this change; the problem was found on fake data. The training survival results had already been reviewed. |
In an exploratory time-window analysis, evening flights had a much lower departure hazard than morning flights in the first 15 minutes after scheduled departure (HR 0.56), a smaller gap at 15–60 minutes (HR 0.89), and a higher hazard after 60 minutes (HR 1.20). Because later windows include only flights still waiting, these estimates describe changing patterns rather than causal effects.
