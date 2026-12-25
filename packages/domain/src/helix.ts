/**
 * The cable's shape: helices inside helices. This is the single source of truth for positions; the
 * shaders in @lifeweave/render repeat `strandCentre` line for line, and a browser test compares them.
 */
import type { GeometryConfig } from "./config/schema.ts";
import type { Year } from "./time.ts";

export interface ViewState {
  /** Year at the middle of the screen. */
  focus: Year;
  /** Years from the bottom of the screen to the top. */
  yearsPerScreen: number;
  /** Rotation about the time axis, radians. */
  rotation: number;
  /** Tilt towards looking along the cable, radians. */
  tilt: number;
  /** Twist carried over from travelling, one per level, so the coils stay put on the cable as it moves. */
  phase: readonly [number, number, number];
}

export type Level = 0 | 1 | 2;
const LEVELS = ["cable", "rope", "bundle"] as const;

export const yScale = (v: ViewState, g: GeometryConfig) => g.viewHeight / v.yearsPerScreen;

/**
 * Twist is steady per unit of screen, not per year: at one year per screen a fixed rate per year would
 * leave the strands straight, and at 12,000 years it would blur them into noise.
 */
export function twist(level: Level, year: Year, v: ViewState, g: GeometryConfig): number {
  return g.twist[LEVELS[level]] * (year - v.focus) * yScale(v, g) + v.phase[level] + v.rotation;
}

/** Moves through time while keeping every coil fixed to its own year. */
export function travel(v: ViewState, years: number, g: GeometryConfig): ViewState {
  const d = years * yScale(v, g);
  const wrap = (x: number) => x % (Math.PI * 2);
  return {
    ...v,
    focus: v.focus + years,
    phase: [wrap(v.phase[0] + g.twist.cable * d), wrap(v.phase[1] + g.twist.rope * d), wrap(v.phase[2] + g.twist.bundle * d)],
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * World units per unit of stored radius. Zoomed out, one scale holds for all of history, so the cable
 * visibly widens. Zooming in eases to a scale set by the era in view, so early centuries stay legible.
 */
export function radialScale(v: ViewState, cableRadiusAtFocus: number, cableRadiusNow: number, g: GeometryConfig): number {
  const [far, near] = g.radiusZoomYears;
  const t = smooth(Math.log(far), Math.log(near), Math.log(v.yearsPerScreen));
  const wide = Math.log(g.overviewRadius / cableRadiusNow);
  const close = Math.log(g.closeRadius / Math.max(cableRadiusAtFocus, 1e-9));
  return Math.exp(wide + (close - wide) * t);
}

export interface Offsets {
  /** Rope centre in the cable, region centre in its rope, strand centre in its region: x, z each. */
  rope: readonly [number, number];
  region: readonly [number, number];
  strand: readonly [number, number];
}

/** Centre line of a strand at a year, in world units. */
export function strandCentre(o: Offsets, year: Year, v: ViewState, scale: number, g: GeometryConfig): [number, number, number] {
  let x = 0;
  let z = 0;
  const parts = [o.rope, o.region, o.strand];
  for (let i = 0; i < 3; i++) {
    const a = twist(i as Level, year, v, g);
    const c = Math.cos(a);
    const s = Math.sin(a);
    x += (parts[i][0] * c - parts[i][1] * s) * scale;
    z += (parts[i][0] * s + parts[i][1] * c) * scale;
  }
  return [x, (year - v.focus) * yScale(v, g), z];
}

/** Stored radius for a number of people. */
export const radiusFor = (people: number, g: GeometryConfig) => (people > 0 ? (people / 1e9) ** g.gamma : 0);

/** Where a generation sits inside its country, and how thick it is, given its share of the people. */
export function strandInBundle(slot: number, slots: number, share: number, bundle: number, g: GeometryConfig): { x: number; z: number; r: number } {
  const r = bundle * Math.sqrt(Math.max(0, share)) * g.packing.strandFit;
  const d = Math.max(0, bundle - r * g.packing.strandInset) * 0.86;
  const a = (slot * 2 * Math.PI) / slots;
  return { x: Math.cos(a) * d, z: Math.sin(a) * d, r };
}
