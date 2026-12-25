/** Turns gestures into view changes, with weight and damping, and flies the camera. */
import { travel, type AppConfig, type ViewState, type Year } from "@lifeweave/domain";

export interface FlyTarget {
  focus?: Year;
  yearsPerScreen?: number;
  rotation?: number;
  tilt?: number;
}

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const nearestTurn = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class ViewController {
  private spin = 0;
  private drift = 0;
  private glide = 0;
  private flight: { from: ViewState; to: Required<FlyTarget>; t: number; ms: number; unwind: readonly [number, number, number]; done: () => void } | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pressed: { x: number; y: number; at: number; moved: boolean } | null = null;
  private pinch: { gap: number; angle: number } | null = null;
  private readonly off: (() => void)[] = [];
  /** Turns gently until the first touch. */
  drifting = true;
  reducedMotion = false;
  /** The focus year sits this many pixels above the middle. */
  offsetY = 0;
  onTap: (x: number, y: number) => void = () => {};
  onHover: (x: number, y: number) => void = () => {};
  onTouch: () => void = () => {};

  constructor(private readonly el: HTMLElement, public view: ViewState, private readonly config: AppConfig) {
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn, opts);
      this.off.push(() => el.removeEventListener(type, fn, opts));
    };
    on("pointerdown", (e) => this.down(e));
    on("pointermove", (e) => this.move(e));
    on("pointerup", (e) => this.up(e));
    on("pointercancel", (e) => this.up(e, true));
    on("wheel", (e) => this.wheel(e), { passive: false });
    on("keydown", (e) => this.key(e));
    on("dblclick", (e) => this.zoomTo(this.view.yearsPerScreen / 6, this.yearAt(e.clientY)));
  }

  private scrub: { focus: Year; yearsPerScreen: number; held: boolean } | null = null;
  /** True from the first touch of the time rail until the cable has caught up with it. */
  get scrubbing() {
    return this.scrub !== null;
  }

  /** Glides towards a year and zoom that keep changing, as when someone drags the time rail. */
  scrubTo(focus: Year, yearsPerScreen: number) {
    if (!this.scrub) this.touched();
    this.spin = this.drift = this.glide = 0;
    this.scrub = { focus, yearsPerScreen: clamp(yearsPerScreen, 1, this.widest), held: true };
  }
  endScrub() {
    if (this.scrub) this.scrub.held = false;
  }

  private follow(dt: number): boolean {
    const s = this.scrub!;
    const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt / this.config.rail.followMs);
    const yps = this.view.yearsPerScreen * (s.yearsPerScreen / this.view.yearsPerScreen) ** k;
    this.view = this.bound({ ...travel({ ...this.view, yearsPerScreen: yps }, (s.focus - this.view.focus) * k, this.config.geometry), yearsPerScreen: yps });
    const near = Math.abs(s.focus - this.view.focus) < yps * 0.0008 && Math.abs(Math.log(s.yearsPerScreen / yps)) < 0.002;
    if (near && !s.held) this.scrub = null;
    return !near || !s.held;
  }

  private touched() {
    this.scrub = null;
    this.drifting = false;
    this.flight?.done();
    this.flight = null;
    this.onTouch();
  }

  private height() {
    return this.el.clientHeight || 1;
  }
  private yearAt(clientY: number): Year {
    const r = this.el.getBoundingClientRect();
    return this.view.focus + (0.5 - (clientY - r.top + this.offsetY) / r.height) * this.view.yearsPerScreen;
  }

  private down(e: PointerEvent) {
    this.touched();
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.spin = this.drift = this.glide = 0;
    this.pressed = this.pointers.size === 1 ? { x: e.clientX, y: e.clientY, at: performance.now(), moved: false } : null;
    this.pinch = null;
  }

  private move(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return this.onHover(e.clientX, e.clientY);
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pressed && Math.hypot(p.x - this.pressed.x, p.y - this.pressed.y) > 6) this.pressed.moved = true;
    if (this.pointers.size === 1) {
      if (this.pressed && !this.pressed.moved) return;
      const turn = dx * 0.0075;
      const years = (dy / this.height()) * this.view.yearsPerScreen;
      this.view = this.bound({ ...travel(this.view, years, this.config.geometry), rotation: this.view.rotation - turn });
      this.spin = this.spin * 0.6 - turn * 0.4;
      this.drift = this.drift * 0.6 + (dy / this.height()) * 0.4;
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      if (this.pinch && gap > 0) {
        this.zoomBy(this.pinch.gap / gap, this.yearAt((a.y + b.y) / 2));
        const twist = Math.atan2(Math.sin(angle - this.pinch.angle), Math.cos(angle - this.pinch.angle));
        this.view = this.bound({ ...this.view, tilt: this.view.tilt + twist * 0.7 });
      }
      this.pinch = { gap, angle };
    }
  }

  private up(e: PointerEvent, cancelled = false) {
    this.pointers.delete(e.pointerId);
    this.pinch = null;
    const p = this.pressed;
    this.pressed = null;
    if (!cancelled && p && !p.moved && performance.now() - p.at < 500) this.onTap(e.clientX, e.clientY);
    if (this.reducedMotion || !p?.moved) this.spin = this.drift = 0;
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    this.touched();
    const unit = e.deltaMode === 1 ? 16 : 1;
    if (e.shiftKey) this.view = this.bound({ ...this.view, tilt: this.view.tilt + e.deltaY * unit * 0.001 });
    else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.view = { ...this.view, rotation: this.view.rotation + e.deltaX * unit * 0.003 };
    else {
      const k = clamp(e.deltaY * unit, -120, 120) * (e.ctrlKey ? 0.009 : 0.0022);
      if (this.reducedMotion) this.zoomBy(Math.exp(k), this.yearAt(e.clientY));
      else {
        this.glide += k * 0.32;
        this.anchor = this.yearAt(e.clientY);
      }
    }
  }
  private anchor: Year = 0;
  private unwound = 0;

  private key(e: KeyboardEvent) {
    const v = this.view;
    const step = v.yearsPerScreen * 0.12;
    const go: Record<string, () => FlyTarget> = {
      ArrowUp: () => ({ focus: v.focus + step }), ArrowDown: () => ({ focus: v.focus - step }),
      PageUp: () => ({ focus: v.focus + step * 6 }), PageDown: () => ({ focus: v.focus - step * 6 }),
      ArrowLeft: () => ({ rotation: v.rotation - 0.35 }), ArrowRight: () => ({ rotation: v.rotation + 0.35 }),
      "+": () => ({ yearsPerScreen: v.yearsPerScreen / 1.6 }), "=": () => ({ yearsPerScreen: v.yearsPerScreen / 1.6 }), "-": () => ({ yearsPerScreen: v.yearsPerScreen * 1.6 }),
      Home: () => ({ focus: this.config.span.firstYear }), End: () => ({ focus: this.config.span.lastYear }),
    };
    const t = go[e.key];
    if (!t || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    this.touched();
    void this.fly(t(), 420);
  }

  private bound(v: ViewState): ViewState {
    const { firstYear, lastYear } = this.config.span;
    const pad = v.yearsPerScreen * 0.12;
    const focus = clamp(v.focus, firstYear - pad, lastYear + pad);
    const w = focus === v.focus ? v : travel(v, focus - v.focus, this.config.geometry);
    return { ...w, yearsPerScreen: clamp(v.yearsPerScreen, 1, this.widest), tilt: clamp(v.tilt, -0.6, 0.6) };
  }

  get widest() {
    return (this.config.span.lastYear - this.config.span.firstYear) * 1.14;
  }

  zoomBy(factor: number, anchor: Year = this.view.focus) {
    const next = clamp(this.view.yearsPerScreen * factor, 1, this.widest);
    const k = next / this.view.yearsPerScreen;
    const shifted = travel(this.view, (anchor - this.view.focus) * (1 - k), this.config.geometry);
    this.view = this.bound({ ...shifted, yearsPerScreen: next });
  }

  private zoomTo(yearsPerScreen: number, focus: Year) {
    this.touched();
    void this.fly({ yearsPerScreen, focus }, 700);
  }

  private along(from: ViewState, to: Required<FlyTarget>, t: number) {
    const k = ease(t);
    const yps = Math.exp(Math.log(from.yearsPerScreen) * (1 - k) + Math.log(to.yearsPerScreen) * k);
    // Tie travel to zoom, so a long flight dives towards its target rather than sweeping past it.
    const span = to.yearsPerScreen - from.yearsPerScreen;
    const part = Math.abs(span) > from.yearsPerScreen * 0.02 ? (yps - from.yearsPerScreen) / span : k;
    return { k, yps, focus: from.focus + (to.focus - from.focus) * part };
  }

  /**
   * Travelling twists the cable by an amount that depends on the route. Working it out beforehand lets a
   * flight untwist evenly and always land with none left, so a shared link shows exactly the same view.
   */
  private unwind(from: ViewState, to: Required<FlyTarget>): [number, number, number] {
    let v = from;
    for (let i = 1; i <= 240; i++) {
      const s = this.along(from, to, i / 240);
      v = travel({ ...v, yearsPerScreen: s.yps }, s.focus - v.focus, this.config.geometry);
    }
    return v.phase.map((p) => -Math.atan2(Math.sin(p), Math.cos(p))) as [number, number, number];
  }

  /** Settles when the flight lands or the person takes over. */
  fly(target: FlyTarget, ms = 1600): Promise<void> {
    this.flight?.done();
    this.scrub = null;
    this.drifting = false;
    this.spin = this.drift = this.glide = this.unwound = 0;
    const from = this.view;
    const to = {
      focus: target.focus ?? from.focus, yearsPerScreen: clamp(target.yearsPerScreen ?? from.yearsPerScreen, 1, this.widest),
      rotation: target.rotation === undefined ? from.rotation : nearestTurn(from.rotation, target.rotation), tilt: target.tilt ?? from.tilt,
    };
    return new Promise((done) => {
      this.flight = { from, to, t: 0, ms: this.reducedMotion ? 1 : ms, unwind: this.unwind(from, to), done };
    });
  }

  /** Advances motion; true while anything moves. */
  tick(dt: number): boolean {
    if (this.scrub) return this.follow(dt);
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.ms);
      const before = this.unwound;
      const { k, yps, focus } = this.along(f.from, f.to, f.t);
      this.unwound = f.t >= 1 ? 0 : k;
      const moved = travel({ ...this.view, yearsPerScreen: yps }, focus - this.view.focus, this.config.geometry);
      this.view = this.bound({
        ...moved, yearsPerScreen: yps, phase: moved.phase.map((p, i) => p + f.unwind[i] * (k - before)) as [number, number, number],
        rotation: f.from.rotation + (f.to.rotation - f.from.rotation) * k, tilt: f.from.tilt + (f.to.tilt - f.from.tilt) * k,
      });
      if (f.t >= 1) {
        this.view = { ...this.view, phase: [0, 0, 0] };
        this.flight = null;
        f.done();
      }
      return true;
    }
    if (this.drifting && !this.reducedMotion) {
      this.view = { ...this.view, rotation: this.view.rotation + dt * 0.00009 };
      return true;
    }
    if (this.pointers.size) return true;
    const damp = Math.exp(-dt / 260);
    if (Math.abs(this.glide) > 1e-4) {
      this.zoomBy(Math.exp(this.glide * Math.min(1, dt / 40)), this.anchor);
      this.glide *= Math.exp(-dt / 70);
    }
    if (Math.abs(this.spin) > 1e-5 || Math.abs(this.drift) > 1e-6) {
      const n = dt / 16.7;
      this.view = this.bound({ ...travel(this.view, this.drift * this.view.yearsPerScreen * n, this.config.geometry), rotation: this.view.rotation + this.spin * n });
      this.spin *= damp;
      this.drift *= damp;
      return true;
    }
    return Math.abs(this.glide) > 1e-4;
  }

  get flying() {
    return this.flight !== null;
  }

  dispose() {
    this.off.forEach((f) => f());
    this.flight?.done();
  }
}
