/** Share card and link. The link holds everything; nothing is stored anywhere. */
import { Button } from "@lifeweave/ui";
import { useEffect, useState } from "react";
import { drawCard, fileName, toPng } from "../card.ts";
import { defineFeature } from "../contract.ts";
import { FindForm } from "../find-form.tsx";
import { personRegion, personWindow } from "../person.ts";
import { useApp } from "../react.tsx";
import { fragmentFor } from "../share-state.ts";
import { toast } from "../store.ts";

export const share = defineFeature({
  id: "share",
  title: "Share",
  placement: "share",
  initial: {},
  Panel({ ctx }) {
    const person = useApp(ctx, (s) => s.person);
    const mode = useApp(ctx, (s) => s.mode);
    const [pic, setPic] = useState<{ url: string; blob: Blob } | null>(null);
    const [error, setError] = useState(false);
    useEffect(() => {
      if (!person) return;
      let url: string | null = null;
      let live = true;
      setError(false);
      // Let the panel open and the strands light up first.
      const wait = setTimeout(async () => {
        try {
          const blob = await toPng(await drawCard(ctx, ctx.features, { width: 1080, height: 1350 }));
          if (live) setPic({ blob, url: (url = URL.createObjectURL(blob)) });
        } catch (e) {
          console.error(e);
          if (live) setError(true);
        }
      }, 120);
      return () => {
        live = false;
        clearTimeout(wait);
        if (url) URL.revokeObjectURL(url);
      };
    }, [ctx, person, mode]); // the card matches the mode it is made in
    if (!person)
      return (
        <section>
          <p className="muted" style={{ marginBottom: 14 }}>Find your own strand first, then share it.</p>
          <FindForm ctx={ctx} onDone={(p) => (ctx.store.setState({ person: p, intro: false }), void ctx.cable.flyToStrand(ctx.regions.index(p.country), personWindow(p.year, ctx), p.year, { yearsPerScreen: 150 }, 1600))} />
        </section>
      );
    const app = ctx.store.getState();
    const link = ctx.platform.link(fragmentFor(ctx, app));
    const { save, share: send } = ctx.platform;
    return (
      <section>
        {pic ? <img className="lw-preview" src={pic.url} width={1080} height={1350} style={{ height: "auto" }} alt={`Your strand: born in ${ctx.regions.at(personRegion(person, ctx)).name} in ${person.year}, glowing in the cable`} /> : <div className="lw-preview" style={{ aspectRatio: "1080 / 1350", display: "grid", placeContent: "center" }}><span className="muted">{error ? "The card could not be drawn on this device." : "Drawing your card…"}</span></div>}
        <div className="lw-row" style={{ marginTop: 14 }}>
          {send && pic && (
            <Button main icon="share" className="grow" onClick={() => void send({ title: "My strand on Lifeweave", url: link, file: new File([pic.blob], fileName(app, "card"), { type: "image/png" }) })}>
              Share
            </Button>
          )}
          {save && (
            <Button icon="save" className="grow" disabled={!pic} onClick={async () => pic && (await save(pic.blob, fileName(app, "card"))) && toast(ctx.store, "Card saved")}>
              Save the card
            </Button>
          )}
          <Button icon="link" className="grow" onClick={async () => toast(ctx.store, (await ctx.platform.copy(link)) ? "Link copied" : "Copying is blocked here")}>
            Copy link
          </Button>
        </div>
        <p className="small" style={{ marginTop: 12 }}>
          The link carries birth years and countries so it can reopen this view. Names are never in it.{!save && " To keep the picture, press and hold it or right-click it."}
        </p>
      </section>
    );
  },
});
