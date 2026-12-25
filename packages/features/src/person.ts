/** Helpers shared by the features about one visitor. */
import { keyAt, windowOf, type HistoryEvent } from "@lifeweave/domain";
import type { HistoryTable } from "@lifeweave/data";
import type { AppState, FeatureContext, Person } from "./contract.ts";

export const FIRST_BIRTH_YEAR = 1900;

export const personRegion = (p: Person, ctx: FeatureContext) => ctx.regions.index(p.country);
export const personWindow = (year: number, ctx: FeatureContext) => windowOf(year, ctx.config.span);

export function worldPopulation(h: HistoryTable, year: number): number {
  const [k, f] = keyAt(h.years, year);
  const n = h.years.length;
  let sum = 0;
  for (let r = 0; r < h.regions; r++) sum += h.population[r * n + k] * (1 - f) + h.population[r * n + k + 1] * f;
  return sum;
}

/** Opens the visitor's own panel and flies to their strand. */
export async function showPerson(ctx: FeatureContext, p: Person, ms = 2600) {
  ctx.store.setState({ person: p, panel: "you", intro: false, selection: null, eventId: null });
  await ctx.cable.flyToStrand(personRegion(p, ctx), personWindow(p.year, ctx), p.year, { yearsPerScreen: 150, tilt: 0 }, ms);
}

/** One event a year at most, picked for a visitor: world events, and those of their own country first. */
export function lifetimeEvents(events: readonly HistoryEvent[], p: Person, last: number): HistoryEvent[] {
  const best = new Map<number, { e: HistoryEvent; s: number }>();
  for (const e of events) {
    const home = e.regions.includes(p.country);
    if (e.start < p.year || e.start > last || !(e.global || home)) continue;
    const s = e.importance + (home ? 2.5 : 0) + (e.category === "war" ? -0.3 : 0);
    const have = best.get(e.start);
    if (!have || s > have.s) best.set(e.start, { e, s });
  }
  return [...best.values()].map((b) => b.e).sort((a, b) => a.start - b.start);
}

export const possessive = (country: string) => (country.endsWith("s") ? `${country}’` : `${country}’s`);

/** "the United States", "the Netherlands", but "India". */
export const inWords = (name: string) => (/^(United |Netherlands|Philippines|Bahamas|Maldives|Gambia|Comoros|Seychelles|Czech Republic|Dominican Republic|Central African|DR Congo|.* Islands$)/.test(name) ? `the ${name}` : name);

export const isPersonShown = (app: AppState) => app.person !== null;
