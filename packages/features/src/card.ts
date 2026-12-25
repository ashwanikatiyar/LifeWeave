/** Composes share cards and posters: the live cable underneath, a layer of type on top. */
import type { ViewState } from "@lifeweave/domain";
import { ownState, type AnyFeature, type AppState, type FeatureContext, type ShareFact } from "./contract.ts";
import { personRegion, personWindow } from "./person.ts";
import { weave, type Relative } from "./modules/family.tsx";

export interface CardSize {
  width: number;
  height: number;
}

/** Type colours for each mode: light on night, ink on paper. */
const PALETTE = {
  night: { ground: "7 11 22", ink: "#f6f1e4", figure: "#f4d47c", soft: "#c3ccd6", faint: "#93a0b0" },
  day: { ground: "239 237 233", ink: "#1b2230", figure: "#7d5500", soft: "#475163", faint: "#626c7c" },
} as const;

/** The view that frames the visitor's strand, or the whole family weave, with room for words below. */
async function framing(ctx: FeatureContext, app: AppState): Promise<ViewState> {
  const p = app.person!;
  const kin = weave(app, ((app.own.family as { relatives?: Relative[] } | undefined)?.relatives ?? []), ctx);
  const [a, b] = [kin[0]?.year ?? p.year, kin[kin.length - 1]?.year ?? p.year];
  const yearsPerScreen = Math.max(150, (b - a) * 2.5);
  const rotation = await ctx.cable.facing(personRegion(p, ctx), personWindow(p.year, ctx), p.year);
  return { focus: (a + b) / 2 - yearsPerScreen * 0.09, yearsPerScreen, rotation, tilt: 0, phase: [0, 0, 0] };
}

export async function gatherFacts(ctx: FeatureContext, features: readonly AnyFeature[], app: AppState): Promise<ShareFact[]> {
  const lists = await Promise.all(features.map((f) => f.shareFacts?.(app, ownState(app, f), ctx) ?? []));
  return lists.flat();
}

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

export async function drawCard(ctx: FeatureContext, features: readonly AnyFeature[], size: CardSize, o: { name?: string; progress?: (p: number) => void } = {}): Promise<HTMLCanvasElement> {
  const app = ctx.store.getState();
  const p = app.person!;
  const { width: W, height: H } = size;
  const u = W / 1080;
  const display = '"Marcellus", Georgia, serif';
  const text = '"Commissioner Variable", Commissioner, system-ui, sans-serif';
  await Promise.all([document.fonts.load(`400 40px ${display}`), document.fonts.load(`400 40px ${text}`), document.fonts.load(`600 40px ${text}`)]).catch(() => {});
  const [canvas, facts] = await Promise.all([ctx.cable.capture(W, H, { view: await framing(ctx, app), progress: o.progress }), gatherFacts(ctx, features, app)]);
  const g = canvas.getContext("2d")!;
  const m = 72 * u;
  const tone = PALETTE[app.mode];
  const shade = g.createLinearGradient(0, H - 620 * u, 0, H);
  shade.addColorStop(0, `rgb(${tone.ground} / 0)`);
  shade.addColorStop(0.42, `rgb(${tone.ground} / .8)`);
  shade.addColorStop(1, `rgb(${tone.ground} / .97)`);
  g.fillStyle = shade;
  g.fillRect(0, H - 620 * u, W, 620 * u);
  g.textBaseline = "alphabetic";
  g.fillStyle = tone.ink;
  g.font = `400 ${36 * u}px ${display}`;
  g.fillText("Lifeweave", m, m + 26 * u);

  const shown = facts.slice(0, 3);
  const colW = (W - 2 * m - (shown.length - 1) * 34 * u) / Math.max(1, shown.length);
  g.font = `400 ${24 * u}px ${text}`;
  const labels = shown.map((f) => wrap(g, f.label, colW));
  const depth = Math.max(1, ...labels.map((l) => l.length));
  const factsTop = H - m - 52 * u - depth * 31 * u;
  shown.forEach((f, i) => {
    const x = m + i * (colW + 34 * u);
    let size = 45 * u;
    g.fillStyle = tone.figure;
    do g.font = `400 ${size}px ${display}`;
    while (g.measureText(f.value).width > colW && (size -= u) > 18 * u);
    g.fillText(f.value, x, factsTop);
    g.fillStyle = tone.soft;
    g.font = `400 ${24 * u}px ${text}`;
    labels[i].forEach((line, k) => g.fillText(line, x, factsTop + 37 * u + k * 31 * u));
  });
  g.fillStyle = tone.ink;
  const title = o.name?.trim() ? `${o.name.trim()}, ${p.year}` : `${ctx.regions.at(personRegion(p, ctx)).name}, ${p.year}`;
  let big = 96 * u;
  do g.font = `400 ${big}px ${display}`;
  while (g.measureText(title).width > W - 2 * m && (big -= 2 * u) > 30 * u);
  g.fillText(title, m, factsTop - 84 * u);
  g.fillStyle = tone.faint;
  g.font = `400 ${19 * u}px ${text}`;
  g.fillText("Every strand is a generation of people. Data: UN, HYDE, Gapminder, Our World in Data, PRB.", m, H - m + 24 * u);
  return canvas;
}

export const toPng = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The picture could not be made"))), "image/png"));
export const fileName = (app: AppState, kind: string) => `lifeweave-${app.person?.country.toLowerCase() ?? "cable"}-${app.person?.year ?? ""}-${kind}.png`;
