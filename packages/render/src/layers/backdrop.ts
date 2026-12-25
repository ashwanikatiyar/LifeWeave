/** Deep blue-black with a slow glow behind the cable and a scatter of faint dust. */
import { oklchToLinear, type ThemeConfig } from "@lifeweave/domain";
import { T, type N } from "../tsl.ts";

/** `tile`: the part of the whole picture being drawn, as x, y, width, height from 0 to 1. Posters are drawn in parts. */
export function backdrop(theme: ThemeConfig, aspect: N, tile: N): N {
  const { Fn, screenUV, vec2, vec3, mix, smoothstep, exp, dot, fract, sin, floor, length, step } = T;
  const c = (k: keyof ThemeConfig["background"]) => {
    const [r, g, b] = oklchToLinear(theme.background[k]);
    return vec3(r, g, b);
  };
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
    return T.vec4(base.add(c("glow").mul(glow.mul(0.55))).add(star), 1);
  })();
}
