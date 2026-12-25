/** Your lifetime on the cable: what the world did at each age, as beads along the visitor's strand. */
import { oklchToLinear } from "@lifeweave/domain";
import { Button } from "@lifeweave/ui";
import { defineFeature } from "../contract.ts";
import { lifetimeEvents, personRegion, personWindow } from "../person.ts";
import { useApp } from "../react.tsx";
import { categoryColour, openEvent } from "./event.tsx";

export const lifetime = defineFeature<{ all: boolean }>({
  id: "lifetime",
  title: "Your lifetime",
  placement: "you",
  initial: { all: false },
  scene(app, _own, ctx) {
    if (!app.person) return null;
    const region = personRegion(app.person, ctx);
    const window = personWindow(app.person.year, ctx);
    return {
      beads: lifetimeEvents(ctx.events, app.person, ctx.config.span.lastYear).filter((e) => e.start > app.person!.year)
        .map((e) => ({ id: `event:${e.id}`, region, window, year: e.start + 0.5, colour: oklchToLinear(categoryColour(e.category)), size: 3 + e.importance * 0.7, label: e.title, rank: 6 - e.importance })),
    };
  },
  Panel({ ctx, own, set }) {
    const person = useApp(ctx, (s) => s.person);
    if (!person) return null;
    const events = lifetimeEvents(ctx.events, person, ctx.config.span.lastYear);
    if (!events.length) return null;
    const shown = own.all ? events : [...events].sort((a, b) => b.importance - a.importance).slice(0, 8).sort((a, b) => a.start - b.start);
    return (
      <section>
        <h3>Your lifetime on the cable</h3>
        <ul className="lw-list lw-life">
          {shown.map((e) => {
            const age = e.start - person.year;
            return (
              <li key={e.id}>
                <span className="age">{age === 0 ? "Born" : `Age ${age}`}</span>
                <button type="button" className="what" onClick={() => openEvent(ctx, e.id)}>
                  {e.title}
                  <span className="small" style={{ display: "block" }}>{e.start}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {events.length > shown.length && (
          <Button style={{ marginTop: 14 }} onClick={() => set({ all: true })}>
            Show all {events.length} moments
          </Button>
        )}
      </section>
    );
  },
});
