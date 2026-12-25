"""Stages 2-6: adapt, map regions, harmonise, synthesise cohorts, write tools/interim for weavepack."""
from __future__ import annotations
import importlib, json
import numpy as np
from . import cohorts, regions as regions_mod
from .adapters import owid_population, wpp
from .config import INTERIM, MISSING, Config
from .series import annual


def run(cfg: Config) -> None:
    INTERIM.mkdir(parents=True, exist_ok=True)
    regions, names = regions_mod.build(set(owid_population.table().Entity))
    R, Y = len(regions), cfg.years
    print(f"{R} regions, {Y} years, {len(cfg.metrics)} measurements")

    values: dict[str, np.ndarray] = {}
    joins = []
    for m in cfg.metrics:
        adapter = importlib.import_module(f".adapters.{cfg.pipeline['adapters'][m['id']]}", __package__)
        series = adapter.load(regions, names)
        v, q = np.full((R, Y), np.nan, np.float32), np.full((R, Y), MISSING, np.uint8)
        for i, r in enumerate(regions):
            if r["id"] in series:
                p = series[r["id"]]
                v[i], q[i] = annual(p, cfg, m["maxGapYears"], m["scale"] == "log")
                if m["id"] == "population" and {1949, 1950} <= set(p.years.tolist()):
                    a, b = (float(p.values[p.years == y][0]) for y in (1949, 1950))
                    if abs(b / a - 1) > cfg.pipeline["validation"]["joinJump"]:
                        joins.append({"region": r["id"], "year": 1950, "jump": round(b / a - 1, 4)})
        values[m["id"]] = v
        v.tofile(INTERIM / f"metric_{m['id']}.f32")
        q.tofile(INTERIM / f"metric_{m['id']}.q8")
        first = np.where(np.isfinite(v).any(0))[0]
        print(f"  {m['id']:<16} {np.isfinite(v).any(1).sum():>4} regions, {first[0] + cfg.first} to {first[-1] + cfg.first}")

    slots, width = cfg.span["cohortSlots"], cfg.span["cohortYears"]
    years = np.arange(cfg.first, cfg.last + 1)
    slots_of = cohorts.slot_map(years, width, slots)
    table = cohorts.LifeTable(cfg.pipeline["cohorts"]["siler"])
    un = wpp.ages()
    share = np.zeros((R, slots, Y), np.float32)
    female = np.full((R, slots, Y), np.nan, np.float32)
    cq = np.zeros((R, Y), np.uint8)
    for i, r in enumerate(regions):
        rec = un.get(r["numeric"])
        share[i], female[i] = cohorts.build(cfg, r, values["population"][i].astype(float), values["lifeExpectancy"][i].astype(float), rec, table, slots_of)
        cq[i] = cohorts.quality(cfg, rec is not None)
    share.tofile(INTERIM / "cohort_share.f32")
    female.tofile(INTERIM / "cohort_female.f32")
    cq.tofile(INTERIM / "cohort_quality.q8")

    ref = owid_population.world_reference()
    (INTERIM / "meta.json").write_text(json.dumps({
        "firstYear": cfg.first, "years": Y, "slots": slots, "regions": regions,
        "metrics": [m["id"] for m in cfg.metrics],
        "worldReference": {str(y): ref[y] for y in cfg.pipeline["validation"]["worldCheckpoints"]},
        "tolerance": cfg.pipeline["tolerance"], "validation": cfg.pipeline["validation"],
        "joins": sorted(joins, key=lambda j: -abs(j["jump"])),
        "sources": {k: {f: s.get(f) for f in ("title", "licence", "page")} for k, s in cfg.pipeline["sources"].items()},
    }, ensure_ascii=False, indent=1))
    print(f"  cohorts done; {len(joins)} population joins jump more than {cfg.pipeline['validation']['joinJump']:.0%}")
