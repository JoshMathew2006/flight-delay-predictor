-- Leakage test. Fails if a feature table has an outcome column, a flight's own actual times,
-- or the tail number. Also fails if either feature table is missing, so it cannot pass by accident.
-- depends_on: {{ ref('early_features') }}, {{ ref('same_day_features') }}
WITH cols AS (
    SELECT table_name, upper(column_name) AS col
    FROM information_schema.columns
    WHERE table_name IN ('early_features', 'same_day_features')
)
SELECT table_name, col FROM cols
WHERE col IN ('DEP_TIME', 'DEP_DELAY_NEW', 'ARR_TIME', 'ARR_DELAY_NEW', 'CANCELLED',
              'CANCELLATION_CODE', 'DIVERTED', 'OUTCOME', 'ACT_DEP_UTC', 'ACT_ARR_UTC',
              'AVAL', 'CNSR', 'TAIL_NUM')
UNION ALL
SELECT 'feature table missing', NULL
WHERE (SELECT count(DISTINCT table_name) FROM cols) < 2
