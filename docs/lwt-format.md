# The .lwt tile format, version 1

A tile is a gzip stream. All numbers are little-endian.

| Bytes | Content |
|---|---|
| 0–3 | `LWT1` |
| 4–7 | Header length *n*, u32 |
| 8 – 8+n | JSON header, padded with spaces so 8+n is a multiple of 8 |
| 8+n – | Column data; each column starts at its own `offset` from here, on a 4-byte boundary |

## Header

| Key | Meaning |
|---|---|
| `kind` | `tile`, or `overview` for the uneven keyframes file |
| `level`, `index`, `group` | Place in the pyramid |
| `start`, `step`, `samples` | First year, years between samples, samples per row. A tile has 129: the last equals the next tile's first |
| `years` | Overview only: the year of every sample |
| `regions` | Rows, in the order of `manifest.json` |
| `columns` | See below |

## Columns

Values run region by region, then slot by slot, then through time.

| `type` | Decoding |
|---|---|
| `f32` | As stored |
| `u8` | As stored. Quality: 0 measured, 1 estimated, 2 modelled, 3 filled in, 255 no data |
| `u16` | With `predictor: "delta"`, first take the running sum modulo 65,536 along each row of `samples`. 65,535 means no value. Otherwise `lo + q / 65534 × (hi − lo)` using `range`; if `scale` is `log`, take *e* to that power |

| Column | Meaning |
|---|---|
| `population` | People. 0 where no one is recorded |
| `metric:<id>`, `quality:<id>` | One pair per measurement |
| `cohort:share` | Share of the region's people in each generation slot. Only at level 4 and finer |
| `cohort:female` | Share of that generation who are girls and women. Only where the UN has it |
| `quality:cohort` | Quality of the split into generations |

The generation born in years 25*k* to 25*k*+24 sits in slot *k* mod 5. A slot passes to the next generation 125 years on, when the last has died.

Readers must ignore columns they do not know and refuse files whose magic, sizes or counts do not add up.
