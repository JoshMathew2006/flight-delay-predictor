-- Leakage test for same_day_features. Returns one row per broken rule; it should return none.
-- The previous flight must be the same plane, scheduled earlier, and scheduled to land by this
-- flight's departure. Its delays may be filled in only if it had left or landed by the cutoff.
-- Flights with no tail number must get no plane predictors.
WITH s AS (
    SELECT s.*, me.SCHED_DEP_UTC, me.TAIL_NUM, me.OP_UNIQUE_CARRIER AS CARRIER,
           pv.TAIL_NUM AS PV_TAIL, pv.OP_UNIQUE_CARRIER AS PV_CARRIER,
           pv.SCHED_DEP_UTC AS PV_SCHED_DEP, pv.SCHED_ARR_UTC AS PV_SCHED_ARR,
           pv.ACT_DEP_UTC AS PV_ACT_DEP, pv.ACT_ARR_UTC AS PV_ACT_ARR
    FROM {{ ref('same_day_features') }} s
    JOIN {{ ref('legs') }} me ON me.FLIGHT_ID = s.FLIGHT_ID
    LEFT JOIN {{ ref('legs') }} pv ON pv.FLIGHT_ID = s.PREV_FLIGHT_ID
)
SELECT FLIGHT_ID, 'cutoff is not 3 hours before departure' AS PROBLEM FROM s
WHERE SAMEDAY_CUTOFF_UTC <> SCHED_DEP_UTC - 180
UNION ALL
SELECT FLIGHT_ID, 'previous flight is another plane' FROM s
WHERE HAS_PREV_LINK AND (PV_TAIL IS DISTINCT FROM TAIL_NUM OR PV_CARRIER <> CARRIER)
UNION ALL
SELECT FLIGHT_ID, 'previous flight not scheduled to land before departure' FROM s
WHERE HAS_PREV_LINK AND (PV_SCHED_DEP > SCHED_DEP_UTC OR PV_SCHED_ARR > SCHED_DEP_UTC)
UNION ALL
SELECT FLIGHT_ID, 'previous departure used before it happened' FROM s
WHERE (PREV_DEP_DELAY_KNOWN IS NOT NULL OR PREV_DEPARTED_BY_CUTOFF)
  AND NOT coalesce(PV_ACT_DEP <= SAMEDAY_CUTOFF_UTC, false)
UNION ALL
SELECT FLIGHT_ID, 'previous arrival used before it happened' FROM s
WHERE (PREV_ARR_DELAY_KNOWN IS NOT NULL OR PREV_ARRIVED_BY_CUTOFF)
  AND NOT coalesce(PV_ACT_ARR <= SAMEDAY_CUTOFF_UTC, false)
UNION ALL
SELECT FLIGHT_ID, 'plane predictors filled in without a tail number' FROM s
WHERE TAIL_NUM IS NULL
  AND (HAS_PREV_LINK OR EARLIER_FLIGHTS_TODAY IS NOT NULL OR EARLIER_MAX_DEP_DELAY_KNOWN IS NOT NULL)
