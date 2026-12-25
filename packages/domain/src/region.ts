/** Places. A region's path (world/asia/southern-asia/IND) can grow deeper without changing any type. */
import { z } from "zod";

export const RegionSchema = z.object({
  id: z.string(),
  path: z.string(),
  name: z.string(),
  rope: z.string(),
  subregion: z.string(),
  lat: z.number(),
  lon: z.number(),
  iso2: z.string(),
  neighbours: z.array(z.string()).default([]),
  aka: z.array(z.string()).default([]),
});
export type Region = z.infer<typeof RegionSchema>;

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export class RegionTable {
  readonly ropes: string[];
  /** Rope index of each region. */
  readonly ropeOf: Uint8Array;
  private readonly byId = new Map<string, number>();

  constructor(readonly list: readonly Region[]) {
    this.ropes = [...new Set(list.map((r) => r.rope))];
    this.ropeOf = Uint8Array.from(list, (r) => this.ropes.indexOf(r.rope));
    list.forEach((r, i) => this.byId.set(r.id, i));
  }

  get size() {
    return this.list.length;
  }

  index(id: string): number {
    return this.byId.get(id) ?? -1;
  }

  at(index: number): Region {
    return this.list[index];
  }

  /** Regions below a path prefix: "world/europe" gives all of Europe. */
  under(path: string): number[] {
    return this.list.flatMap((r, i) => (r.path === path || r.path.startsWith(`${path}/`) ? [i] : []));
  }

  search(query: string, limit = 8): Region[] {
    const q = fold(query.trim());
    if (!q) return [];
    const score = (r: Region) => {
      const name = fold(r.name);
      if (name === q || r.id.toLowerCase() === q || r.iso2.toLowerCase() === q) return 0;
      if (name.startsWith(q)) return 1;
      if (name.split(/[\s-]+/).some((w) => w.startsWith(q))) return 2;
      if (r.aka.some((a) => fold(a).startsWith(q))) return 3;
      return name.includes(q) ? 4 : 9;
    };
    return this.list
      .map((r) => ({ r, s: score(r) }))
      .filter((x) => x.s < 9)
      .sort((a, b) => a.s - b.s || a.r.name.localeCompare(b.r.name))
      .slice(0, limit)
      .map((x) => x.r);
  }
}

/** The regional-indicator flag for a two-letter country code. */
export const flag = (iso2: string) => String.fromCodePoint(...[...iso2.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));

const RAD = Math.PI / 180;
/** Great-circle distance in radians. */
export function greatCircle(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const s = Math.sin(((bLat - aLat) * RAD) / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(((bLon - aLon) * RAD) / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}
