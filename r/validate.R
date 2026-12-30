# Independent R validation (analysis plan section 8).
# Recomputes counts, departure percentages, and the Cox hazard ratios from
# flight_network.parquet, then compares them with the Python/dbt values.
# Run from the project root: Rscript r/validate.R
source("r/rebuild.R")
suppressPackageStartupMessages(library(survival))

OUT <- "output"
CHECK_MINUTES <- c(15, 30, 60, 120)
PERCENT_TOL <- 0.05   # percent points = 0.0005 as a proportion (3 decimal places)
RATIO_TOL <- 0.0005   # 3 decimal places

rows <- list()
add_row <- function(check, python, r, type, python_source) {
  diff <- abs(r - python)
  ok <- switch(type,
               count = r == python,
               percent = diff < PERCENT_TOL,
               ratio = diff < RATIO_TOL)
  rows[[length(rows) + 1]] <<- data.frame(
    check = check, python_value = python, r_value = r,
    match = ifelse(ok, "yes", "no"), python_source = python_source
  )
}

flights <- rebuild_population()
train <- flights[flights$SPLIT == "TRAIN", ]

# --- Flights per split (counts only; no outcomes for TUNE or TEST) ---------------------
incidence_py <- read.csv(file.path(OUT, "cumulative_incidence_train.csv"))
tune_py <- read.csv(file.path(OUT, "tune_brier.csv"))
test_py <- read.csv(file.path(OUT, "test_brier.csv"))
split_py <- c(TRAIN = incidence_py$flights[incidence_py$airport == "ALL"],
              TUNE = tune_py$tune_flights[1],
              TEST = test_py$test_flights[1])
for (s in names(split_py)) {
  add_row(paste("flights", s), split_py[[s]], sum(flights$SPLIT == s), "count",
          "cumulative_incidence_train.csv / tune_brier.csv / test_brier.csv")
}
add_row("flights ALL", sum(split_py), nrow(flights), "count", "sum of the three splits")

# --- TRAIN outcome counts ----------------------------------------------------------------
adflight_train <- open_dataset("data/derived/adflight.parquet") |>
  filter(SPLIT == "TRAIN") |>
  count(OUTCOME) |>
  collect()
for (o in c("UNDER_30", "LATE_30_PLUS", "CANCELLED")) {
  add_row(paste("TRAIN outcome", o), adflight_train$n[adflight_train$OUTCOME == o],
          sum(train$OUTCOME == o), "count", "adflight.parquet (dbt)")
}

# --- TRAIN departure percentages by airport ----------------------------------------------
for (a in c(AIRPORTS, "ALL")) {
  d <- if (a == "ALL") train else train[train$ORIGIN == a, ]
  py <- incidence_py[incidence_py$airport == a, ]
  if (a != "ALL") {
    add_row(paste("TRAIN flights", a), py$flights, nrow(d), "count",
            "cumulative_incidence_train.csv")
  }
  for (m in CHECK_MINUTES) {
    r_pct <- 100 * sum(d$CNSR == 0 & d$AVAL - 1 <= m) / nrow(d)
    add_row(sprintf("TRAIN %% departed by %d min, %s", m, a),
            py[[paste0("by_", m, "_min")]], r_pct, "percent",
            "cumulative_incidence_train.csv")
  }
}

# --- TRAIN Cox model: same covariates and reference levels as programs/06 ---------------
train$DEPARTED <- 1L - train$CNSR
train$AIRPORT <- relevel(factor(train$ORIGIN), "EWR")
train$AIRLINE <- relevel(factor(train$OP_UNIQUE_CARRIER), "AA")
train$MONTH_F <- relevel(factor(train$MONTH), "1")
train$DAY_F <- relevel(factor(train$DAY), "Monday")
train$TIME_BLOCK_F <- relevel(factor(train$TIME_BLOCK), "MORNING")

cat("Fitting Cox model on", format(nrow(train), big.mark = ","), "TRAIN flights...\n")
fit <- coxph(Surv(AVAL, DEPARTED) ~ AIRPORT + AIRLINE + MONTH_F + DAY_F + TIME_BLOCK_F,
             data = train, ties = "efron")
ci <- summary(fit)$conf.int

cox_py <- read.csv(file.path(OUT, "cox_results_train.csv"))
for (b in c("EVENING", "AFTERNOON", "NIGHT")) {
  py <- cox_py[cox_py$covariate == paste0("TIME_BLOCK_", b), ]
  r <- ci[paste0("TIME_BLOCK_F", b), ]
  label <- paste0("TRAIN Cox HR ", tolower(b), " vs morning")
  add_row(label, py$hazard_ratio, r[["exp(coef)"]], "ratio", "cox_results_train.csv")
  add_row(paste(label, "lower 95%"), py$lower_95, r[["lower .95"]], "ratio",
          "cox_results_train.csv")
  add_row(paste(label, "upper 95%"), py$upper_95, r[["upper .95"]], "ratio",
          "cox_results_train.csv")
}

# --- Comparison table ----------------------------------------------------------------------
table <- do.call(rbind, rows)
write.csv(table, file.path(OUT, "r_validation.csv"), row.names = FALSE)
print(table[, c("check", "python_value", "r_value", "match")], row.names = FALSE)
cat("\nMatches:", sum(table$match == "yes"), "of", nrow(table), "\n")
cat("Saved", file.path(OUT, "r_validation.csv"), "\n")
