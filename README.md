# Lifeweave

Twelve thousand years of people as one rope. Each strand is a generation: everyone born in one country within 25 years. Turn it, zoom from millennia to a single year, and find your own.

## Run it

You need Node 22+ and pnpm. The data packs are already in `data/packs`.

```bash
pnpm install
pnpm dev              # Next.js app on http://localhost:3000
pnpm dev:standalone   # the same app as a plain Vite page
```

Build static files for any host with `pnpm build`. The site lands in `apps/web/out` (18 MB, no server). Set `NEXT_PUBLIC_SITE_URL` first so share links and previews use your address. Some hosts only serve text files; `tools/build-artifact.sh` shows how to build for those.

To rebuild the data you also need Python 3.11+ and Go 1.24+:

```bash
make setup
make data     # fetch pinned sources, model generations, check, pack
```

## How it fits together

```
config/  content/      every tunable number, every event and journey
        │
tools/pipeline (Python) ──► tools/weavepack (Go) ──► data/packs/v1   static, content-hashed tiles
                                                        │
packages/domain ◄── data ◄── render ◄── features ◄── app ◄── apps/web, apps/standalone
         ▲                    ui ◄──────┘
```

Dependencies point one way, and `node tools/check-architecture.mjs` fails the build if one does not. Read [docs/architecture.md](docs/architecture.md) for the reasons, [docs/extending.md](docs/extending.md) to add things, and [docs/lwt-format.md](docs/lwt-format.md) for the tile format.

## Change it without code

| To change | Edit |
|---|---|
| Colours, glow, background, stars, for night and day | `config/theme.json` |
| Twist, thickness, packing | `config/geometry.json` |
| When detail appears | `config/lod.json` |
| Quality tiers, memory | `config/budgets.json` |
| The time rail | `config/rail.json` |
| Which features are on, and their order | `config/features.json` |
| A measurement's scale, sources, allowed gaps | `config/metrics/*.json` |
| Time range, generation width | `config/span.json`, then `make data` |
| Guided journeys | `config/journeys/*.json` |

Every file is checked against a schema when the app starts. A mistake names the exact key.

## Tests

```bash
pnpm test        # domain, data, renderer logic, features, against the real packs
make check       # all of the above plus Python, Go, types and architecture
pnpm test:e2e    # browser: picking against real pixels, share links, cards, journeys, keyboard
```

## Data

| Measurement | Source | Covers |
|---|---|---|
| Population | HYDE 3.2, Gapminder v6 (through Our World in Data), UN WPP 2024 | 10,000 BCE – 2023 |
| Ages and sex | UN WPP 2024 | 1950 – 2023 |
| Life expectancy | Riley 2005, Clio Infra 2015, UN WPP 2024 | 1543 – 2023 |
| Schooling | Lee & Lee 2016, Barro & Lee 2018, UNDP 2018 | 1870 – 2017 |
| Income per person | Maddison Project 2020 | 1 – 2018 |

Origins, licences and checksums are in `tools/sources.lock.json`. Each value carries a quality flag that the app shows.

## Known limits

- Before 1950, generations are modelled from population totals and life tables. Totals are sourced; the split by age is not.
- Population uses HYDE 3.2, because that is the version Our World in Data publishes on GitHub. HYDE 3.3 needs a new adapter.
- The texts in `content/events` were written with AI assistance and have not been checked one by one against their sources.
- Wars, climate, literacy and historical borders from the specification are not in the packs yet.
