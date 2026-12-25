/**
 * The rail itself: a small silhouette of the whole cable with a thumb on it. Drag the thumb, tap anywhere on
 * the rail, or use the keyboard. It reports years; the app decides what to do with them.
 */
import { formatYear, RailScale, type Year } from "@lifeweave/domain";

export interface RailHandlers {
  /** Called on every move of the thumb. `travelled` is how much of the rail has passed since it was grabbed. */
  scrub(year: Year, travelled: number): void;
  release(): void;
  jump(year: Year): void;
}

export interface RailOptions {
  scale: RailScale;
  labels: readonly Year[];
  eras: readonly { from: Year; name: string }[];
  /** Width of the cable along the rail, 0 to 1. */
  girth(year: Year): number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class TimeRail {
  private readonly canvas = document.createElement("canvas");
  private readonly thumb = document.createElement("div");
  private readonly bubble = document.createElement("div");
  private readonly year = document.createElement("strong");
  private readonly era = document.createElement("span");
  private readonly marks = document.createElement("div");
  private readonly watch: ResizeObserver;
  private at = 1;
  /** `held` is false until a press beside the thumb turns into a drag; until then it is a tap. */
  private grabbed: { id: number; from: number; y: number; held: boolean } | null = null;

  constructor(private readonly root: HTMLElement, private readonly o: RailOptions, private readonly on: RailHandlers) {
    root.tabIndex = 0;
    root.setAttribute("role", "slider");
    root.setAttribute("aria-orientation", "vertical");
    root.setAttribute("aria-label", "Travel through time");
    root.setAttribute("aria-valuemin", String(Math.round(o.scale.year(0))));
    root.setAttribute("aria-valuemax", String(Math.round(o.scale.year(1))));
    this.thumb.className = "thumb";
    this.bubble.className = "bubble";
    this.marks.className = "marks";
    this.bubble.append(this.year, this.era);
    for (const y of o.labels) {
      const m = document.createElement("span");
      m.textContent = formatYear(y);
      m.style.bottom = `${o.scale.at(y) * 100}%`;
      this.marks.append(m);
    }
    root.append(this.canvas, this.marks, this.thumb, this.bubble);
    root.addEventListener("pointerdown", this.down);
    root.addEventListener("pointermove", this.move);
    root.addEventListener("pointerup", this.up);
    root.addEventListener("pointercancel", this.up);
    root.addEventListener("keydown", this.key);
    this.watch = new ResizeObserver(() => this.draw());
    this.watch.observe(root);
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const box = this.root.getBoundingClientRect();
    const pressed = clamp01((box.bottom - e.clientY) / box.height);
    // Press the thumb to hold it. Anywhere else, a tap travels there and a drag picks the thumb up from there.
    const held = Math.abs(pressed - this.at) * box.height <= 30;
    this.root.setPointerCapture(e.pointerId);
    this.grabbed = { id: e.pointerId, from: this.at, y: e.clientY, held };
    if (held) this.show();
  };

  private show() {
    this.root.dataset.active = "true";
    this.say(this.o.scale.year(this.at));
  }

  private move = (e: PointerEvent) => {
    const g = this.grabbed;
    if (!g || e.pointerId !== g.id) return;
    const box = this.root.getBoundingClientRect();
    if (!g.held) {
      if (Math.abs(g.y - e.clientY) < 5) return;
      g.held = true;
      this.at = clamp01((box.bottom - g.y) / box.height);
      this.show();
    }
    const speed = this.o.scale.speed(Math.max(0, e.clientX - box.right));
    this.root.dataset.fine = String(speed < 1);
    this.at = clamp01(this.at + ((g.y - e.clientY) / box.height) * speed);
    g.y = e.clientY;
    const year = this.o.scale.year(this.at);
    this.place();
    this.say(year);
    this.on.scrub(year, Math.abs(this.at - g.from));
  };

  private up = (e: PointerEvent) => {
    const g = this.grabbed;
    if (e.pointerId !== g?.id) return;
    this.grabbed = null;
    if (!g.held) {
      const box = this.root.getBoundingClientRect();
      if (e.type === "pointerup") this.on.jump(this.o.scale.year(clamp01((box.bottom - g.y) / box.height)));
      return;
    }
    delete this.root.dataset.active;
    delete this.root.dataset.fine;
    this.on.release();
  };

  private key = (e: KeyboardEvent) => {
    const step = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1, Home: -1, End: 1 }[e.key];
    if (step === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    this.at = clamp01(this.at + step);
    this.place();
    this.on.jump(this.o.scale.year(this.at));
  };

  private say(year: Year) {
    this.year.textContent = formatYear(year, "long");
    this.era.textContent = [...this.o.eras].reverse().find((x) => year >= x.from)?.name ?? "";
  }

  private place() {
    this.root.style.setProperty("--at", String(this.at));
  }

  /** Follows the view while nobody is holding the thumb. */
  follow(year: Year): void {
    if (!this.grabbed?.held) {
      const at = this.o.scale.at(year);
      if (Math.abs(at - this.at) > 1e-5) {
        this.at = at;
        this.place();
      }
    }
    const said = Math.round(year);
    if (this.root.getAttribute("aria-valuenow") !== String(said)) {
      this.root.setAttribute("aria-valuenow", String(said));
      this.root.setAttribute("aria-valuetext", formatYear(said, "long"));
    }
  }

  /** The silhouette: how thick the cable is at every point of the rail. */
  draw(): void {
    const { canvas, root } = this;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const g = canvas.getContext("2d")!;
    g.scale(ratio, ratio);
    g.fillStyle = `rgb(${getComputedStyle(root).getPropertyValue("--ruler").trim()} / 34%)`;
    const half = (y: number) => 1 + this.o.girth(this.o.scale.year(1 - y / h)) * 6.5;
    const mid = 11;
    g.beginPath();
    for (let y = 0; y <= h; y += 2) g.lineTo(mid + half(y), y);
    for (let y = h; y >= 0; y -= 2) g.lineTo(mid - half(y), y);
    g.fill();
  }

  dispose(): void {
    this.watch.disconnect();
    for (const [k, f] of [["pointerdown", this.down], ["pointermove", this.move], ["pointerup", this.up], ["pointercancel", this.up], ["keydown", this.key]] as const) this.root.removeEventListener(k, f as EventListener);
    this.root.replaceChildren();
  }
}
