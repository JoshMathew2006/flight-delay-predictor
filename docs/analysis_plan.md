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
|---|---|---|---|
| 2026-11-03 | Remove Endeavor Air (`9E`) from the forecast population and predictor network in all periods. | `9E` disappears from BTS reporting after 2024, which would create inconsistent training, testing, and airport-count features. | Flight counts only. No model results or outcomes by airline. |
| 2026-11-03 | Keep one copy of the 8 flights with matching date, airline, tail number, route, and scheduled departure. | These appear to be repeated records. None depart from a study airport. | Flight counts only. No model results or outcomes. |
| 2026-11-03 | Define scheduled time blocks: morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–04:59. Check proportional hazards on a 50,000-flight random sample. | The plan needed exact definitions before the Cox model could run. | Fake test data only. No real survival results. |
| 2026-11-19 | Add an unplanned sensitivity analysis estimating time block hazard ratios separately for 0–15, 15–60, and 60+ minutes after scheduled departure, using training data only. | The proportional hazards check showed the time block effect changes over follow-up. | Yes. The primary Cox results and proportional hazards check had been reviewed. Results are reported as exploratory. |
| 2026-12-03 | Make `FLIGHT_ID` deterministic: when flights tie on departure and arrival time, sort on every remaining column. | Tied flights without a tail number could swap IDs between runs. | No results were seen for this change; the problem was found on fake data. The training survival results had already been reviewed. |
| 2026-12-30 | Same-day airport predictors (origin and previous flight's origin) replace the past-3-hour cancellation rate with the share of flights not departed within 30 minutes of scheduled departure (cancelled, or `DEP_DELAY_NEW >= 30`). Only flights scheduled at least 30 minutes before the cutoff are counted. | BTS does not record when a flight was cancelled, so we cannot tell whether a cancellation was known by the cutoff. Whether a flight had left within 30 minutes is known 30 minutes after its scheduled departure. | No. No feature results exist yet. The training survival results had already been reviewed. |
| 2026-12-30 | Drop a plane's previous-flight link when that flight's scheduled arrival (UTC) is after this flight's scheduled departure. The flight is treated as having no usable link. | The same plane cannot fly both as scheduled. These are likely plane swaps, and BTS shows the plane that actually flew, so the link was probably not known at the cutoff. | No. No feature results exist yet. |
| 2026-12-30 | Route and airline outcome rates use flights scheduled in the 90 days ending 8 days before the flight's scheduled departure (UTC), instead of all flights completed at least 7 days before. | Ending at 8 days leaves a full day for those flights' outcomes to be known by the 7-day forecast. A fixed 90-day window keeps rates recent and the same length for every flight. | No. No feature results exist yet. |
| 2026-12-30 | Recode airport `DJT` to `PBI` in `ORIGIN` and `DEST` in the clean flight network, so Palm Beach International is one airport across the whole period. | Same airport: its IATA code changed from `PBI` to `DJT` in August 2026. Without the recode, route rates for Palm Beach would lose their history. | No. Decided from airport codes, dates and leg counts only. No outcomes were looked at. |
| 2026-12-30 | To find airports missing a time zone, airport codes, flight dates, airlines and leg counts from the TEST period (2026) were inspected. | The dbt build stopped on an airport code (`DJT`) with no time zone, and the code appears only in 2026. | No. No outcome columns were read. |
| 2026-12-30 | The 90-day route and airline rate window uses whole UTC dates: flights scheduled on dates D-98 through D-9, where D is the flight's UTC scheduled departure date. | Daily counts keep the build within memory. Ending at D-9 rather than D-8 means every counted flight is at least 8 full days old. | No. Decided before any feature results were seen. |
| 2026-12-30 | The past-3-hour delay rate (origin and previous flight's origin) is the share of flights not departed within 15 minutes of scheduled departure (cancelled, or `DEP_DELAY_NEW >= 15`). | A delay rate that leaves out cancellations needs to know which waiting flights were cancelled, which is not known at the cutoff. Whether a flight had left within 15 minutes is known 15 minutes after its scheduled departure. | No. No same-day feature results exist yet. |
| 2026-12-30 | The past-3-hour airport window uses whole UTC hours: the three hours ending at the start of the hour that contains the time 30 minutes before the cutoff. The window ends 30 to 89 minutes before the cutoff. | Hourly counts keep the build within memory, and every counted flight is scheduled at least 30 minutes before the cutoff. | No. No same-day feature results exist yet. |
| 2026-12-30 | Baseline details: "airport" is the origin airport; the time block uses the local scheduled departure time and the 2026-11-03 definitions; an airport, airline and time block group with fewer than 100 training flights (or none) uses the origin airport's training rates. The baseline is not calibrated. | The plan did not say which airport, how unseen groups are handled, or whether the comparison is calibrated. Keeping it as the plain training rates makes it a fixed comparison. | No. No model results exist yet. |
| 2026-12-30 | Multiclass Brier score is the sum over the three outcomes of (predicted probability - outcome)^2, averaged over flights (range 0 to 2). | The plan named the metric but not the exact formula. | No. No model results exist yet. |
| 2026-12-30 | Calibration method: multinomial logistic regression (effectively unpenalized) on the log of the model's three predicted probabilities, fit on TUNE (2025). The early model is calibrated on all TUNE flights; the same-day model on TUNE flights with a usable previous-flight link. | The plan said to calibrate on 2025 but not how. This method keeps the three probabilities summing to 1 and has only 12 parameters. | No. No model results exist yet. |
| 2026-12-30 | LightGBM tuning: grid of num_leaves {31, 127} x min_child_samples {100, 1000}; learning rate 0.05, feature and bagging fraction 0.8, seed 2026; up to 3,000 rounds with early stopping after 100 rounds without better TUNE multiclass log loss. The setting with the lowest uncalibrated TUNE Brier score is kept. TUNE is used for early stopping, choosing the setting, and calibration, so TUNE Brier scores are optimistic. | The plan did not specify tuning. A small grid limits overfitting to TUNE. | No. No model results exist yet. |
| 2026-12-30 | The same-day model is trained (TRAIN) and calibrated (TUNE) only on flights with a usable previous-flight link; all other flights get the calibrated early forecast. "That flight's delay" means both the previous flight's departure and arrival delay, each only if known by the cutoff. Count columns (`ROUTE_N_90D`, `AIRLINE_N_90D`, `ORIGIN_N_3H`, `PREV_ORIGIN_N_3H`), `PREV_ORIGIN` and `PREV_DEPARTED_BY_CUTOFF` are not predictors. | The plan sends unlinked flights to the early forecast, so the same-day model only needs linked flights. Every linked flight has a tail number, so plane predictors cannot reveal a missing tail number. The listed columns are not in the plan's predictor list. | No. No model results exist yet. |
| 2026-12-30 | Early-forecast sensitivity analysis: the early predictors plus `FIRST_FLIGHT_OF_DAY` and `TURNAROUND_MIN`. It is trained (TRAIN) and calibrated (TUNE) only on flights with a usable previous-flight link, using the same tuning grid and calibration method as the primary models. Flights without a link get the primary calibrated early forecast. Its TUNE Brier score is reported over all TUNE flights and labeled as a sensitivity analysis. It does not replace the primary early forecast. | The plan names the sensitivity analysis but not how to build it. Both predictors come from the actual tail number, which is missing only for flights that were all cancelled. Training on linked flights keeps a missing tail number from acting as a predictor. | No. No model results had been reviewed. |
| 2026-12-30 | Final test details: calendar date is `FL_DATE`; 2,000 paired bootstrap draws (seed 2026) resample dates with replacement, the same draws for every model and difference, with percentile 95% intervals. "Excludes no improvement" means the upper bound of the difference (model minus comparison) is below 0. Risk deciles rank flights by each outcome's predicted probability into 10 equal-size groups. The pass rule is applied to early vs baseline, same-day vs early, and (labeled sensitivity) early sensitivity vs early; same-day vs baseline is supporting only. Airline or destination codes not seen in TRAIN are treated as missing by LightGBM, as in TUNE. | The plan did not give these details. | No. TEST had not been read. TUNE results had been reviewed. |
| 2026-12-30 | R validation details: R rebuilds the population, outcomes, `AVAL` and `CNSR` from `flight_network.parquet`, not from `adflight` or `adtte`. Flight counts are compared for TRAIN, TUNE and TEST; outcome counts for TRAIN only. Python values come from the saved output CSVs, and TRAIN outcome counts from `adflight.parquet`, because Python printed them without saving. Percentages match if they differ by less than 0.05 points (0.0005 as a proportion); hazard ratios and their 95% limits if they differ by less than 0.0005. The comparison log is `output/r_validation.csv`. | The plan did not say which splits, where the Python values come from, or how "3 decimal places" is checked. Python outcome counts were only ever reported for TRAIN. | Yes. All Python training, TUNE and TEST results had been reviewed. R had not been run. |
| 2026-12-30 | Exploratory additions after the final test. (1) Insights: unadjusted TRAIN outcome rates by airline, airport, scheduled hour, month and day of week; best and worst TRAIN routes (at least 500 flights); gain importance of the frozen early and same-day models; Kaplan-Meier departure curves by time block (TRAIN); and overall outcome rates for TRAIN, TUNE and TEST, for all months and for January to August only. (2) What-if forecast: the frozen, calibrated early model applied to a made-up future flight, using route and airline rates from the last 90 days of data (which are 2026 outcomes), estimated hourly airport volume, and an estimated arrival time. | To describe the data and demonstrate the model. These are not part of the pre-registered analysis and do not change any locked result, model or feature. What-if forecasts have not been evaluated. | Yes. All results, including the final test, had been reviewed. TUNE and TEST outcomes are reported overall only, never by predictor. |

In an exploratory time-window analysis, evening flights had a much lower departure hazard than morning flights in the first 15 minutes after scheduled departure (HR 0.56), a smaller gap at 15–60 minutes (HR 0.89), and a higher hazard after 60 minutes (HR 1.20). Because later windows include only flights still waiting, these estimates describe changing patterns rather than causal effects.
