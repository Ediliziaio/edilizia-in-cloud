"""Rigenera lo storico locale a partire dal solo archivio pubblico BCE."""
import csv, io, json, zipfile, sys, datetime, decimal
from pathlib import Path

with zipfile.ZipFile(sys.argv[1]) as z:
    f = z.getinfo("eurofxref-hist.csv")
    if f.file_size > 10000000:
        raise ValueError("Dimensione inattesa")
    rows = csv.DictReader(io.TextIOWrapper(z.open(f), encoding="utf-8-sig"))
    result = {}
    for row in rows:
        day = datetime.date.fromisoformat(row["Date"]).isoformat()
        if day in result:
            raise ValueError(day)
        result[day] = {}
        for code in ("CHF","RON","PLN","USD","GBP"):
            rate = row[code]
            if rate == "N/A":
                continue
            if not decimal.Decimal(rate).is_finite() or decimal.Decimal(rate)<=0:
                raise ValueError(day)
            result[day][code] = rate
Path("src/lib/fatturazione/bce.json").write_text(json.dumps(result,separators=(",",":")))
