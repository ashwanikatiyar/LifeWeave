"""Population: HYDE 3.2 to 1799, Gapminder v6 for 1800-1949, UN 2024 from 1950."""
from __future__ import annotations
import numpy as np
import pandas as pd
from ..config import ESTIMATED, MEASURED, RAW
from ..series import Series, astronomical, points
from . import wpp

COLUMN = "Population (historical estimates and future projections)"


def table() -> pd.DataFrame:
    return pd.read_csv(RAW / "owid_population.csv")


def load(regions: list[dict], names: dict[str, str]) -> Series:
    df = table()
    df["iso"] = df.Entity.map(names)
    un = wpp.ages()
    numeric = {r["id"]: r["numeric"] for r in regions}
    out: Series = {}
    for iso, g in df.dropna(subset=["iso"]).groupby("iso"):
        if iso not in numeric:
            continue
        rec = un.get(numeric[iso])
        cut = 1950 if rec else 2022
        g = g[(g.Year < cut) & (g[COLUMN] > 0)]
        years = [astronomical(int(y)) for y in g.Year]
        values, quality = list(g[COLUMN].astype(float)), [ESTIMATED] * len(g)
        if rec:
            years += list(rec["years"])
            values += list(rec["total"].sum(1))
            quality += [MEASURED] * len(rec["years"])
        out[iso] = points(years, values, quality)
    return out


def world_reference() -> dict[int, float]:
    """The sources' own world totals, for the validation checkpoints."""
    w = table().query("Entity == 'World'").set_index("Year")[COLUMN]
    ref = {astronomical(int(y)): float(v) for y, v in w.items() if y < 1950}
    rec = wpp.ages()[900]
    return ref | {int(y): float(v) for y, v in zip(rec["years"], rec["total"].sum(1))}
