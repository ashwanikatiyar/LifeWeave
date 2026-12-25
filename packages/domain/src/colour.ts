/**
 * Colour. Place sets the hue, the measurement moves lightness and chroma, and all blending happens
 * in OKLab so transitions never turn muddy.
 */
import type { ThemeConfig } from "./config/schema.ts";
import { greatCircle, type Region } from "./region.ts";

export type Vec3 = [number, number, number];

export const oklchToOklab = ([l, c, h]: Vec3): Vec3 => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
export const oklabToOklch = ([l, a, b]: Vec3): Vec3 => [l, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];

export function oklabToLinear([L, a, b]: Vec3): Vec3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function linearToOklab([r, g, b]: Vec3): Vec3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
export const oklchToLinear = (c: Vec3): Vec3 => oklabToLinear(oklchToOklab(c)).map((v) => Math.min(1, Math.max(0, v))) as Vec3;
export const oklchToCss = (c: Vec3): string => `rgb(${oklchToLinear(c).map((v) => Math.round(encode(v) * 255)).join(" ")})`;

export const oklabDistance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A region's own colour: a blend of the anchors near it, so borders between continents fade. */
export function regionColour(region: Pick<Region, "lat" | "lon" | "rope">, theme: ThemeConfig): Vec3 {
  let sum = 0;
  const lab: Vec3 = [0, 0, 0];
  for (const [id, a] of Object.entries(theme.anchors)) {
    const d = greatCircle(region.lat, region.lon, a.lat, a.lon) + 0.08;
    const w = d ** -theme.anchorSharpness * (id === region.rope ? theme.homeWeight : 1);
    const c = oklchToOklab(a.oklch);
    sum += w;
    for (let k = 0; k < 3; k++) lab[k] += c[k] * w;
  }
  const [l, c, h] = oklabToOklch(lab.map((v) => v / sum) as Vec3);
  return [l, Math.max(c, 0.07), h];
}

export interface ColourMapping {
  /** OKLCH for a region (its own OKLCH colour) at measurement position t (0..1, NaN = no value). */
  oklch(base: Vec3, t: number, certain: boolean): Vec3;
}

export class PlaceAndMeasure implements ColourMapping {
  constructor(private readonly theme: ThemeConfig) {}

  oklch(base: Vec3, t: number, certain: boolean): Vec3 {
    const th = this.theme;
    if (!Number.isFinite(t)) return th.noValue;
    const [l0, l1] = th.lightness;
    const [c0, c1] = th.chroma;
    const mid = 1 - Math.abs(t - 0.55) * 0.9; // most colourful in the middle, so bright ends stay luminous
    let c = Math.min(c0 + (c1 - c0) * mid * (0.72 + base[1] * 2.4), th.maxChroma);
    if (!certain) c *= 1 - th.estimatedChromaLoss * 0.5;
    return [l0 + (l1 - l0) * t, c, base[2] + (t - 0.5) * 2 * th.hueNudge];
  }
}
