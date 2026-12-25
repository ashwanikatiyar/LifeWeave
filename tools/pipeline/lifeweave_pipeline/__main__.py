"""python -m lifeweave_pipeline [fetch|build|all]"""
import sys
from . import build, config, fetch

stage = sys.argv[1] if len(sys.argv) > 1 else "all"
cfg = config.load()
if stage in ("fetch", "all"):
    fetch.run(cfg)
if stage in ("build", "all"):
    build.run(cfg)
