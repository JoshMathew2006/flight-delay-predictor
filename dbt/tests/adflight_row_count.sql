-- Fails if adflight does not have exactly 1,700,525 flights.
SELECT count(*) AS flights
FROM {{ ref('adflight') }}
HAVING count(*) <> 1700525
