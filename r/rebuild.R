# Rebuild the forecast population, outcomes, and time-to-event values from the clean
# flight network (silver), without reading adflight, adtte, or any Python output.
# Used by r/validate.R. Run from the project root.
suppressPackageStartupMessages({
  library(arrow)
  library(dplyr)
})

NETWORK <- "data/derived/flight_network.parquet"
AIRPORTS <- c("EWR", "JFK", "LGA", "PHL")
MAX_MINUTES <- 1440
DAY_NAMES <- c("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")

rebuild_population <- function(path = NETWORK) {
  open_dataset(path) |>
    filter(ORIGIN %in% AIRPORTS) |>
    select(FLIGHT_ID, FL_DATE, OP_UNIQUE_CARRIER, ORIGIN, CRS_DEP_TIME,
           CANCELLED, DEP_DELAY_NEW) |>
    collect() |>
    # Analysis plan section 3: a non-cancelled flight with no delay value is excluded.
    filter(CANCELLED | !is.na(DEP_DELAY_NEW)) |>
    mutate(
      YEAR = as.integer(format(FL_DATE, "%Y")),
      MONTH = as.integer(format(FL_DATE, "%m")),
      SPLIT = case_when(YEAR <= 2024 ~ "TRAIN", YEAR == 2025 ~ "TUNE", TRUE ~ "TEST"),
      # Outcome rules, applied in order.
      OUTCOME = case_when(CANCELLED ~ "CANCELLED",
                          DEP_DELAY_NEW >= 30 ~ "LATE_30_PLUS",
                          TRUE ~ "UNDER_30"),
      # Time to departure: delay + 1 minutes, capped at 1,440; cancelled flights censored at 1,440.
      AVAL = if_else(CANCELLED, MAX_MINUTES, pmin(DEP_DELAY_NEW + 1, MAX_MINUTES)),
      CNSR = as.integer(CANCELLED | (DEP_DELAY_NEW + 1 > MAX_MINUTES)),
      DAY = DAY_NAMES[as.POSIXlt(FL_DATE)$wday + 1],
      # Time blocks from the 2026-11-03 deviation log row (local scheduled departure time).
      HHMM = as.integer(CRS_DEP_TIME),
      TIME_BLOCK = case_when(HHMM >= 500 & HHMM <= 1159 ~ "MORNING",
                             HHMM >= 1200 & HHMM <= 1659 ~ "AFTERNOON",
                             HHMM >= 1700 & HHMM <= 2159 ~ "EVENING",
                             TRUE ~ "NIGHT")
    )
}
