-- One row per forecast flight from EWR, JFK, LGA, or PHL, with its split and outcome.
SELECT *,
       year(FL_DATE) AS YEAR,
       month(FL_DATE) AS MONTH,
       CASE WHEN year(FL_DATE) <= 2024 THEN 'TRAIN'
            WHEN year(FL_DATE) = 2025 THEN 'TUNE'
            ELSE 'TEST' END AS SPLIT,
       CASE WHEN CANCELLED THEN 'CANCELLED'
            WHEN DEP_DELAY_NEW >= 30 THEN 'LATE_30_PLUS'
            ELSE 'UNDER_30' END AS OUTCOME
FROM {{ ref('flight_network') }}
WHERE ORIGIN IN ('EWR', 'JFK', 'LGA', 'PHL')
  AND (CANCELLED OR DEP_DELAY_NEW IS NOT NULL)
