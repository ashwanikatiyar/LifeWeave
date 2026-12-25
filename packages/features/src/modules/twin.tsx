/** Time twin: a generation elsewhere, usually long before, that lived like the visitor's. */
import { oklchToLinear, themeFor } from "@lifeweave/domain";
import { Button } from "@lifeweave/ui";
import { useEffect } from "react";
import { defineFeature } from "../contract.ts";
import { inWords, personRegion, personWindow } from "../person.ts";
import { useApp } from "../react.tsx";
import { findTwin, type Twin } from "../twin-search.ts";

interface TwinState {
  forKey: string;
  twin: Twin | null;
  mine: { life: number; schooling: number | null } | null;
  shown: boolean;
}

export const twin = defineFeature<TwinState>({
  id: "twin",
  title: "Time twin",
  placement: "you",
  initial: { forKey: "", twin: null, mine: null, shown: false },
  scene(app, own, ctx) {
    if (!app.person || !own.shown || !own.twin) return null;
    const me = { region: personRegion(app.person, ctx), window: personWindow(app.person.year, ctx), year: app.person.year };
    const them = { region: own.twin.region, window: personWindow(own.twin.year, ctx), year: own.twin.year };
    return {
      highlights: [{ region: them.region, window: them.window }],
      paths: [{ id: "twin", kind: "arc", stops: [them, me].sort((a, b) => a.year - b.year), colour: oklchToLinear(themeFor(ctx.config.theme, app.mode).arc), width: 2.2 }],
      beads: [{ id: "twin", ...them, colour: [0.7, 0.95, 1], size: 8, label: `${ctx.regions.at(them.region).name}, ${them.year}`, rank: -1 }],
    };
  },
  Panel({ ctx, own, set }) {
    const person = useApp(ctx, (s) => s.person);
    const key = person ? `${person.year}${person.country}` : "";
    useEffect(() => {
      if (!person || own.forKey === key) return;
      const region = personRegion(person, ctx);
      void ctx.data.inspect(region, person.year).then((i) => {
        const life = i.figures.lifeExpectancy.value;
        const s = i.figures.schooling.value;
        const mine = Number.isFinite(life) ? { life, schooling: Number.isFinite(s) ? s : null } : null;
        set({ forKey: key, mine, shown: false, twin: mine && findTwin({ region, year: person.year, ...mine }, ctx.history, ctx.regions) });
      });
    }, [ctx, person, key, own.forKey, set]);
    if (!person || own.forKey !== key) return null;
    if (!own.twin || !own.mine)
      return (
        <section>
          <h3>Time twin</h3>
          <p className="muted">There is no close match, or no figure for your country in {person.year}.</p>
        </section>
      );
    const t = own.twin;
    const place = inWords(ctx.regions.at(t.region).name);
    const home = inWords(ctx.regions.at(personRegion(person, ctx)).name);
    return (
      <section>
        <h3>Your time twin</h3>
        <p>
          A child born in {home} in {person.year} could expect to live about as long as one born in {place} in {t.year}: {own.mine.life.toFixed(1)} and {t.life.toFixed(1)} years.
          {own.mine.schooling !== null && t.schooling !== null && ` Adults had spent ${own.mine.schooling.toFixed(1)} and ${t.schooling.toFixed(1)} years in school.`}
        </p>
        <Button
          style={{ marginTop: 14 }}
          onClick={() => {
            const next = !own.shown;
            set({ shown: next });
            const gap = Math.abs(person.year - t.year);
            if (next) void ctx.cable.flyToStrand(personRegion(person, ctx), personWindow(person.year, ctx), (person.year + t.year) / 2, { yearsPerScreen: Math.max(150, gap * 2.1), turn: 0.7 }, 1500);
            else void ctx.cable.flyToStrand(personRegion(person, ctx), personWindow(person.year, ctx), person.year, { yearsPerScreen: 150 }, 1200);
          }}
        >
          {own.shown ? "Back to my strand" : "Show the two strands"}
        </Button>
      </section>
    );
  },
});
