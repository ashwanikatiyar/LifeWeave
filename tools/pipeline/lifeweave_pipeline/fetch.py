"""Stage 1: download pinned sources and record their SHA-256 in sources.lock.json."""
from __future__ import annotations
import hashlib, io, json, subprocess, tarfile, tempfile, urllib.parse, urllib.request
from pathlib import Path
from .config import RAW, ROOT, Config

LOCK = ROOT / "tools" / "sources.lock.json"


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _download(url: str, dest: Path) -> None:
    safe = urllib.parse.quote(url, safe=":/%")
    with urllib.request.urlopen(safe, timeout=180) as r:
        dest.write_bytes(r.read())


def _npm(spec: str, dest: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["npm", "pack", spec, "-s", "--pack-destination", tmp], check=True, stdout=subprocess.DEVNULL)
        blob = next(Path(tmp).glob("*.tgz")).read_bytes()
    with tarfile.open(fileobj=io.BytesIO(blob)) as tar:
        dest.write_bytes(tar.extractfile(f"package/{dest.name}").read())


def run(cfg: Config) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    lock = json.loads(LOCK.read_text()) if LOCK.exists() else {}
    for src in cfg.pipeline["sources"].values():
        if "npm" in src:
            jobs = [(src["file"], lambda d, s=src: _npm(s["npm"], d), src["npm"])]
        else:
            urls = src.get("urls") or ({src["file"]: src["url"]} if "url" in src else {})
            jobs = [(f, lambda d, u=u: _download(u, d), u) for f, u in urls.items()]
        for name, get, origin in jobs:
            dest = RAW / name
            if not dest.exists():
                print("fetch", name)
                get(dest)
            sha = _sha(dest)
            if name in lock and lock[name]["sha256"] != sha:
                raise SystemExit(f"{name}: checksum changed upstream. Review it, then delete its entry in {LOCK.name}.")
            lock[name] = {"origin": origin, "licence": src["licence"], "sha256": sha}
    LOCK.write_text(json.dumps(dict(sorted(lock.items())), indent=2) + "\n")
