/** Collects each feature's part of the share link, and hands parts back when a link is opened. */
import { decodeShare, encodeShare, tokenYear, yearToken, type SharePart } from "@lifeweave/domain";
import { ownState, type AppState, type FeatureContext } from "./contract.ts";

export function fragmentFor(ctx: FeatureContext, app: AppState): string {
  const parts: SharePart[] = [];
  for (const f of ctx.features) {
    const tokens = f.share?.encode(app, ownState(app, f));
    if (tokens) parts.push({ key: f.share!.key, tokens });
  }
  if (app.metric !== ctx.metrics.all[0].id) parts.push({ key: "show", tokens: [app.metric] });
  // Without a person, share the place in time instead.
  if (!app.person && !app.intro) {
    const v = ctx.cable.view();
    parts.push({ key: "at", tokens: [yearToken(v.focus), String(Math.max(1, Math.round(v.yearsPerScreen)))] });
  }
  return encodeShare(parts);
}

export interface Opening {
  app: Partial<AppState>;
  view?: { focus: number; yearsPerScreen: number };
}

export function openFragment(fragment: string, ctx: FeatureContext): Opening | null {
  const parts = decodeShare(fragment);
  if (!parts.length) return null;
  const out: Opening = { app: { own: {} } };
  let used = false;
  for (const p of parts) {
    if (p.key === "show" && ctx.metrics.has(p.tokens[0])) (out.app.metric = p.tokens[0]), (used = true);
    if (p.key === "at") {
      const [focus, yearsPerScreen] = [tokenYear(p.tokens[0]), Number(p.tokens[1])];
      if (Number.isFinite(focus) && yearsPerScreen >= 1) (out.view = { focus, yearsPerScreen }), (out.app.intro = false), (used = true);
    }
    const f = ctx.features.find((x) => x.share?.key === p.key);
    const got = f?.share?.decode(p.tokens, ctx);
    if (!f || !got) continue;
    used = true;
    Object.assign(out.app, got.app);
    if (got.own) out.app.own = { ...out.app.own, [f.id]: { ...f.initial, ...got.own } };
  }
  return used ? out : null;
}
