/**
 * The time rail: a year for every point on one short strip. An even scale would squeeze the last century into
 * a pixel or two, so the strip follows how long ago a year was, on a log scale. 0 is the first year, 1 the last.
 */
import type { RailConfig, SpanConfig } from "./config/schema.ts";
import type { Year } from "./time.ts";

export class RailScale {
  private readonly full: number;
  constructor(private readonly span: Pick<SpanConfig, "firstYear" | "lastYear">, private readonly rail: RailConfig) {
    this.full = Math.log1p((span.lastYear - span.firstYear) / rail.recentYears);
  }

  at(year: Year): number {
    const y = Math.min(this.span.lastYear, Math.max(this.span.firstYear, year));
    return 1 - Math.log1p((this.span.lastYear - y) / this.rail.recentYears) / this.full;
  }

  year(at: number): Year {
    const s = Math.min(1, Math.max(0, at));
    return this.span.lastYear - Math.expm1((1 - s) * this.full) * this.rail.recentYears;
  }

  /** A zoom that suits an age: the same length of rail always moves the cable by the same share of the screen. */
  zoom(year: Year): number {
    return (this.span.lastYear - Math.min(this.span.lastYear, year) + this.rail.recentYears) * this.full * this.rail.screenShare;
  }

  /** How much slower the thumb moves when the pointer has slid away from the rail, for finer control. */
  speed(awayPx: number): number {
    return this.rail.fine.reduce((s, f) => (awayPx > f.beyondPx ? f.speed : s), 1);
  }
}
