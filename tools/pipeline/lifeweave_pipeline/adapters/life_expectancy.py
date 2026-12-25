"""Life expectancy at birth: Riley / Clio Infra before 1950, UN 2024 after."""
from __future__ import annotations
import pandas as pd
from ..config import ESTIMATED, MEASURED, RAW
from ..series import Series, points
from . import wpp


def load(regions: list[dict], names: dict[str, str]) -> Series:
    df = pd.read_csv(RAW / "owid_life_expectancy.csv")
    df["iso"] = df.Entity.map(names)
    early = {iso: g for iso, g in df[df.Year < 1950].dropna(subset=["iso"]).groupby("iso")}
    un = wpp.life_expectancy()
    out: Series = {}
    for r in regions:
        years, values, quality = [], [], []
        if r["id"] in early:
            g = early[r["id"]]
            years += list(g.Year); values += list(g["Life expectancy"]); quality += [ESTIMATED] * len(g)
        if r["numeric"] in un:
            y, v = un[r["numeric"]]
            years += list(y); values += list(v); quality += [MEASURED] * len(y)
        if years:
            out[r["id"]] = points(years, values, quality)
    return out
