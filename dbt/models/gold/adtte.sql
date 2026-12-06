-- Time-to-event data for the survival analysis: minutes until gate departure, capped at 1,440.
{% set max_minutes = 1440 %}
SELECT FLIGHT_ID, FL_DATE, SPLIT, ORIGIN, OP_UNIQUE_CARRIER, MONTH, CRS_DEP_TIME,
       'TTDEP' AS PARAMCD,
       'Time from scheduled to actual gate departure (minutes)' AS PARAM,
       CASE WHEN CANCELLED THEN {{ max_minutes }}
            ELSE least(DEP_DELAY_NEW + 1, {{ max_minutes }}) END AS AVAL,
       CASE WHEN CANCELLED OR DEP_DELAY_NEW + 1 > {{ max_minutes }}
            THEN 1 ELSE 0 END AS CNSR,
       CASE WHEN CANCELLED THEN 'CANCELLED'
            WHEN DEP_DELAY_NEW + 1 > {{ max_minutes }} THEN 'DEPARTED AFTER 1440'
            ELSE 'DEPARTED' END AS EVNTDESC
FROM {{ ref('adflight') }}
