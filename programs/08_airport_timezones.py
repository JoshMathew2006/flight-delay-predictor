"""Write the airport time zone lookup used to convert BTS local times to UTC.
BTS gives scheduled times in each airport's local time but no time zone.
Run from the project root: python programs/08_airport_timezones.py"""
import csv
from pathlib import Path

import airportsdata

OUT = Path("dbt/seeds/airport_tz.csv")

# BTS codes that airportsdata does not list. Each one was checked against the flight data.
OVERRIDES = {
    # DJT: Palm Beach International (West Palm Beach, FL) under a new code. In BTS, PBI's last
    # flight is 2026-07-31 and DJT's first is 2026-08-01, with about the same monthly volume.
    # airportsdata 20260905 still lists the airport only as PBI. Same time zone as PBI.
    "DJT": "America/New_York",
}


def main():
    airports = airportsdata.load("IATA")
    zones = {code: a["tz"] for code, a in airports.items() if a["tz"]}
    zones.update(OVERRIDES)
    rows = sorted(zones.items())
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["IATA", "TZ"])
        writer.writerows(rows)
    print(f"Wrote {len(rows):,} airports to {OUT}")


if __name__ == "__main__":
    main()
