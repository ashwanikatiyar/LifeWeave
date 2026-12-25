/** Guided journeys: scripted flights with captions. Each is one file in config/journeys. */
import { oklchToLinear, type Journey } from "@lifeweave/domain";
import { Button, Icon } from "@lifeweave/ui";
import { useEffect } from "react";
import { defineFeature, type FeatureContext } from "../contract.ts";
import { useApp } from "../react.tsx";
import { categoryColour } from "./event.tsx";

interface Tour {
  id: string | null;
  step: number;
  paused: boolean;
}

const begin = (ctx: FeatureContext, j: Journey, set: (p: Partial<Tour>) => void) => {
  ctx.store.setState({ playing: true, metric: j.metric, intro: false });
  set({ id: j.id, step: 0, paused: false });
};

export const journeys = defineFeature<Tour>({
  id: "journeys",
  title: "Journeys",
  placement: "dock",
  icon: "journey",
  initial: { id: null, step: 0, paused: false },
  scene(app, own, ctx) {
    const step = app.playing ? ctx.journeys.find((j) => j.id === own.id)?.steps[own.step] : undefined;
    if (!step) return null;
    return {
      regions: step.regions.map((r) => ctx.regions.index(r)),
      beads: step.events.flatMap((id, i) => {
        const e = ctx.events.find((x) => x.id === id);
        return e ? [{ id: `event:${id}`, region: ctx.regions.index(e.regions[0]), year: e.start + 0.5, colour: oklchToLinear(categoryColour(e.category)), size: 7, label: e.title, rank: i }] : [];
      }),
    };
  },
  onLeave: (ctx) => ctx.store.setState({ playing: false }),
  Panel({ ctx, set }) {
    return (
      <section>
        <p className="muted">Five flights through the cable, about a minute each.</p>
        {ctx.journeys.map((j) => (
          <div key={j.id}>
            <button type="button" className="lw-pick" style={{ borderBottom: 0, paddingBottom: 4 }} onClick={() => begin(ctx, j, set)}>
              <strong>{j.title}</strong>
              <span>{j.intro}</span>
              <span className="small">{j.span}</span>
            </button>
            <details className="small" style={{ paddingBottom: 14, borderBottom: "1px solid var(--line)" }}>
              <summary style={{ cursor: "pointer", padding: "4px 0" }}>Read it instead</summary>
              {j.steps.map((s) => (
                <p key={s.caption} style={{ marginTop: 8 }}>{s.caption}</p>
              ))}
            </details>
          </div>
        ))}
      </section>
    );
  },
  Stage({ ctx, own, set }) {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const j = ctx.journeys.find((x) => x.id === own.id);
    const step = j?.steps[own.step];
    const playing = useApp(ctx, (s) => s.playing);
    useEffect(() => {
      if (!step) return;
      void ctx.cable.fly({ focus: step.focus, yearsPerScreen: step.yearsPerScreen, rotation: step.turn, tilt: step.tilt }, own.step === 0 ? 3000 : 4200);
    }, [ctx, step, own.step]);
    useEffect(() => {
      if (!j || !step || own.paused || reduced || !playing) return;
      const t = setTimeout(() => (own.step + 1 < j.steps.length ? set({ step: own.step + 1 }) : set({ paused: true })), step.seconds * 1000);
      return () => clearTimeout(t);
    }, [j, step, own.step, own.paused, reduced, playing, set]);
    if (!j || !step) return null;
    const last = own.step === j.steps.length - 1;
    const end = () => (set({ id: null }), ctx.store.setState({ playing: false }));
    return (
      <div className="lw-caption" role="region" aria-label={`Journey: ${j.title}`}>
        <p aria-live="polite">{step.caption}</p>
        <div className="lw-row">
          <button type="button" className="lw-icon" aria-label="Previous" disabled={own.step === 0} style={{ opacity: own.step ? 1 : 0.3 }} onClick={() => set({ step: own.step - 1 })}>
            <Icon name="back" />
          </button>
          {!reduced && !last && (
            <button type="button" className="lw-icon" aria-label={own.paused ? "Play" : "Pause"} onClick={() => set({ paused: !own.paused })}>
              <Icon name={own.paused ? "play" : "pause"} />
            </button>
          )}
          {!last && (
            <button type="button" className="lw-icon" aria-label="Next" onClick={() => set({ step: own.step + 1 })}>
              <Icon name="next" />
            </button>
          )}
          <span className="small grow">
            {j.title}, {own.step + 1} of {j.steps.length}
          </span>
          <Button onClick={end}>{last ? "Finish" : "End journey"}</Button>
        </div>
      </div>
    );
  },
});
