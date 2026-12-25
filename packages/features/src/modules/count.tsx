/** Your place in the count: roughly which human being the visitor is. */
import { useState } from "react";
import { defineFeature } from "../contract.ts";
import { useApp } from "../react.tsx";

/** People ever born by a year. Births between benchmarks are spread at a steadily changing rate. */
export function everBorn(year: number, benchmarks: readonly (readonly [number, number])[]): number {
  const k = Math.max(0, benchmarks.findIndex(([y]) => y > year) - 1);
  const [[y0, n0], [y1, n1]] = [benchmarks[k], benchmarks[k + 1]];
  return n0 + ((n1 - n0) * (year - y0)) / (y1 - y0);
}

export const roundCount = (n: number) => `${(Math.round(n / 1e8) / 10).toFixed(1).replace(/\.0$/, "")} billion`;

export const count = defineFeature({
  id: "count",
  title: "Your place in the count",
  placement: "you",
  initial: {},
  async shareFacts(app, _own, ctx) {
    return app.person ? [{ value: `No. ${roundCount(everBorn(app.person.year, ctx.config.everBorn.benchmarks))}`, label: "my rough place among everyone ever born" }] : [];
  },
  Panel({ ctx }) {
    const person = useApp(ctx, (s) => s.person);
    const [open, setOpen] = useState(false);
    if (!person) return null;
    const { benchmarks, source } = ctx.config.everBorn;
    return (
      <section>
        <h3>Your place in the count</h3>
        <p>
          You are roughly human number <strong style={{ fontWeight: 600, color: "var(--link)" }}>{roundCount(everBorn(person.year, benchmarks))}</strong>.
        </p>
        <button type="button" className="lw-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          How sure is that?
        </button>
        {open && (
          <p className="small">
            Not very. It comes from an estimate of about 117 billion births since the first modern humans. Nearly all of them happened before anyone kept count, so the true figure could be billions away.{" "}
            <a href={source.page} target="_blank" rel="noreferrer">
              Population Reference Bureau
            </a>
          </p>
        )}
      </section>
    );
  },
});
