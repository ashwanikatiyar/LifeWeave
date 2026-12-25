# Architecture

## The main decisions

**Everything is static.** The packs are immutable, content-hashed files. Share links carry their state in the `#fragment`. There is no server to pay for, scale or keep awake, and nothing personal leaves the browser.

**The pyramid is sparse.** Time is split like map tiles: level 0 covers 16,384 years in one tile and each level halves the span, down to one-year steps. `weavepack` writes a tile only where its detail differs from what its parent would interpolate. Yearly tiles for 5000 BCE would hold nothing new, so they do not exist, and a reader uses the nearest ancestor. The result is 120 tiles and 15 MB instead of the 40–60 MB first estimated, and adding regions or years costs files only where there is information.

**The GPU gets numbers, not meshes.** One window of time (positions, radii, colours) goes up as four small textures. A few instanced shapes are bent into place in the vertex shader. Turning, travelling and zooming change a handful of uniforms; nothing is rebuilt.

**One source for the maths.** `domain/helix.ts` defines where every strand is. The shader repeats it, picking and labels use it directly, and a browser test compares picks with the pixels the GPU drew. `domain/test/vectors.json` holds the same cases for a Swift port.

**The renderer does not know the app.** It takes a view, a measurement and a `SceneSpec` (highlights, paths, beads) and reports taps. It imports no React, so it can be driven by any shell.

**Features are plug-ins.** Each implements `FeatureModule`: state, scene, panel, share token, share facts. The shell walks a registry and never names one. Features reach the 3D view through `CablePort` and the host through `Platform`.

## Where the specification was changed

| Specification | Built | Why |
|---|---|---|
| Golden-angle packing, "no overlaps" | Map positions, then overlap removal | Golden-angle packing only fits circles of equal size, and it ignored geography |
| Fixed twist per year | Fixed twist per screen, coils anchored to their year | A fixed rate is invisible at one year per screen and noise at 12,000 |
| One width scale | True scale zoomed out, era scale zoomed in | Otherwise a close view of any era is a hairline or a wall. The key states the magnification |
| React Three Fiber | Plain Three.js behind `CableEngine` | The renderer had to be one-way and portable |
| ID-buffer picking | Picking on the CPU from the same maths | No extra render pass or GPU read-back; agrees with the ID buffer to within 2 px in tests |
| Quality flags at 2 bits | 1 byte, then gzip | Repeated flags compress to almost nothing |
| Asia's chroma above its own limit | Limit raised to 0.13 | The two values conflicted |
| Amplify, server-rendered link previews | Static export, one preview image | The contest was dropped |

## Night and day

At night, fibres, beads and threads add light. That cannot work on a pale ground, so each shader returns light or ink depending on one uniform, `day`, and a single blend mode serves both. The switch is therefore a smooth fade with no shader rebuilds. Strand colours come from the same mapping with different limits: by day, more means deeper instead of brighter. `themeFor(theme, mode)` lays the `day` block of `theme.json` over the night values.

## A frame

1. `ViewController` applies gestures or a flight to the `ViewState`.
2. `planWindow` decides whether the loaded window still covers the view. If not, the worker assembles a new one: first from whatever is in memory, then again when finer tiles arrive.
3. Uniforms are set; beads and paths are placed on the CPU.
4. Countries, generations, fibres, highlights and overlays are drawn, then bloom.
5. `Governor` watches frame times and steps through the tiers in `budgets.json`.

Drawing stops when nothing moves, so an idle tab uses almost no power.
