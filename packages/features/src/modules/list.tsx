/** The cable as a list: the same numbers for screen readers, keyboards, and anyone who prefers a table. */
import { formatValue, formatYear, keyAt } from "@lifeweave/domain";
import { useMemo, useState } from "react";
import { defineFeature } from "../contract.ts";
import { useApp } from "../react.tsx";

const ERAS = [-9999, -4999, -2999, -999, 1, 500, 1000, 1500, 1700, 1800, 1850, 1900, 1925, 1950, 1975, 2000, 2010, 2023];

export const list = defineFeature<{ year: number }>({
  id: "list",
  title: "The cable as a list",
  placement: "popup",
  initial: { year: 2023 },
  Panel({ ctx, own, set }) {
    const id = useApp(ctx, (s) => s.metric);
    const [all, setAll] = useState(false);
    const m = ctx.metrics.get(id);
    const rows = useMemo(() => {
      const h = ctx.history;
      const n = h.years.length;
      const [k, f] = keyAt(h.years, own.year);
      const col = id === "population" ? h.population : h.metrics[id];
      return ctx.regions.list
        .map((r, i) => ({ r, i, v: f < 0.001 ? col[i * n + k] : f > 0.999 ? col[i * n + k + 1] : col[i * n + k] * (1 - f) + col[i * n + k + 1] * f }))
        .filter((x) => Number.isFinite(x.v) && x.v > 0)
        .sort((a, b) => b.v - a.v);
    }, [ctx, id, own.year]);
    const shown = all ? rows : rows.slice(0, 40);
    return (
      <section>
        <div className="lw-row" style={{ marginBottom: 14 }}>
          <label className="lw-field grow">
            <span>Year</span>
            <select className="lw-input" value={own.year} onChange={(e) => set({ year: Number(e.target.value) })}>
              {ERAS.map((y) => (
                <option key={y} value={y}>
                  {formatYear(y, "long")}
                </option>
              ))}
            </select>
          </label>
          <label className="lw-field grow">
            <span>Measurement</span>
            <select className="lw-input" value={id} onChange={(e) => ctx.store.setState({ metric: e.target.value })}>
              {ctx.metrics.all.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="muted">No source has figures for {m.name.toLowerCase()} in {formatYear(own.year, "long")}.</p>
        ) : (
          <table className="lw-table">
            <caption className="sr">
              {m.name} by country in {formatYear(own.year, "long")}
            </caption>
            <thead>
              <tr>
                <th scope="col">Country</th>
                <th scope="col" className="r">{m.name}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ r, i, v }) => (
                <tr key={r.id}>
                  <td>
                    <button type="button" className="lw-link" style={{ color: "inherit", textDecoration: "none" }} onClick={() => (ctx.store.setState({ selection: { region: i, window: null, year: own.year }, panel: "inspector" }), void ctx.cable.flyToStrand(i, null, own.year, { yearsPerScreen: Math.max(120, (2030 - own.year) * 0.4) }, 1500))}>
                      {r.name}
                    </button>
                  </td>
                  <td className="r">{formatValue(m, v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {shown.length < rows.length && (
          <button type="button" className="lw-link" style={{ marginTop: 12 }} onClick={() => setAll(true)}>
            Show all {rows.length} countries
          </button>
        )}
      </section>
    );
  },
});
