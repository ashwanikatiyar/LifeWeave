/** Events: the card for one, and the beads that thread them along the cable. */
import { formatSpan, type HistoryEvent, type Vec3 } from "@lifeweave/domain";
import { Button } from "@lifeweave/ui";
import { defineFeature, type FeatureContext } from "../contract.ts";
import { useApp } from "../react.tsx";

const LOOK: Record<HistoryEvent["category"], { label: string; colour: Vec3 }> = {
  invention: { label: "Invention", colour: [0.86, 0.12, 85] },
  belief: { label: "Belief", colour: [0.8, 0.11, 305] },
  art: { label: "Art", colour: [0.8, 0.13, 5] },
  science: { label: "Science", colour: [0.86, 0.1, 200] },
  war: { label: "War", colour: [0.68, 0.16, 28] },
  disaster: { label: "Disaster", colour: [0.72, 0.13, 50] },
  "turning-point": { label: "Turning point", colour: [0.95, 0.04, 95] },
};
export const categoryColour = (c: HistoryEvent["category"]) => LOOK[c].colour;
export const categoryLabel = (c: HistoryEvent["category"]) => LOOK[c].label;

export function openEvent(ctx: FeatureContext, id: string) {
  const e = ctx.events.find((x) => x.id === id);
  if (e) ctx.store.setState((s) => ({ eventId: id, panel: "event", own: { ...s.own, event: { from: s.panel === "event" ? (s.own.event as { from: string | null } | undefined)?.from ?? null : s.panel } } }));
}

export const event = defineFeature<{ from: string | null }>({
  id: "event",
  title: "Moment",
  placement: "popup",
  initial: { from: null },
  scene(app, _own, ctx) {
    const e = ctx.events.find((x) => x.id === app.eventId);
    return e ? { regions: e.regions.map((r) => ctx.regions.index(r)) } : null;
  },
  Panel({ ctx, own }) {
    const id = useApp(ctx, (s) => s.eventId);
    const e = ctx.events.find((x) => x.id === id);
    if (!e) return null;
    const go = () => {
      const wide = Math.max(60, ((e.end ?? e.start) - e.start) * 2.6, (2030 - e.start) * 0.22);
      void ctx.cable.flyToStrand(ctx.regions.index(e.regions[0]), null, ((e.end ?? e.start) + e.start) / 2, { yearsPerScreen: wide }, 1600);
    };
    return (
      <section>
        <p className="small">
          {categoryLabel(e.category)}, {formatSpan(e.start, e.end)}
        </p>
        <h3 style={{ fontSize: 26, margin: "4px 0 12px" }}>{e.title}</h3>
        <p>{e.summary}</p>
        <p className="muted">{e.regions.map((r) => ctx.regions.at(ctx.regions.index(r)).name).join(", ")}</p>
        <div className="lw-row" style={{ marginTop: 16 }}>
          <Button onClick={go}>Go there</Button>
          {own.from && <Button icon="back" onClick={() => ctx.store.setState({ panel: own.from, eventId: null })}>Back</Button>}
        </div>
        <p className="small" style={{ marginTop: 18 }}>
          <a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(e.wiki.replace(/ /g, "_"))}`} target="_blank" rel="noreferrer">
            Read more on Wikipedia
          </a>
        </p>
      </section>
    );
  },
});
