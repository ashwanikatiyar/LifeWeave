"""GDP per person: Maddison Project Database 2020, 1 CE - 2018."""
from __future__ import annotations
import pandas as pd
from ..config import ESTIMATED, MEASURED, RAW
from ..series import Series, points


def load(regions: list[dict], names: dict[str, str]) -> Series:
    df = pd.read_csv(RAW / "owid_maddison.csv")
    df["iso"] = df.Entity.map(names)
    col, keep = "GDP per capita", {r["id"] for r in regions}
    return {
        iso: points(g.Year, g[col], [MEASURED if y >= 1950 else ESTIMATED for y in g.Year])
        for iso, g in df.dropna(subset=["iso", col]).groupby("iso") if iso in keep
    }
