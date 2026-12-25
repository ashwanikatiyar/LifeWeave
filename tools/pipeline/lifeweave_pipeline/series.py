"""The common shape every adapter returns, and the one interpolation routine they all share."""
from __future__ import annotations
from dataclasses import dataclass
import numpy as np
from .config import ESTIMATED, INTERPOLATED, MISSING, Config


@dataclass
class Points:
    """Sourced values for one region: astronomical years, values, quality codes."""
    years: np.ndarray
    values: np.ndarray
    quality: np.ndarray


Series = dict[str, Points]  # ISO3 -> Points


def astronomical(year: int) -> int:
    """Source files write 10,000 BCE as -10000 and call the turn of the era 0; we use year 0 = 1 BCE."""
    return year + 1 if year <= 0 else year


def points(years, values, quality=ESTIMATED) -> Points:
    y = np.asarray(years, dtype=np.int64)
    v = np.asarray(values, dtype=np.float64)
    q = np.full(len(y), quality, np.uint8) if np.isscalar(quality) else np.asarray(quality, np.uint8)
    order = np.argsort(y, kind="stable")
    y, v, q = y[order], v[order], q[order]
    keep = np.isfinite(v)
    return Points(y[keep], v[keep], q[keep])


def annual(p: Points, cfg: Config, max_gap: int, log: bool) -> tuple[np.ndarray, np.ndarray]:
    """Spreads sourced points over years, filling only gaps up to max_gap and flagging what it filled."""
    out = np.full(cfg.years, np.nan)
    qual = np.full(cfg.years, MISSING, np.uint8)
    inside = (p.years >= cfg.first) & (p.years <= cfg.last)
    y, v, q = p.years[inside] - cfg.first, p.values[inside], p.quality[inside]
    if not len(y):
        return out, qual
    grid = np.arange(cfg.years)
    f = np.log(np.maximum(v, 1e-9)) if log else v
    filled = np.interp(grid, y, f)
    idx = np.searchsorted(y, grid, side="right") - 1
    ok = (idx >= 0) & (grid <= y[-1])
    nxt = np.minimum(idx + 1, len(y) - 1)
    ok &= (y[nxt] - y[np.maximum(idx, 0)]) <= max_gap
    ok[y] = True
    out[ok] = np.exp(filled[ok]) if log else filled[ok]
    qual[ok] = INTERPOLATED
    out[y], qual[y] = v, q
    return out, qual
