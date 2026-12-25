"""Mean years of schooling: Lee & Lee to 2010 (Barro-Lee, UNDP after)."""
from __future__ import annotations
import pandas as pd
from ..config import ESTIMATED, MEASURED, RAW
from ..series import Series, points


def load(regions: list[dict], names: dict[str, str]) -> Series:
    df = pd.read_csv(RAW / "owid_schooling.csv")
    df["iso"] = df.Entity.map(names)
    col, keep = df.columns[2], {r["id"] for r in regions}
    return {
        iso: points(g.Year, g[col], [MEASURED if y >= 1950 else ESTIMATED for y in g.Year])
        for iso, g in df.dropna(subset=["iso", col]).groupby("iso") if iso in keep
    }
