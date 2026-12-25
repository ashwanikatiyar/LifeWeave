"""Stage 3: the region table. One canonical ID per country, plus every alias the sources use."""
from __future__ import annotations
import json
from .config import RAW

# Spellings used by the sources that differ from the canonical country table.
ALIASES = {
    "Bonaire Sint Eustatius and Saba": "BES", "Congo": "COG", "Cote d'Ivoire": "CIV", "Curacao": "CUW",
    "Democratic Republic of Congo": "COD", "Faeroe Islands": "FRO", "Macao": "MAC", "Micronesia (country)": "FSM",
    "Reunion": "REU", "Saint Barthlemy": "BLM", "Saint Helena": "SHN", "Saint Martin (French part)": "MAF",
    "Sao Tome and Principe": "STP", "Sint Maarten (Dutch part)": "SXM", "Timor": "TLS", "Turkey": "TUR",
    "Vatican": "VAT", "Czech Republic": "CZE", "Korea": "KOR", "Macedonia": "MKD", "Swaziland": "SWZ",
}
ROPES = ["africa", "europe", "west-central-asia", "asia", "oceania", "americas"]
WEST_CENTRAL = {"Western Asia", "Central Asia"}


def _rope(c: dict) -> str | None:
    if c["subregion"] in WEST_CENTRAL:
        return "west-central-asia"
    return {"Africa": "africa", "Europe": "europe", "Asia": "asia", "Oceania": "oceania", "Americas": "americas"}.get(c["region"])


def build(present: set[str]) -> tuple[list[dict], dict[str, str]]:
    """Returns the ordered region list (only countries with a population series) and name -> ISO3."""
    countries = json.loads((RAW / "countries.json").read_text())
    by_name = {c["name"]["common"]: c["cca3"] for c in countries} | ALIASES
    codes = {by_name[n] for n in present if n in by_name}
    out = []
    for c in countries:
        rope = _rope(c)
        if c["cca3"] not in codes or rope is None:
            continue
        lat, lon = c["latlng"]
        sub = (c["subregion"] or c["region"]).lower().replace(" ", "-")
        out.append({
            "id": c["cca3"], "path": f"world/{rope}/{sub}/{c['cca3']}", "name": c["name"]["common"], "rope": rope,
            "subregion": c["subregion"], "lat": lat, "lon": lon, "iso2": c["cca2"], "numeric": int(c["ccn3"] or 0),
            "neighbours": c["borders"], "aka": [a for a in c["altSpellings"] if len(a) > 2][:4],
        })
    out.sort(key=lambda r: (ROPES.index(r["rope"]), r["path"]))
    return out, by_name
