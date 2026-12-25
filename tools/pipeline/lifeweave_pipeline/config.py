"""Loads the shared JSON/YAML configuration. No other module reads config files."""
from __future__ import annotations
import json
from dataclasses import dataclass
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parents[3]
RAW = ROOT / "tools" / "raw"
INTERIM = ROOT / "tools" / "interim"

# Data-quality codes. Shared with weavepack (Go) and @lifeweave/domain (TypeScript).
MEASURED, ESTIMATED, MODELLED, INTERPOLATED, MISSING = 0, 1, 2, 3, 255


@dataclass(frozen=True)
class Config:
    span: dict
    metrics: list[dict]
    pipeline: dict

    @property
    def first(self) -> int:
        return self.span["firstYear"]

    @property
    def last(self) -> int:
        return self.span["lastYear"]

    @property
    def years(self) -> int:
        return self.last - self.first + 1


def load() -> Config:
    metrics = [json.loads(p.read_text()) for p in sorted((ROOT / "config/metrics").glob("*.json"))]
    return Config(
        span=json.loads((ROOT / "config/span.json").read_text()),
        metrics=sorted(metrics, key=lambda m: m["order"]),
        pipeline=yaml.safe_load((ROOT / "config/pipeline.yaml").read_text()),
    )
