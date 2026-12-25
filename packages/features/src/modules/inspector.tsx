/** Inspector: what a tapped strand holds, with the quality of every number. */
import { birthSpan, flag, formatPeople, formatSpan, formatYear } from "@lifeweave/domain";
import type { Inspection } from "@lifeweave/data";
import { Button, Figure, MetricFigure } from "@lifeweave/ui";
import { useEffect, useState } from "react";
import { defineFeature } from "../contract.ts";
import { showPerson } from "../person.ts";
import { useApp } from "../react.tsx";
import { openEvent } from "./event.tsx";

export const inspector = defineFeature({
  id: "inspector",
  title: "Strand",
  placement: "popup",
  initial: {},
  scene(app) {
    const s = app.selection;
    return s && (s.window === null ? { regions: [s.region] } : { highlights: [{ region: s.region, window: s.window }] });
  },
  Panel({ ctx }) {
    const sel = useApp(ctx, (s) => s.selection);
    const [info, setInfo] = useState<Inspection | null>(null);
    useEffect(() => {
      if (!sel) return;
      let live = true;
      void ctx.data.inspect(sel.region, Math.floor(sel.year), sel.window ?? undefined).then((i) => live && setInfo(i));
      return () => void (live = false);
    }, [ctx, sel]);
    if (!sel || !info || info.region !== sel.region) return null;
    const r = ctx.regions.at(sel.region);
    const year = Math.floor(sel.year);
    const c = info.cohort;
    const born = sel.window !== null ? birthSpan(sel.window, ctx.config.span) : null;
    const reach = Math.max(60, ctx.cable.view().yearsPerScreen / 2);
    const known = ctx.metrics.all.filter((m) => Number.isFinite(info.figures[m.id].value));
    const blank = ctx.metrics.all.filter((m) => !known.includes(m)).map((m) => m.name.toLowerCase());
    const near = ctx.events.filter((e) => e.regions.includes(r.id) && Math.abs(e.start - year) <= reach).sort((a, b) => Math.abs(a.start - year) - Math.abs(b.start - year)).slice(0, 3);
    return (
      <>
        <section>
          <p className="muted">
            <span aria-hidden="true">{flag(r.iso2)} </span>
            {r.name}
            {born ? `, people born ${formatSpan(born.start, Math.min(born.end - 1, ctx.config.span.lastYear))}` : ""}
          </p>
          <div className="lw-figures" style={{ marginTop: 16 }}>
            {c && (
              <div style={{ gridColumn: "1 / -1" }}>
                <Figure wide value={formatPeople(c.alive)} label={`of this generation alive in ${formatYear(year)}`} quality={c.quality} />
              </div>
            )}
            {c && Number.isFinite(c.female) && <Figure value={`${(c.female * 100).toFixed(1)}%`} label="girls and women" quality={0} />}
            {known.map((m) => (
              <MetricFigure key={m.id} metric={m} {...info.figures[m.id]} label={m.id === "population" ? `people in all, in ${formatYear(year)}` : m.name} />
            ))}
          </div>
          {blank.length > 0 && <p className="small" style={{ marginTop: 16 }}>No source has {new Intl.ListFormat("en", { type: "disjunction" }).format(blank)} for {r.name} in {formatYear(year)}.</p>}
        </section>
        {near.length > 0 && (
          <section>
            <h3>On this strand around then</h3>
            {near.map((e) => (
              <button key={e.id} type="button" className="lw-pick" onClick={() => openEvent(ctx, e.id)}>
                <strong>{e.title}</strong>
                <span className="small">{formatSpan(e.start, e.end)}</span>
              </button>
            ))}
          </section>
        )}
        <section>
          <div className="lw-row">
            <Button onClick={() => void ctx.cable.flyToStrand(sel.region, sel.window, sel.year, {}, 1000)}>Turn it to face me</Button>
            {year >= 1900 && born && <Button onClick={() => void showPerson(ctx, { year: Math.min(ctx.config.span.lastYear, Math.max(1900, year < born.end ? Math.max(year, born.start) : born.start)), country: r.id })}>This is my generation</Button>}
          </div>
          <p className="small" style={{ marginTop: 14 }}>
            {r.name} here means the people living inside today’s borders, in every year.
          </p>
        </section>
      </>
    );
  },
});
