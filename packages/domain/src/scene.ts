/** What features ask the renderer to draw. Plain data: features never touch the 3D engine. */
import type { CohortId } from "./cohort.ts";
import type { Vec3 } from "./colour.ts";
import type { Year } from "./time.ts";

export interface PathStop extends CohortId {
  year: Year;
}

export interface ScenePath {
  id: string;
  /** thread runs along each strand and crosses between them; arc bows out through space. */
  kind: "thread" | "arc";
  stops: PathStop[];
  colour: Vec3;
  width: number;
}

export interface SceneBead {
  id: string;
  region: number;
  year: Year;
  /** Set to sit on one generation's strand instead of the country as a whole. */
  window?: number;
  colour: Vec3;
  size: number;
  label?: string;
  /** Lower ranks win when labels compete for space. */
  rank: number;
}

export interface SceneSpec {
  highlights: CohortId[];
  /** Highlight whole countries, every generation. */
  regions: number[];
  paths: ScenePath[];
  beads: SceneBead[];
}

export const emptyScene = (): SceneSpec => ({ highlights: [], regions: [], paths: [], beads: [] });

export function mergeScenes(specs: Iterable<Partial<SceneSpec> | null | undefined>): SceneSpec {
  const out = emptyScene();
  for (const s of specs) {
    if (!s) continue;
    if (s.highlights) out.highlights.push(...s.highlights);
    if (s.regions) out.regions.push(...s.regions);
    if (s.paths) out.paths.push(...s.paths);
    if (s.beads) out.beads.push(...s.beads);
  }
  return out;
}
