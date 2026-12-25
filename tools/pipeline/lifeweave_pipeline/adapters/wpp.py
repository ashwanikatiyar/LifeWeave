"""UN World Population Prospects 2024 (via the PPgp/wpp2024 R package)."""
from __future__ import annotations
import functools, warnings
import numpy as np
import rdata
from ..config import RAW


@functools.lru_cache(None)
def _table(name: str):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return rdata.read_rda(str(RAW / f"{name}.rda"))[name]


def life_expectancy() -> dict[int, tuple[np.ndarray, np.ndarray]]:
    t = _table("e01dt")
    return {int(c): (g.year.to_numpy(int), g.e0B.to_numpy(float)) for c, g in t.groupby("country_code")}


@functools.lru_cache(None)
def ages() -> dict[int, dict]:
    """Mid-year people by single age (0-100+) for 1950-2023, in persons. The package stores 31 December."""
    out = {}
    for c, g in _table("popAge1dt").groupby("country_code"):
        g = g.sort_values(["year", "age"])
        years = np.unique(g.year)
        tot = g["pop"].to_numpy(float).reshape(len(years), -1) * 1000
        fem = g["popF"].to_numpy(float).reshape(len(years), -1) * 1000
        out[int(c)] = {"years": years[1:], "total": (tot[1:] + tot[:-1]) / 2, "female": (fem[1:] + fem[:-1]) / 2}
    return out
