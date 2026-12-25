"""Stage 5: split each country's population into 25-year birth generations.

From 1950 the UN's single-year ages place everyone in a birth window directly. Before that the age
structure is modelled: a stable population with the country's own growth rate and a model life table
matched to its life expectancy, joined to a back-projection of the UN's 1950 ages. Shares are
normalised every year, so generations always sum exactly to the sourced population.
"""
from __future__ import annotations
import numpy as np
from .config import MEASURED, MODELLED, Config

AGES = np.arange(101)


class LifeTable:
    """Survival by age for any life expectancy: a relational (Brass logit) model on a Siler standard."""

    def __init__(self, siler: dict):
        a = np.arange(0, 101, dtype=float)
        s = siler
        cum = s["a1"] / s["b1"] * (1 - np.exp(-s["b1"] * a)) + s["a2"] * a + s["a3"] / s["b3"] * (np.exp(s["b3"] * a) - 1)
        std = np.clip(np.exp(-cum), 1e-6, 1 - 1e-6)
        logit = 0.5 * np.log((1 - std) / std)
        alphas = np.linspace(3, -4, 1401)
        tables = 1 / (1 + np.exp(2 * (alphas[:, None] + logit[None, :])))
        tables[:, 0] = 1
        e0 = tables.sum(1) - 0.5
        self._grid = np.arange(15, 91, 0.5)
        pick = np.interp(self._grid, e0, np.arange(len(e0)))
        self._tables = tables[np.round(pick).astype(int)]
        self.e0 = e0[np.round(pick).astype(int)]

    def survival(self, e0: np.ndarray) -> np.ndarray:
        """People-years lived at each single age, shape (years, 101)."""
        i = np.clip((np.asarray(e0) - self._grid[0]) / 0.5, 0, len(self._grid) - 1).round().astype(int)
        l = self._tables[i]
        return np.concatenate([(l[:, :-1] + l[:, 1:]) / 2, l[:, -1:] / 2], axis=1)


def _smooth(x: np.ndarray, sigma: int) -> np.ndarray:
    r = sigma * 3
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    return np.convolve(np.pad(x, r, mode="edge"), k / k.sum(), mode="valid")


def slot_map(years: np.ndarray, width: int, slots: int) -> np.ndarray:
    """Slot of each (year, age) for people born in the earlier and later half of that age, shape (2, Y, 101)."""
    a = years[:, None] - AGES[None, :]
    born = np.stack([a, np.maximum(a - 1, years[:, None] - 100)])
    return np.floor_divide(born, width) % slots


def to_slots(by_age: np.ndarray, slots_of: np.ndarray, slots: int) -> np.ndarray:
    out = np.zeros((slots, by_age.shape[0]))
    rows = np.broadcast_to(np.arange(by_age.shape[0])[:, None], by_age.shape)
    for half in slots_of:
        np.add.at(out, (half, rows), by_age / 2)
    return out


def build(cfg: Config, region: dict, pop: np.ndarray, e0: np.ndarray, un: dict | None, table: LifeTable, slots_of: np.ndarray):
    """Returns (share of population, female share), each (slots, years)."""
    c = cfg.pipeline["cohorts"]
    slots, sig = cfg.span["cohortSlots"], c["structureSmoothingYears"]
    have = np.isfinite(pop) & (pop > 0)
    share = np.zeros((slots, cfg.years))
    female = np.full((slots, cfg.years), np.nan)
    if not have.any():
        return share, female
    first = int(np.argmax(have))
    logp = _smooth(np.log(np.where(have, pop, pop[first])), sig)
    growth = np.clip(np.gradient(logp), -0.03, 0.04)
    known = np.isfinite(e0)
    path = np.full(cfg.years, float(c["assumedLifeExpectancy"]))
    if known.any():
        k0 = int(np.argmax(known))
        path[k0:] = np.interp(np.arange(k0, cfg.years), np.flatnonzero(known), e0[known])
        ramp = np.arange(max(0, k0 - 100), k0)
        path[ramp] = np.linspace(path[0], path[k0], len(ramp), endpoint=False)
    path = _smooth(path, sig)
    lx = table.survival(path)
    ages = lx * np.exp(-growth[:, None] * AGES[None, :])
    ages /= ages.sum(1, keepdims=True)

    if un is not None:
        i50 = c["unFirstYear"] - cfg.first
        base, l50 = un["total"][0] / un["total"][0].sum(), lx[i50]
        for back in range(1, c["unFirstYear"] - c["blendFromYear"]):
            i = i50 - back
            w = 1 - back / (c["unFirstYear"] - c["blendFromYear"])
            w = w * w * (3 - 2 * w)
            est = ages[i].copy()
            upto = 85 - back
            if upto > 0:  # survivors in 1950, un-aged by the model life table
                src = np.arange(upto) + back
                lift = np.minimum(lx[i][:upto] / np.maximum(lx[i][src], 1e-6), 12)
                est[:upto] = base[src] * lift * un["total"][0].sum() / pop[i]
            est /= est.sum()
            ages[i] = ages[i] * (1 - w) + est * w
        n = len(un["years"])
        ages[i50:i50 + n] = un["total"] / un["total"].sum(1, keepdims=True)

    share = to_slots(ages, slots_of, slots)
    share[:, ~have] = 0
    if un is not None:
        sl = slots_of[:, i50:i50 + n]
        f, t = to_slots(un["female"], sl, slots), to_slots(un["total"], sl, slots)
        with np.errstate(invalid="ignore", divide="ignore"):
            female[:, i50:i50 + n] = np.where(t > 0.5, f / t, np.nan)
    return share, female


def quality(cfg: Config, has_un: bool) -> np.ndarray:
    q = np.full(cfg.years, MODELLED, np.uint8)
    if has_un:
        q[cfg.pipeline["cohorts"]["unFirstYear"] - cfg.first:] = MEASURED
    return q
