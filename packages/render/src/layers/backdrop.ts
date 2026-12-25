/** Deep blue-black with a slow glow behind the cable and a scatter of faint dust. */
import { oklchToLinear, themeFor, type ThemeConfig, type Vec3 } from "@lifeweave/domain";
import { T, type N } from "../tsl.ts";

/** `tile`: the part of the whole picture being drawn, as x, y, width, height from 0 to 1. Posters are drawn in parts. */
export function backdrop(theme: ThemeConfig, aspect: N, tile: N, day: N): N {
  const { Fn, screenUV, vec2, vec3, mix, smoothstep, exp, dot, fract, sin, floor, length, step } = T;
  const [night, light] = [themeFor(theme, "night"), themeFor(theme, "day")];
  const both = (pick: (t: ThemeConfig) => Vec3) => mix(vec3(...oklchToLinear(pick(night))), vec3(...oklchToLinear(pick(light))), day);
  const c = (k: keyof ThemeConfig["background"]) => both((t) => t.background[k]);
  return Fn(() => {
    const uv = tile.xy.add(screenUV.mul(tile.zw)).toVar();
    const p = vec2(uv.x.sub(0.5).mul(aspect), uv.y.sub(0.5)).toVar();
    const base = mix(c("top"), c("bottom"), smoothstep(0, 1, uv.y));
    const glow = exp(dot(p.mul(vec2(1.5, 0.85)), p.mul(vec2(1.5, 0.85))).mul(-7.5));
    const cell = p.mul(46).toVar();
    const id = floor(cell).toVar();
    const h = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5453)).toVar();
    const at = vec2(fract(h.mul(91.3)), fract(h.mul(47.9))).mul(0.7).add(0.15);
    const star = smoothstep(0.055, 0.0, length(fract(cell).sub(at))).mul(step(0.86, h)).mul(fract(h.mul(17.7)).mul(0.22).add(0.04));
    // At night the glow and the stars add light. By day the stars are ink, a little larger so they still read.
    const dark = base.add(c("glow").mul(glow.mul(0.55))).add(star);
    const speck = smoothstep(0.105, 0.035, length(fract(cell).sub(at))).mul(step(0.86, h)).mul(fract(h.mul(17.7)).mul(0.55).add(0.4));
    const paper = mix(mix(base, c("glow"), glow.mul(0.8)), both((t) => t.stars), speck);
    // A grain finer than the eye can see, so the pale gradient does not break into bands.
    const grain = fract(sin(dot(uv.mul(917.3), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5).mul(0.012);
    return T.vec4(mix(dark, paper.add(grain), day), 1);
  })();
}
