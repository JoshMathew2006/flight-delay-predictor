"""Download monthly BTS flight files and keep only the study columns as Parquet.
Run from the project root: python programs/02_download_flights.py
Safe to re-run: finished months are skipped."""
import argparse
import os
import tempfile
import urllib.request
import zipfile
from pathlib import Path

import duckdb

START = (2023, 1)
END = (2026, 8)  # Change this if a newer month is available.
BASE_URL = os.environ.get("BTS_BASE_URL", "https://transtats.bts.gov/PREZIP")
FILE_NAME = "On_Time_Reporting_Carrier_On_Time_Performance_1987_present_{year}_{month}.zip"
OUT = Path("data/derived/flights")

COLUMNS = {
    "FL_DATE": "FlightDate",
    "OP_UNIQUE_CARRIER": "IATA_CODE_Reporting_Airline",
    "TAIL_NUM": "Tail_Number",
    "ORIGIN": "Origin",
    "DEST": "Dest",
    "DISTANCE": "Distance",
    "CRS_DEP_TIME": "CRSDepTime",
    "CRS_ARR_TIME": "CRSArrTime",
    "DEP_TIME": "DepTime",
    "DEP_DELAY_NEW": "DepDelayMinutes",
    "ARR_TIME": "ArrTime",
    "ARR_DELAY_NEW": "ArrDelayMinutes",
    "CANCELLED": "Cancelled",
    "CANCELLATION_CODE": "CancellationCode",
    "DIVERTED": "Diverted",
}


def months():
    year, month = START
    while (year, month) <= END:
        yield year, month
        month += 1
        if month == 13:
            year, month = year + 1, 1


def download(url, path):
    request = urllib.request.Request(url, headers={"User-Agent": "flight-delay-predictor"})
    with urllib.request.urlopen(request, timeout=300) as response, open(path, "wb") as out:
        while chunk := response.read(1024 * 1024):
            out.write(chunk)


def extract_csv(zip_path, folder):
    with zipfile.ZipFile(zip_path) as archive:
        names = [n for n in archive.namelist() if n.lower().endswith(".csv")]
        if not names:
            raise ValueError("No CSV found in the zip")
        target = Path(folder) / "month.csv"
        with archive.open(names[0]) as source, open(target, "wb") as out:
            while chunk := source.read(1024 * 1024):
                out.write(chunk)
    return target


def to_parquet(csv, target):
    con = duckdb.connect()
    con.execute(
        f"CREATE VIEW raw AS SELECT * FROM read_csv('{csv.as_posix()}', header=true, "
        "all_varchar=true, null_padding=true)"
    )
    available = {row[0] for row in con.execute("DESCRIBE raw").fetchall()}
    missing = sorted(set(COLUMNS.values()) - available)
    if missing:
        raise ValueError(f"Missing columns: {missing}")
    selected = ", ".join(f'"{old}" AS {new}' for new, old in COLUMNS.items())
    temporary = target.with_suffix(".tmp")
    con.execute(
        f"COPY (SELECT {selected} FROM raw) TO '{temporary.as_posix()}' "
        "(FORMAT PARQUET, COMPRESSION ZSTD)"
    )
    count = con.execute(
        f"SELECT count(*) FROM read_parquet('{temporary.as_posix()}')"
    ).fetchone()[0]
    con.close()
    temporary.replace(target)
    return count


def process_month(year, month):
    target = OUT / f"flights_{year}_{month:02d}.parquet"
    if target.exists():
        print(f"{year}-{month:02d}: already saved")
        return True
    url = f"{BASE_URL}/{FILE_NAME.format(year=year, month=month)}"
    try:
        with tempfile.TemporaryDirectory() as folder:
            zip_path = Path(folder) / "month.zip"
            download(url, zip_path)
            csv = extract_csv(zip_path, folder)
            count = to_parquet(csv, target)
        print(f"{year}-{month:02d}: {count:,} flights")
        return True
    except Exception as error:
        print(f"{year}-{month:02d}: FAILED ({error})")
        return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--test", action="store_true", help="Download one month only")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    selected = [END] if args.test else list(months())
    failed = [m for m in selected if not process_month(*m)]
    print(f"\nFinished {len(selected) - len(failed)} of {len(selected)} months")
    if failed:
        print("Failed:", ", ".join(f"{y}-{m:02d}" for y, m in failed))
        print("Run the script again to retry them.")


if __name__ == "__main__":
    main()
