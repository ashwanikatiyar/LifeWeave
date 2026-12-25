/** Poster: the same picture at print size, drawn in tiles. */
import { Button } from "@lifeweave/ui";
import { useState } from "react";
import { drawCard, fileName, toPng } from "../card.ts";
import { defineFeature } from "../contract.ts";
import { useApp } from "../react.tsx";
import { toast } from "../store.ts";

/** A3 at 300 dots per inch; a little smaller where the browser caps canvas size. */
function posterSize() {
  const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  const k = apple ? 0.975 : 1;
  return { width: Math.floor(3508 * k), height: Math.floor(4961 * k) };
}

export const poster = defineFeature({
  id: "poster",
  title: "Poster",
  placement: "share",
  initial: {},
  Panel({ ctx }) {
    const person = useApp(ctx, (s) => s.person);
    const [name, setName] = useState("");
    const [at, setAt] = useState<number | null>(null);
    const save = ctx.platform.save;
    if (!person || !save) return null;
    const make = async () => {
      setAt(0);
      try {
        const blob = await toPng(await drawCard(ctx, ctx.features, posterSize(), { name, progress: setAt }));
        if (await save(blob, fileName(ctx.store.getState(), "poster-a3"))) toast(ctx.store, "Poster saved");
      } catch (e) {
        console.error(e);
        toast(ctx.store, "This device could not draw the poster");
      }
      setAt(null);
    };
    return (
      <section>
        <h3>Print it</h3>
        <p className="muted">An A3 poster at 300 dpi, ready for a print shop.</p>
        <label className="lw-field" style={{ margin: "14px 0 10px" }}>
          <span>Name on the poster, if you like</span>
          <input className="lw-input" value={name} maxLength={32} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        {at === null ? (
          <Button icon="save" onClick={() => void make()}>
            Make the poster
          </Button>
        ) : (
          <div role="progressbar" aria-label="Drawing the poster" aria-valuenow={Math.round(at * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="lw-bar">
              <i style={{ width: `${at * 100}%` }} />
            </div>
            <p className="small" style={{ marginTop: 6 }}>Drawing at full size…</p>
          </div>
        )}
      </section>
    );
  },
});
