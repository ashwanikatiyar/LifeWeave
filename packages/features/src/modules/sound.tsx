/** The sound of your strand: a short piece that walks from the visitor's birth to today. */
import { Button } from "@lifeweave/ui";
import { useEffect, useRef } from "react";
import { defineFeature, type FeatureContext, type Person } from "../contract.ts";
import { compose, perform, SECONDS, toWav, type Note } from "../music.ts";
import { personRegion, personWindow } from "../person.ts";
import { useApp } from "../react.tsx";
import { toast } from "../store.ts";

async function notesFor(ctx: FeatureContext, p: Person): Promise<Note[]> {
  const c = await ctx.data.lifeCurve(personRegion(p, ctx), personWindow(p.year, ctx), ["lifeExpectancy", "schooling"]);
  return compose({ years: c.years, alive: c.alive, life: c.metrics.lifeExpectancy, schooling: c.metrics.schooling }, p.year);
}

export const sound = defineFeature<{ year: number | null }>({
  id: "sound",
  title: "The sound of your strand",
  placement: "you",
  initial: { year: null },
  scene(app, own, ctx) {
    if (!app.person || own.year === null) return null;
    return { beads: [{ id: "note", region: personRegion(app.person, ctx), window: personWindow(app.person.year, ctx), year: own.year, colour: [1, 0.95, 0.8], size: 13, label: String(Math.floor(own.year)), rank: -2 }] };
  },
  Panel({ ctx, own, set }) {
    const person = useApp(ctx, (s) => s.person);
    const audio = useRef<{ ctx: AudioContext; raf: number } | null>(null);
    const stop = () => {
      if (!audio.current) return;
      cancelAnimationFrame(audio.current.raf);
      void audio.current.ctx.close();
      audio.current = null;
      set({ year: null });
    };
    const stopRef = useRef(stop);
    stopRef.current = stop;
    useEffect(() => () => stopRef.current(), [person]);
    if (!person) return null;
    const play = async () => {
      const a = new AudioContext(); // made inside the click, as browsers require
      audio.current = { ctx: a, raf: 0 };
      const notes = await notesFor(ctx, person);
      if (audio.current?.ctx !== a) return;
      const t0 = a.currentTime + 0.12;
      perform(a, a.destination, notes, t0);
      const end = notes[notes.length - 1];
      void ctx.cable.flyToStrand(personRegion(person, ctx), personWindow(person.year, ctx), (person.year + end.year) / 2, { yearsPerScreen: Math.max(60, (end.year - person.year) * 1.7) }, 1600);
      let shown = 0;
      const tick = () => {
        if (audio.current?.ctx !== a) return;
        const t = a.currentTime - t0;
        if (t > SECONDS) return stopRef.current();
        const f = Math.min(1, Math.max(0, t / Math.max(0.1, end.at)));
        const year = person.year + (end.year - person.year) * f;
        if (Math.abs(year - shown) > 0.12) set({ year: (shown = year) });
        audio.current.raf = requestAnimationFrame(tick);
      };
      tick();
    };
    const save = ctx.platform.save;
    return (
      <section>
        <h3>The sound of your strand</h3>
        <p className="muted">Twenty seconds from your birth to today. Pitch follows life expectancy, loudness the people alive, brightness their schooling.</p>
        <div className="lw-row" style={{ marginTop: 14 }}>
          <Button icon={own.year === null ? "play" : "pause"} onClick={() => (audio.current ? stop() : void play())}>
            {own.year === null ? "Listen" : "Stop"}
          </Button>
          {save && (
            <Button icon="save" onClick={async () => (await save(await toWav(await notesFor(ctx, person)), `lifeweave-${person.country.toLowerCase()}-${person.year}.wav`)) && toast(ctx.store, "Sound saved")}>
              Save the sound
            </Button>
          )}
        </div>
      </section>
    );
  },
});
