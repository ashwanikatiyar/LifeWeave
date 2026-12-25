/** Find your generation: the visitor's own strand, and the world it began in. */
import { birthSpan, formatPeople, formatYear } from "@lifeweave/domain";
import { Button, Figure, MetricFigure, Quality } from "@lifeweave/ui";
import { useEffect, useState } from "react";
import type { Inspection } from "@lifeweave/data";
import { defineFeature } from "../contract.ts";
import { inWords, personRegion, personWindow, possessive, showPerson, worldPopulation } from "../person.ts";
import { useApp } from "../react.tsx";
import { FindForm } from "../find-form.tsx";

export const generation = defineFeature<{ editing: boolean }>({
  id: "generation",
  title: "Your generation",
  placement: "you",
  initial: { editing: false },
  inShare: true,
  scene(app, _own, ctx) {
    if (!app.person) return null;
    const region = personRegion(app.person, ctx);
    const window = personWindow(app.person.year, ctx);
    return {
      highlights: [{ region, window }],
      beads: [{ id: "you", region, window, year: app.person.year, colour: [1, 0.86, 0.5], size: 8, label: `You, ${app.person.year}`, rank: -1 }],
    };
  },
  share: {
    key: "me",
    encode: (app) => (app.person ? [String(app.person.year), app.person.country] : null),
    decode(t, ctx) {
      const year = Number(t[0]);
      if (!(year >= 1900 && year <= ctx.config.span.lastYear) || ctx.regions.index(t[1]) < 0) return null;
      return { app: { person: { year, country: t[1] }, panel: "you", intro: false } };
    },
  },
  async shareFacts(app, _own, ctx) {
    if (!app.person) return [];
    const p = app.person;
    const i = await ctx.data.inspect(personRegion(p, ctx), p.year, personWindow(p.year, ctx));
    const life = i.figures.lifeExpectancy;
    return [
      { value: formatPeople(i.cohort!.peak), label: `people in my generation in ${inWords(ctx.regions.at(i.region).name)}` },
      ...(Number.isFinite(life.value) ? [{ value: `${life.value.toFixed(1)} years`, label: "life expectancy the year I was born" }] : []),
    ];
  },
  Panel({ ctx, own, set }) {
    const person = useApp(ctx, (s) => s.person);
    const [info, setInfo] = useState<Inspection | null>(null);
    useEffect(() => {
      if (!person) return;
      let live = true;
      void ctx.data.inspect(personRegion(person, ctx), person.year, personWindow(person.year, ctx)).then((i) => live && setInfo(i));
      return () => void (live = false);
    }, [ctx, person]);
    if (!person || own.editing)
      return (
        <section>
          {!person && <p className="muted" style={{ marginBottom: 14 }}>Your year and country stay in this browser and in links you choose to share.</p>}
          <FindForm ctx={ctx} onDone={(p) => (set({ editing: false }), void showPerson(ctx, p, 1800))} />
        </section>
      );
    const region = ctx.regions.at(personRegion(person, ctx));
    const span = birthSpan(personWindow(person.year, ctx), ctx.config.span);
    const c = info?.cohort;
    return (
      <section>
        <p className="muted">
          Your strand is everyone born in {inWords(region.name)} from {formatYear(span.start)} to {formatYear(Math.min(span.end - 1, ctx.config.span.lastYear))}.
        </p>
        {info && c && (
          <>
            <div className="lw-figures" style={{ marginTop: 18 }}>
              <div style={{ gridColumn: "1 / -1" }}>
                <Figure wide value={formatPeople(c.peak)} label={`people in your generation at its largest, in ${c.peakYear}`} quality={c.quality} />
              </div>
              <Figure value={formatPeople(worldPopulation(ctx.history, person.year))} label={`people on Earth in ${person.year}`} quality={person.year >= 1950 ? 0 : 1} />
              <MetricFigure metric={ctx.metrics.get("lifeExpectancy")} {...info.figures.lifeExpectancy} label={`${possessive(region.name)} life expectancy in ${person.year}`} />
              <MetricFigure metric={ctx.metrics.get("schooling")} {...info.figures.schooling} label={`average adult schooling in ${person.year}`} />
              {Number.isFinite(c.female) && <Figure value={`${(c.female * 100).toFixed(1)}%`} label={`of your generation were girls and women in ${person.year}`} quality={0} />}
            </div>
            <div className="lw-row" style={{ marginTop: 18 }}>
              <Button onClick={() => set({ editing: true })}>Change year or country</Button>
            </div>
          </>
        )}
        {!info && <Quality code={255} />}
      </section>
    );
  },
});
