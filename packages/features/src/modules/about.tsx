/** Sources and honesty: where every number comes from, and what the picture does and does not claim. */
import { QUALITY_TEXT } from "@lifeweave/domain";
import { Button, Quality } from "@lifeweave/ui";
import { defineFeature } from "../contract.ts";

export const about = defineFeature({
  id: "about",
  title: "About",
  placement: "dock",
  icon: "about",
  initial: {},
  Panel({ ctx }) {
    const { manifest: m, config } = ctx;
    const big = m.joins.slice(0, 3).map((j) => `${ctx.regions.at(ctx.regions.index(j.region))?.name} (${j.jump > 0 ? "+" : ""}${Math.round(j.jump * 100)}%)`);
    return (
      <>
        <section>
          <p>Lifeweave draws 12,000 years of people as one rope. Each strand is a generation: everyone born in one country within {config.span.cohortYears} years. It swells as they are born and thins as they die.</p>
          <p className="muted">Drag to turn the cable and move through time. Pinch or scroll to zoom. Tap a strand to see who it holds.</p>
          <Button style={{ marginTop: 14 }} onClick={() => ctx.store.setState({ panel: "list" })}>
            Read it as a list
          </Button>
        </section>
        <section>
          <h3>How far to trust it</h3>
          {[0, 1, 2, 3].map((q) => (
            <p key={q} style={{ marginTop: 8 }}>
              <Quality code={q} /> <span className="small">{QUALITY_TEXT[q].about}</span>
            </p>
          ))}
          <p className="small" style={{ marginTop: 14 }}>
            Almost everything before 1800 is an estimate. Before 1950 the generations themselves are modelled: totals come from the sources, and standard life tables decide how many of each age were alive. Where no source has a figure, the strand turns grey.
          </p>
        </section>
        <section>
          <h3>What the picture means</h3>
          <p className="small">Countries are today’s borders in every year, so “Iraq, 3000 BCE” means the people who lived in that area then.</p>
          <p className="small">
            A strand with twice the people is drawn about {(2 ** config.geometry.gamma).toFixed(2)} times as wide, a little less than an exact scale would give, so that early centuries stay visible. Zooming in enlarges thin eras to fill the screen; the key says by how much.
          </p>
          <p className="small">The twist, and the fine fibres in each strand, are only texture. A fibre is not a person. The loose ends at the top are the present: nothing is drawn about the future.</p>
        </section>
        <section>
          <h3>Sources</h3>
          <ul className="lw-list">
            {Object.values(m.sources).map((s) => (
              <li key={s.title} className="small" style={{ padding: "7px 0" }}>
                <a href={s.page} target="_blank" rel="noreferrer">
                  {s.title}
                </a>
                <br />
                {s.licence}
              </li>
            ))}
            <li className="small" style={{ padding: "7px 0" }}>
              <a href={config.everBorn.source.page} target="_blank" rel="noreferrer">
                {config.everBorn.source.title}
              </a>
            </li>
          </ul>
          <p className="small">
            Where two sources meet in 1950, {m.joins.length} countries jump by more than 5%. The largest: {big.join(", ")}. The newer source is used.
          </p>
          <p className="small">The short event texts were written for Lifeweave with AI assistance and have not yet been checked one by one against their sources.</p>
        </section>
      </>
    );
  },
});
