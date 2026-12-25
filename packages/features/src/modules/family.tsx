/** Family weave: relatives' strands light up, and a golden thread runs from the oldest to the visitor. */
import { oklchToLinear, themeFor, type PathStop } from "@lifeweave/domain";
import { Button, CountryPicker, Icon, yearProblem, YearField } from "@lifeweave/ui";
import { useState } from "react";
import { FindForm } from "../find-form.tsx";
import { defineFeature, type AppState, type FeatureContext } from "../contract.ts";
import { inWords, personRegion, personWindow } from "../person.ts";
import { useApp } from "../react.tsx";

export const RELATIONS = [
  { id: "mother", name: "Mother", back: 28 }, { id: "father", name: "Father", back: 30 },
  { id: "grandmother", name: "Grandmother", back: 55 }, { id: "grandfather", name: "Grandfather", back: 58 },
  { id: "greatgrandmother", name: "Great-grandmother", back: 82 }, { id: "greatgrandfather", name: "Great-grandfather", back: 86 },
  { id: "child", name: "Child", back: -28 }, { id: "other", name: "Someone else", back: 25 },
] as const;

export interface Relative {
  relation: string;
  year: number;
  country: string;
  /** Stays on this device: never part of a link. */
  name?: string;
}

const EARLIEST = 1800;
const relationName = (id: string) => RELATIONS.find((r) => r.id === id)?.name ?? "Relative";

/** Everyone in birth order, the visitor included. */
export function weave(app: AppState, relatives: readonly Relative[], ctx: FeatureContext): (PathStop & { label: string })[] {
  if (!app.person) return [];
  const all = [...relatives.map((r) => ({ year: r.year, country: r.country, label: r.name || relationName(r.relation) })), { ...app.person, label: "You" }];
  return all.sort((a, b) => a.year - b.year).map((p) => ({ region: ctx.regions.index(p.country), window: personWindow(p.year, ctx), year: p.year, label: `${p.label}, ${p.year}` }));
}

/** Brings the whole weave into view, with the visitor's strand to the front. */
function frame(ctx: FeatureContext, relatives: readonly Relative[], ms: number): Promise<void> {
  const person = ctx.store.getState().person;
  if (!person) return Promise.resolve();
  const years = [...relatives.map((r) => r.year), person.year];
  const [a, b] = [Math.min(...years), Math.max(...years)];
  return ctx.cable.flyToStrand(personRegion(person, ctx), personWindow(person.year, ctx), (a + b) / 2, { yearsPerScreen: Math.max(130, (b - a) * 1.9), tilt: 0 }, ms);
}

export const family = defineFeature<{ relatives: Relative[] }>({
  id: "family",
  title: "Family",
  placement: "dock",
  icon: "family",
  initial: { relatives: [] },
  inShare: true,
  arrive: (ctx, own, ms) => frame(ctx, own.relatives, ms),
  scene(app, own, ctx) {
    const stops = weave(app, own.relatives, ctx);
    if (stops.length < 2) return null;
    return {
      highlights: stops,
      paths: [{ id: "family", kind: "thread", stops, colour: oklchToLinear(themeFor(ctx.config.theme, app.mode).thread), width: 3 }],
      beads: stops.filter((s) => !s.label.startsWith("You,")).map((s, i) => ({ id: `kin${i}`, ...s, colour: [1, 0.82, 0.42], size: 7, rank: 0 })),
    };
  },
  share: {
    key: "family",
    encode: (app, own) => (app.person && own.relatives.length ? own.relatives.flatMap((r) => [r.relation, String(r.year), r.country]) : null),
    decode(t, ctx) {
      const relatives: Relative[] = [];
      for (let i = 0; i + 2 < t.length && relatives.length < 12; i += 3) {
        const year = Number(t[i + 1]);
        if (RELATIONS.some((r) => r.id === t[i]) && year >= EARLIEST && year <= ctx.config.span.lastYear && ctx.regions.index(t[i + 2]) >= 0) relatives.push({ relation: t[i], year, country: t[i + 2] });
      }
      return { own: { relatives }, app: relatives.length ? { panel: "family" } : {} };
    },
  },
  async shareFacts(app, own, ctx) {
    const stops = weave(app, own.relatives, ctx);
    if (stops.length < 2) return [];
    const places = new Set(stops.map((s) => s.region)).size;
    return [{ value: `${stops[stops.length - 1].year - stops[0].year} years`, label: `of my family across ${places === 1 ? "one country" : `${places} countries`}` }];
  },
  Panel({ ctx, own, set }) {
    const person = useApp(ctx, (s) => s.person);
    const max = Number(ctx.options("family").maxRelatives ?? 8);
    const last = ctx.config.span.lastYear;
    const [relation, setRelation] = useState<string>("mother");
    const suggest = (id: string) => String(Math.max(EARLIEST, Math.min(last, (person?.year ?? 1990) - (RELATIONS.find((r) => r.id === id)?.back ?? 25))));
    const [year, setYear] = useState(() => suggest("mother"));
    const [country, setCountry] = useState<string | null>(person?.country ?? null);
    const [name, setName] = useState("");
    const [tried, setTried] = useState(false);
    if (!person)
      return (
        <section>
          <p className="muted" style={{ marginBottom: 14 }}>Start with yourself. Then add the people you come from.</p>
          <FindForm ctx={ctx} action="Start my family weave" onDone={(p) => (ctx.store.setState({ person: p, intro: false }), setCountry(p.country), setYear(String(p.year - 28)), void ctx.cable.flyToStrand(personRegion(p, ctx), personWindow(p.year, ctx), p.year, { yearsPerScreen: 150 }, 1800))} />
        </section>
      );
    const problem = yearProblem(year, EARLIEST, last);
    const add = () => {
      setTried(true);
      if (problem || !country) return;
      const relatives = [...own.relatives, { relation, year: Number(year), country, name: name.trim() || undefined }];
      set({ relatives });
      void frame(ctx, relatives, 1500);
      setTried(false);
      setName("");
      const next = RELATIONS[Math.min(5, RELATIONS.findIndex((r) => r.id === relation) + 1)].id;
      setRelation(next);
      setYear(suggest(next));
    };
    return (
      <>
        <section>
          {own.relatives.length === 0 ? (
            <p className="muted">Add a parent or grandparent. A golden thread will run from their strand to yours, crossing over wherever your family moved country.</p>
          ) : (
            <ul className="lw-list lw-people">
              {[...own.relatives].sort((a, b) => a.year - b.year).map((r) => (
                <li key={`${r.relation}${r.year}${r.country}${r.name ?? ""}`}>
                  <div>
                    {r.name || relationName(r.relation)}
                    <span className="small" style={{ display: "block" }}>
                      Born {r.year} in {inWords(ctx.regions.at(ctx.regions.index(r.country)).name)}
                    </span>
                  </div>
                  <button type="button" className="lw-icon" aria-label={`Remove ${r.name || relationName(r.relation)}`} onClick={() => set({ relatives: own.relatives.filter((x) => x !== r) })}>
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
              <li>
                <div>
                  You
                  <span className="small" style={{ display: "block" }}>
                    Born {person.year} in {inWords(ctx.regions.at(personRegion(person, ctx)).name)}
                  </span>
                </div>
              </li>
            </ul>
          )}
        </section>
        {own.relatives.length < max && (
          <section>
            <h3>Add someone</h3>
            <form style={{ display: "grid", gridTemplateColumns: "1fr 118px", gap: 10 }} onSubmit={(e) => (e.preventDefault(), add())}>
              <label className="lw-field">
                <span>Who</span>
                <select className="lw-input" value={relation} onChange={(e) => (setRelation(e.target.value), setYear(suggest(e.target.value)))}>
                  {RELATIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <YearField value={year} onChange={setYear} min={EARLIEST} max={last} />
              <div style={{ gridColumn: "1 / -1" }}>
                <CountryPicker table={ctx.regions} value={country} onChange={setCountry} label="Where" />
              </div>
              <label className="lw-field" style={{ gridColumn: "1 / -1" }}>
                <span>Name, if you like (stays on this device)</span>
                <input className="lw-input" value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} />
              </label>
              {tried && (problem || !country) && (
                <div className="lw-error" role="alert" style={{ gridColumn: "1 / -1", margin: 0 }}>
                  {problem ?? "Choose a country from the list"}
                </div>
              )}
              <Button main type="submit" style={{ gridColumn: "1 / -1" }}>
                Weave them in
              </Button>
            </form>
          </section>
        )}
        {own.relatives.length > 0 && (
          <section>
            <Button icon="share" onClick={() => ctx.store.setState({ panel: "share" })}>
              Share your weave
            </Button>
          </section>
        )}
      </>
    );
  },
});
