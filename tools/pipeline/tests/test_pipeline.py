"""python -m pytest tools/pipeline (needs no downloads)."""
import numpy as np
import pytest
from lifeweave_pipeline import cohorts, config
from lifeweave_pipeline.series import annual, astronomical, points

cfg = config.load()
table = cohorts.LifeTable(cfg.pipeline["cohorts"]["siler"])


def test_bce_years_become_astronomical():
    assert astronomical(-10000) == -9999 and astronomical(0) == 1 and astronomical(1999) == 1999


def test_life_tables_hit_the_life_expectancy_asked_for():
    for e0 in (22, 35, 50, 65, 80):
        assert table.survival(np.array([e0])).sum() == pytest.approx(e0, abs=1.0)


def test_gaps_longer_than_allowed_stay_empty():
    v, q = annual(points([1900, 1910, 1980], [10.0, 20.0, 50.0]), cfg, max_gap=20, log=False)
    at = lambda y: y - cfg.first
    assert v[at(1905)] == pytest.approx(15) and q[at(1905)] == config.INTERPOLATED
    assert np.isnan(v[at(1950)]) and q[at(1950)] == config.MISSING
    assert v[at(1980)] == 50 and q[at(1980)] == config.ESTIMATED
    assert np.isnan(v[at(1981)])


def test_generations_always_sum_to_everyone_and_swell_then_thin():
    years = np.arange(cfg.first, cfg.last + 1)
    pop = np.linspace(1e5, 2e6, cfg.years)
    slots = cfg.span["cohortSlots"]
    sm = cohorts.slot_map(years, cfg.span["cohortYears"], slots)
    share, _ = cohorts.build(cfg, {}, pop, np.full(cfg.years, np.nan), None, table, sm)
    assert np.abs(share.sum(0) - 1).max() < 1e-9 and share.min() >= 0
    birth = -2000
    life = share[(birth // 25) % slots, birth - cfg.first:birth + 125 - cfg.first]
    peak = int(life.argmax())
    assert 18 <= peak <= 27
    assert (np.diff(life[peak:]) <= 1e-9).all()
    assert life[-1] < 0.001
