/** Parts of the interface redrawn every frame, kept out of React so the cable never waits for it. */
import { formatYear, resolutionFor, ticks, type ViewState } from "@lifeweave/domain";

export class RulerCanvas {
  private readonly ctx: CanvasRenderingContext2D;
  private tone = { line: "214 228 240", ground: "7 11 22", mark: "#f4d47c" };
  constructor(private readonly canvas: HTMLCanvasElement, private readonly first: number, private readonly last: number) {
    this.ctx = canvas.getContext("2d")!;
  }

  /** Canvas cannot use CSS variables, so read them once whenever the mode changes. */
  restyle(): void {
    const css = getComputedStyle(this.canvas);
    const get = (k: string) => css.getPropertyValue(k).trim();
    this.tone = { line: get("--ruler"), ground: get("--ground"), mark: get("--gold") };
  }

  /** `raised`: how far the focus year sits above the middle, in pixels. */
  draw(v: ViewState, raised = 0): void {
    const c = this.canvas;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
    }
    const g = this.ctx;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    const mid = h / 2 - raised;
    const y = (year: number) => mid - ((year - v.focus) / v.yearsPerScreen) * h;
    const from = Math.max(this.first, v.focus - v.yearsPerScreen * (0.52 + raised / h));
    const to = Math.min(this.last + 1, v.focus + v.yearsPerScreen * 0.52);
    g.strokeStyle = `rgb(${this.tone.line} / 30%)`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(9.5, Math.max(0, y(to)));
    g.lineTo(9.5, Math.min(h, y(from)));
    for (const t of ticks({ start: from, end: to }, Math.max(12, h / 16))) {
      g.moveTo(9.5, Math.round(y(t)) + 0.5);
      g.lineTo(14.5, Math.round(y(t)) + 0.5);
    }
    g.stroke();
    g.font = `${w < 80 ? 11.5 : 12.5}px "Commissioner Variable", Commissioner, system-ui, sans-serif`;
    g.textBaseline = "middle";
    g.shadowColor = `rgb(${this.tone.ground})`;
    g.shadowBlur = 6;
    for (const t of ticks({ start: from, end: to }, Math.max(4, h / 84))) {
      const at = y(t);
      const near = 1 - Math.min(1, Math.abs(at - mid) / (h / 2));
      g.fillStyle = `rgb(${this.tone.line} / ${Math.round(48 + near * 44)}%)`;
      g.fillText(formatYear(t).replace(" BCE", w < 80 ? " BC" : " BCE"), 19, at);
    }
    g.shadowBlur = 0;
    g.fillStyle = this.tone.mark;
    g.beginPath();
    g.moveTo(0, mid - 5);
    g.lineTo(7, mid);
    g.lineTo(0, mid + 5);
    g.fill();
  }
}

/** Words for the years in view: the year in focus, its era, and how much time is on screen. */
export function describeView(v: ViewState, eras: { from: number; name: string }[], last: number): { year: string; era: string } {
  const focus = Math.min(last, v.focus);
  const unit = resolutionFor(v.yearsPerScreen);
  const round = v.yearsPerScreen > 60 ? Math.max(1, unit.years / 10) : 1;
  const shown = focus > 0 ? Math.min(last, Math.round(focus / round) * round) : -Math.round((1 - focus) / round) * round + 1;
  const n = v.yearsPerScreen;
  const span = n >= 2000 ? `${Math.round(n / 1000).toLocaleString("en")},000 years` : n >= 100 ? `${Math.round(n / 10) * 10} years` : `${Math.max(1, Math.round(n))} year${n < 1.5 ? "" : "s"}`;
  const era = [...eras].reverse().find((e) => focus >= e.from)?.name ?? eras[0].name;
  return { year: formatYear(shown), era: `${era} · ${span} on screen` };
}

export interface LabelSpec {
  id: string;
  x: number;
  y: number;
  label?: string;
  rank: number;
  behind: boolean;
}

/** Places as many labels as fit without touching, the most important first. */
export class LabelLayer {
  private readonly pool = new Map<string, HTMLButtonElement>();
  private readonly widths = new Map<string, number>();
  constructor(private readonly root: HTMLElement, private readonly onPick: (id: string) => void) {}

  /** Keeps clear of the heading (`top`) and of any panel (`right`). */
  draw(list: readonly LabelSpec[], max: number, right: number, top: number): void {
    const taken: { l: number; r: number; t: number; b: number }[] = [];
    const shown = new Set<string>();
    const h = this.root.clientHeight;
    for (const s of [...list].sort((a, b) => a.rank - b.rank)) {
      if (!s.label || s.behind || shown.size >= max || s.y < top || s.y > h - 40) continue;
      const w = this.widths.get(s.label) ?? Math.min(210, 20 + s.label.length * 7.1);
      const lines = s.label.length * 7.1 > 190 ? 2 : 1;
      const tall = 9 + lines * 17;
      const flip = s.x + 12 + w > right;
      const l = flip ? s.x - 12 - w : s.x + 12;
      const box = { l, r: l + w, t: s.y - tall / 2, b: s.y + tall / 2 };
      if (l < 62 || taken.some((o) => box.l < o.r + 4 && box.r > o.l - 4 && box.t < o.b + 3 && box.b > o.t - 3)) continue;
      taken.push(box);
      shown.add(s.id);
      let el = this.pool.get(s.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.tabIndex = -1; // the same events are in the panels, in reading order
        el.onclick = () => this.onPick(s.id);
        this.root.append(el);
        this.pool.set(s.id, el);
      }
      if (el.textContent !== s.label) {
        el.textContent = s.label;
        this.widths.set(s.label, el.offsetWidth || w);
      }
      el.style.transform = `translate(${Math.round(l)}px, ${Math.round(s.y - tall / 2)}px)`;
    }
    for (const [id, el] of this.pool) {
      if (shown.has(id)) continue;
      el.remove();
      this.pool.delete(id);
    }
  }
}
