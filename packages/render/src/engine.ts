/**
 * The cable renderer. State flows one way: the app sets a view, a measurement and a scene description;
 * the engine draws them and reports taps. It knows nothing about features or the interface.
 */
import type { DataSource, Opened, WindowData } from "@lifeweave/data";
import { keyAt, lerpKeys, radialScale, RegionTable, themeFor, type AppConfig, type Mode, type QualityTier, type SceneSpec, type ViewState, type Year } from "@lifeweave/domain";
import * as THREE from "three/webgpu";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { ViewController, type FlyTarget } from "./controller.ts";
import { Governor } from "./governor.ts";
import { GpuState } from "./gpu-state.ts";
import { backdrop } from "./layers/backdrop.ts";
import { FibreLayer } from "./layers/fibres.ts";
import { BeadLayer, PathRibbon, type PlacedBead } from "./layers/overlay.ts";
import { TubeLayer } from "./layers/tubes.ts";
import { Locator, type Hit } from "./locate.ts";
import { planBundles, planHighlights, planRegionFibres, planStrandFibres, planStrands, planWindow, ScreenErrorLod, wholeHistory, type LodPolicy } from "./planner.ts";
import { T, type N } from "./tsl.ts";

export interface BeadOnScreen {
  id: string;
  x: number;
  y: number;
  label?: string;
  rank: number;
  behind: boolean;
}

export interface FrameInfo {
  view: ViewState;
  beads: BeadOnScreen[];
  /** How much thicker strands are drawn than in the whole-history view. */
  magnified: number;
  tier: QualityTier;
  /** How far the year in focus sits above the middle of the canvas, in pixels. */
  raised: number;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  config: AppConfig;
  data: DataSource;
  opened: Opened;
  view: ViewState;
  metric: string;
  mode?: Mode;
  onFrame?: (f: FrameInfo) => void;
  onPick?: (h: Hit | null) => void;
  onBead?: (id: string) => void;
  onTouch?: () => void;
  forceWebGL?: boolean;
  tier?: string;
  /** Tests draw frames by hand. */
  manual?: boolean;
}

const FOV = 26;

/** Resolves once a new animation frame is under way; a timer covers hidden tabs. */
const nextFrame = () => new Promise<void>((ok) => {
  requestAnimationFrame(() => requestAnimationFrame(() => ok()));
  setTimeout(ok, 400);
});

export class CableEngine {
  readonly controller: ViewController;
  readonly table: RegionTable;
  private readonly renderer: THREE.WebGPURenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 200);
  private readonly gpu: GpuState;
  private readonly locator: Locator;
  private readonly lod: LodPolicy;
  private readonly bundles: TubeLayer;
  private readonly strands: TubeLayer;
  private readonly highlights: TubeLayer;
  private readonly regionFibres: FibreLayer;
  private readonly strandFibres: FibreLayer;
  private readonly beads: BeadLayer;
  private readonly paths = new Map<string, PathRibbon>();
  private readonly governor: Governor;
  private readonly aspect: N = T.uniform(1);
  private readonly tile: N = T.uniform(new THREE.Vector4(0, 0, 1, 1));
  /** Beads and threads are sized in screen pixels; on paper they grow with the picture. */
  private ink = 1;
  private readonly pipeline: THREE.RenderPipeline;
  private readonly bloomPass: N;
  private readonly plainPass: N;
  private readonly glow: N;
  private readonly resize: ResizeObserver;
  private sceneSpec: SceneSpec = { highlights: [], regions: [], paths: [], beads: [] };
  private metric: string;
  private mode: Mode;
  private wanted: { level: number; start: number; samples: number; metric: string; mode: Mode; cohorts: boolean } | null = null;
  private plannedDetail = -1;
  /** Countries (0) to generations (1). Follows the zoom, but eases in after a jump so strands never pop. */
  private detail = 0;
  private width = 1;
  private height = 1;
  private last = 0;
  private raf = 0;
  private still = 0;
  private dirty = true;
  private dimGoal = 0;
  private shift = { x: 0, y: 0 };
  private shiftGoal = { x: 0, y: 0 };
  private blend: { from: Float32Array; to: Float32Array; t: number } | null = null;
  private placed: BeadOnScreen[] = [];
  private disposed = false;
  private capturing = false;
  private readonly ready: Promise<void>;
  private arrivals: (() => void)[] = [];

  private constructor(private readonly o: EngineOptions) {
    const { config, opened } = o;
    this.table = new RegionTable(opened.manifest.regions);
    this.metric = o.metric;
    this.mode = o.mode ?? "night";
    this.lod = new ScreenErrorLod(config, opened.manifest.maxLevel);
    this.locator = new Locator(this.table, config);
    this.renderer = new THREE.WebGPURenderer({ canvas: o.canvas, antialias: false, forceWebGL: o.forceWebGL, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.gpu = new GpuState(config.lod.windowSamples, config.lod.wideSamples, this.table.size, this.table.ropes.length, config.span.cohortSlots, config.geometry, config.theme);

    const most = config.budgets.tiers.reduce((a, t) => ({ f: Math.max(a.f, t.fibres), s: Math.max(a.s, t.strands) }), { f: 0, s: 0 });
    const { lod } = config;
    this.bundles = new TubeLayer("bundle", this.gpu, this.table.size, lod.bundleRings, lod.bundleSides);
    this.strands = new TubeLayer("strand", this.gpu, most.s, lod.strandRings, lod.strandSides);
    this.highlights = new TubeLayer("highlight", this.gpu, 32, 160, 14);
    this.regionFibres = new FibreLayer(false, this.gpu, most.f + this.table.size, lod.fibreSegments);
    this.strandFibres = new FibreLayer(true, this.gpu, most.f + 4000, Math.round(lod.fibreSegments * 0.55));
    this.beads = new BeadLayer(this.gpu.day);
    this.scene.add(this.bundles.mesh, this.strands.mesh, this.highlights.mesh, this.regionFibres.mesh, this.strandFibres.mesh, this.beads.mesh);
    this.scene.backgroundNode = backdrop(config.theme, this.aspect, this.tile, this.gpu.day) as never;

    const phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
    this.governor = new Governor(config.budgets, o.tier ?? config.budgets.startTier[phone ? "phone" : "desktop"], (t) => this.applyTier(t));

    const pass = T.pass(this.scene, this.camera, { samples: 4 });
    // Many fibres can pile up in one pixel; the clamp keeps that from flaring in the bloom.
    const colour = pass.getTextureNode("output").clamp(0, 1.5);
    const b = config.theme.bloom;
    this.plainPass = colour;
    this.glow = bloom(colour as never, b.strength, b.radius, b.threshold) as N;
    this.bloomPass = colour.add(this.glow);
    this.pipeline = new THREE.RenderPipeline(this.renderer, this.bloomPass as never);

    this.light(this.mode === "day" ? 1 : 0);

    this.controller = new ViewController(o.canvas, o.view, config);
    this.controller.onTap = (x, y) => this.tap(x, y);
    this.controller.onTouch = () => {
      this.wake();
      o.onTouch?.();
    };
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(o.canvas.parentElement ?? o.canvas);
    this.ready = this.start();
  }

  static async create(o: EngineOptions): Promise<CableEngine> {
    const e = new CableEngine(o);
    await e.ready;
    return e;
  }

  private async start() {
    await this.renderer.init();
    this.applyTier(this.governor.tier);
    this.fit();
    if (!this.o.manual) {
      this.last = performance.now();
      const loop = (now: number) => {
        if (this.disposed) return;
        this.raf = requestAnimationFrame(loop);
        if (this.capturing) return void (this.last = now);
        const dt = Math.min(100, now - this.last);
        const moved = this.advance(dt);
        this.last = now;
        if (moved) {
          this.still = 0;
          this.governor.frame(dt);
        } else this.still += dt;
        if (moved || this.dirty || this.still < 400) this.draw();
      };
      this.raf = requestAnimationFrame(loop);
    }
  }

  get backend(): "webgpu" | "webgl2" {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? "webgpu" : "webgl2";
  }

  // ---- what the app may change ----

  setMetric(id: string) {
    if (id === this.metric) return;
    this.metric = id;
    this.wake();
  }

  /** Follows the time rail. The view keeps gliding for a moment after `endScrub`, then full detail returns. */
  scrub(year: Year, yearsPerScreen: number) {
    this.controller.scrubTo(year, yearsPerScreen);
    this.wake();
  }
  endScrub() {
    this.controller.endScrub();
    this.wake();
  }

  setMode(mode: Mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.wake();
  }

  /** How far into day the picture is: exposure and bloom follow it, since a glow would wash out white. */
  private light(k: number) {
    const [a, b] = [themeFor(this.o.config.theme, "night"), themeFor(this.o.config.theme, "day")];
    this.gpu.setDay(k);
    this.renderer.toneMappingExposure = a.exposure + (b.exposure - a.exposure) * k;
    this.glow.strength.value = this.o.config.theme.bloom.strength * (1 - k);
  }

  setScene(s: SceneSpec) {
    const lit = (x: SceneSpec) => JSON.stringify([x.highlights, x.regions]);
    const relight = lit(s) !== lit(this.sceneSpec);
    this.sceneSpec = s;
    this.dimGoal = s.highlights.length || s.regions.length ? 1 : 0;
    const ids = new Set(s.paths.map((p) => p.id));
    for (const [id, r] of this.paths) {
      if (ids.has(id)) continue;
      this.scene.remove(r.mesh);
      r.dispose();
      this.paths.delete(id);
    }
    if (relight) this.replan();
    this.wake();
  }

  fly(t: FlyTarget, ms?: number) {
    const p = this.controller.fly(t, ms);
    this.wake();
    return p;
  }

  /** Rotation that brings a strand round to face the viewer at a year. */
  async facing(region: number, window: number | null, year: Year): Promise<number> {
    const o = await this.o.data.offsets(region, window, year);
    const x = o.rope[0] + o.region[0] + o.strand[0];
    const z = o.rope[1] + o.region[1] + o.strand[1];
    return Math.PI / 2 - Math.atan2(z, x);
  }

  async flyToStrand(region: number, window: number | null, year: Year, t: Omit<FlyTarget, "rotation"> & { turn?: number }, ms?: number): Promise<void> {
    const rotation = (await this.facing(region, window, year)) + (t.turn ?? 0);
    await this.fly({ focus: year, ...t, rotation }, ms);
  }

  /** Tells the engine how much of the canvas panels cover, in pixels, so the cable stays in the open part. */
  setInsets(i: { left?: number; right?: number; bottom?: number }) {
    this.shiftGoal = { x: ((i.right ?? 0) - (i.left ?? 0)) / 2, y: (i.bottom ?? 0) / 2 };
    this.wake();
  }

  wake() {
    this.dirty = true;
    this.still = 0;
  }

  // ---- frame ----

  private advance(dt: number): boolean {
    let moved = this.controller.tick(dt);
    const g = this.dimGoal - this.gpu.dimming.value;
    if (Math.abs(g) > 0.002) {
      this.gpu.dimming.value += g * (1 - Math.exp(-dt / 180));
      moved = true;
    } else this.gpu.dimming.value = this.dimGoal;
    const w = this.gpu.window;
    const finer = w?.hasCohorts ? this.lod.detail(this.controller.view.yearsPerScreen) : 0;
    if (finer !== this.detail) {
      const step = dt / 420;
      this.detail = finer < this.detail || this.controller.reducedMotion ? finer : Math.min(finer, this.detail + step);
      moved = true;
    }
    const dawn = (this.mode === "day" ? 1 : 0) - this.gpu.day.value;
    if (dawn !== 0) {
      const k = this.controller.reducedMotion || Math.abs(dawn) < 0.01 ? 1 : 1 - Math.exp(-dt / 220);
      this.light(this.gpu.day.value + dawn * k);
      moved = true;
    }
    const [sx, sy] = [this.shiftGoal.x - this.shift.x, this.shiftGoal.y - this.shift.y];
    if (Math.hypot(sx, sy) > 0.4) {
      const k = this.controller.reducedMotion ? 1 : 1 - Math.exp(-dt / 210);
      this.applyShift(this.shift.x + sx * k, this.shift.y + sy * k);
      moved = true;
    }
    if (this.blend) {
      this.blend.t = Math.min(1, this.blend.t + dt / 900);
      const k = this.blend.t * this.blend.t * (3 - 2 * this.blend.t);
      const now = new Float32Array(this.blend.to.length);
      for (let i = 0; i < now.length; i++) now[i] = this.blend.from[i] + (this.blend.to[i] - this.blend.from[i]) * k;
      this.gpu.recolour(now);
      if (this.blend.t >= 1) this.blend = null;
      moved = true;
    }
    return moved;
  }

  private applyShift(x: number, y: number) {
    this.shift = { x, y };
    this.controller.offsetY = y;
    this.camera.setViewOffset(this.width, this.height, x, y, this.width, this.height);
    this.camera.updateProjectionMatrix();
  }

  private request() {
    const v = this.controller.view;
    const have = this.gpu.window ? { ...this.gpu.window } : null;
    const basis = this.wanted && !(have && have.level === this.wanted.level && have.start === this.wanted.start && have.samples === this.wanted.samples && have.metric === this.wanted.metric && have.mode === this.wanted.mode)
      ? { level: this.wanted.level, start: this.wanted.start, metric: this.wanted.metric, mode: this.wanted.mode, cohorts: this.wanted.cohorts, samples: this.wanted.samples, step: this.o.config.span.rootSpanYears / 2 ** this.wanted.level / this.o.config.span.samplesPerTile }
      : have;
    const wide = this.controller.scrubbing ? wholeHistory(this.o.config) : null;
    const holds = basis && wide && basis.level === wide.level && basis.start === wide.start && basis.samples === wide.samples && basis.metric === this.metric && basis.mode === this.mode;
    const plan = wide ? (holds ? null : wide) : planWindow(v, { metric: this.metric, mode: this.mode }, basis, this.lod, this.o.config);
    if (!plan) return;
    // Keep the same years when only the colours changed, so colours can blend in place.
    if (!wide && have && (have.metric !== this.metric || have.mode !== this.mode) && have.level === plan.level && have.samples === plan.samples) plan.start = have.start;
    this.wanted = { level: plan.level, start: plan.start, samples: plan.samples, metric: this.metric, mode: this.mode, cohorts: plan.cohorts };
    this.o.data.window({ ...plan, metric: this.metric, mode: this.mode }, (w) => this.receive(w));
  }

  private receive(w: WindowData) {
    if (this.disposed) return;
    const old = this.gpu.window;
    const recolourOnly = old && old.start === w.start && old.level === w.level && old.samples === w.samples && (old.metric !== w.metric || old.mode !== w.mode);
    const from = recolourOnly ? (this.blend ? this.blend.to : old.colours) : null;
    this.gpu.upload(w);
    this.locator.use(w);
    if (from) {
      this.blend = { from, to: w.colours, t: 0 };
      this.gpu.recolour(from);
    } else this.blend = null;
    this.replan();
    this.wake();
    if (w.complete) this.arrivals.splice(0).forEach((f) => f());
  }

  private scaleNow(v: ViewState): number {
    const { years, radius } = this.o.opened.cable;
    const at = lerpKeys(radius, 1, 0, keyAt(years, Math.min(v.focus, this.o.config.span.lastYear)));
    const narrow = Math.min(1, Math.max(0.68, this.camera.aspect / 0.64)); // leave air at the sides of a phone
    return radialScale(v, at, radius[radius.length - 1], this.o.config.geometry) * narrow;
  }

  private replan() {
    const w = this.gpu.window;
    if (!w) return;
    const { config } = this.o;
    const v = this.controller.view;
    const tier = this.governor.tier;
    const scale = this.scaleNow(v);
    const px = this.pixel();
    const detail = this.detail;
    this.plannedDetail = detail;
    this.bundles.set(detail < 0.999 ? planBundles(w, this.table, this.sceneSpec) : []);
    this.regionFibres.set(detail < 0.999 ? planRegionFibres(w, this.table, this.sceneSpec, tier.fibres) : [], tier.fibres + this.table.size);
    this.gpu.fibreCount.value = tier.fibres;
    const near = w.hasCohorts && detail > 0;
    const strands = near ? planStrands(w, this.table, config, this.sceneSpec, scale, px, tier.strands) : [];
    this.strands.set(strands);
    this.locator.onlyDrawn(strands);
    this.strandFibres.set(near ? planStrandFibres(w, this.table, config, this.sceneSpec, tier.fibres) : [], tier.fibres + 4000);
    this.highlights.set(w.hasCohorts ? planHighlights(w, this.table, config, this.sceneSpec) : []);
  }

  private pixel() {
    return this.o.config.geometry.viewHeight / this.height;
  }

  private place() {
    const v = this.controller.view;
    const g = this.o.config.geometry;
    const d = g.viewHeight / 2 / Math.tan((FOV * Math.PI) / 360);
    this.camera.position.set(0, -Math.sin(v.tilt) * d, Math.cos(v.tilt) * d);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.gpu.eye.value.copy(this.camera.position);
    const visible = v.yearsPerScreen * (1.22 + Math.abs(v.tilt) * 0.9);
    const scale = this.scaleNow(v);
    this.gpu.setView(v, scale, this.o.config.span.lastYear, visible, this.pixel());
    const w = this.gpu.window;
    this.gpu.detail.value = w?.hasCohorts ? this.detail : 0;
    this.gpu.reach.value = Math.max(0.02, (this.locator.cableRadius(Math.min(v.focus, this.o.config.span.lastYear)) ?? 1) * scale);
    return { v, scale };
  }

  draw() {
    if (this.disposed) return;
    this.request();
    const { v, scale } = this.place();
    const w = this.gpu.window;
    if (w && this.detail !== this.plannedDetail && [0, 1].some((end) => this.detail === end || this.plannedDetail === end)) this.replan();
    if (w) this.overlay(v, scale);
    this.pipeline.render();
    this.dirty = false;
    this.o.onFrame?.({ view: v, beads: this.placed, magnified: scale / this.scaleNow({ ...v, yearsPerScreen: 1e6 }), tier: this.governor.tier, raised: this.shift.y });
  }

  private projector = {
    project: (x: number, y: number, z: number) => {
      const p = new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -p.z;
      p.applyMatrix4(this.camera.projectionMatrix);
      return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height, scale: this.height / 2 / Math.tan((FOV * Math.PI) / 360) / depth };
    },
  };

  private overlay(v: ViewState, scale: number) {
    const { beads, paths } = this.sceneSpec;
    const px = this.pixel() * this.ink;
    const list: PlacedBead[] = [];
    this.placed = [];
    for (const b of beads) {
      if (Math.abs(b.year - v.focus) > v.yearsPerScreen * 0.6) continue;
      const s = this.locator.spot(b.region, b.window ?? null, b.year, v, scale);
      if (!s || s.r <= 0) continue;
      // Lift the bead to the outside of its strand, away from the cable's middle.
      const away = Math.hypot(s.x, s.z) || 1;
      const [x, z] = [s.x + (s.x / away) * s.r, s.z + (s.z / away) * s.r];
      const behind = z < -this.gpu.reach.value * 0.12;
      list.push({ x, y: s.y, z, size: b.size * px * 3.4, colour: b.colour, strength: behind ? 0.22 : 1 });
      const at = this.projector.project(x, s.y, z);
      this.placed.push({ id: b.id, x: at.x, y: at.y, label: b.label, rank: b.rank, behind });
    }
    this.beads.set(list, this.camera);
    for (const p of paths) {
      let ribbon = this.paths.get(p.id);
      if (!ribbon) {
        ribbon = new PathRibbon(this.gpu.day);
        this.paths.set(p.id, ribbon);
        this.scene.add(ribbon.mesh);
      }
      const n = PathRibbon.points;
      const pts = new Float32Array(n * 3);
      const light = new Float32Array(n);
      const stops = p.stops;
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1)) * (stops.length - 1);
        const k = Math.min(stops.length - 2, Math.floor(u));
        const f = u - k;
        const [a, b] = [stops[k], stops[k + 1] ?? stops[k]];
        const year = a.year + (b.year - a.year) * f;
        if (p.kind === "arc") {
          const s0 = this.locator.spot(a.region, a.window, a.year, v, scale);
          const s1 = this.locator.spot(b.region, b.window, b.year, v, scale);
          if (!s0 || !s1) continue;
          const lift = Math.sin(Math.PI * f) * this.gpu.reach.value * 0.95;
          const mx = s0.x + (s1.x - s0.x) * f;
          const mz = s0.z + (s1.z - s0.z) * f;
          const away = Math.hypot(mx, mz) || 1;
          pts.set([mx + (mx / away) * lift, s0.y + (s1.y - s0.y) * f, mz + (mz / away) * lift + lift * 0.4], i * 3);
          light[i] = 0.9;
        } else {
          const s0 = this.locator.spot(a.region, a.window, year, v, scale);
          const s1 = this.locator.spot(b.region, b.window, year, v, scale);
          if (!s0 || !s1) continue;
          const t = Math.min(1, Math.max(0, (f - 0.22) / 0.56));
          const m = t * t * (3 - 2 * t);
          const z = s0.z + (s1.z - s0.z) * m;
          pts.set([s0.x + (s1.x - s0.x) * m, s0.y, z], i * 3);
          light[i] = z < 0 ? 0.55 : 1;
        }
      }
      ribbon.set(pts, light, p.width * px * 3.2, p.colour, this.camera.position);
    }
  }

  private tap(clientX: number, clientY: number) {
    const r = this.o.canvas.getBoundingClientRect();
    const [x, y] = [clientX - r.left, clientY - r.top];
    let near: { id: string; d: number } | null = null;
    for (const b of this.placed) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (!b.behind && d < 20 && (!near || d < near.d)) near = { id: b.id, d };
    }
    if (near) this.o.onBead?.(near.id);
    else this.o.onPick?.(this.pick(x, y));
  }

  /** What is drawn at a point, in canvas pixels. */
  pick(x: number, y: number): Hit | null {
    const { v, scale } = this.place();
    return this.locator.pick(x, y, v, scale, this.projector, this.gpu.detail.value > 0.5);
  }

  /** Reads which strand the GPU really drew at each point: [region, slot] or null. Tests compare it with `pick`. */
  async drawnAt(points: readonly { x: number; y: number }[]): Promise<([number, number] | null)[]> {
    this.place();
    const target = new THREE.RenderTarget(this.width, this.height, { type: THREE.UnsignedByteType, samples: 0 });
    const others = this.scene.children.filter((c) => c !== this.bundles.mesh && c !== this.strands.mesh).map((c) => ({ c, on: c.visible }));
    const background = this.scene.backgroundNode;
    others.forEach((o) => (o.c.visible = false));
    this.scene.backgroundNode = null;
    this.bundles.showIds(true);
    this.strands.showIds(true);
    try {
      this.renderer.setRenderTarget(target);
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.render(this.scene, this.camera);
      const px = (await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, this.width, this.height)) as Uint8Array;
      const stride = px.length / this.height;
      return points.map(({ x, y }) => {
        const row = this.backend === "webgpu" ? Math.round(y) : this.height - 1 - Math.round(y);
        const i = row * stride + Math.round(x) * 4;
        return px[i + 2] > 127 ? [px[i], px[i + 1]] : null;
      });
    } finally {
      this.renderer.setRenderTarget(null);
      this.bundles.showIds(false);
      this.strands.showIds(false);
      others.forEach((o) => (o.c.visible = o.on));
      this.scene.backgroundNode = background;
      target.dispose();
      this.wake();
    }
  }

  /** Where a strand is on screen, for tests and for interface callouts. */
  locate(region: number, window: number | null, year: Year) {
    const { v, scale } = this.place();
    const s = this.locator.spot(region, window, year, v, scale);
    return s && { ...this.projector.project(s.x, s.y, s.z), r: s.r, z: s.z };
  }

  // ---- size and quality ----

  private fit() {
    const box = (this.o.canvas.parentElement ?? this.o.canvas).getBoundingClientRect();
    this.width = Math.max(1, Math.round(box.width));
    this.height = Math.max(1, Math.round(box.height));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.aspect.value = this.camera.aspect;
    this.applyShift(this.shift.x, this.shift.y);
    this.wake();
  }

  private applyTier(t: QualityTier) {
    this.renderer.setPixelRatio(Math.min(t.pixelRatio, Math.max(devicePixelRatio, 1) * 1.0));
    this.pipeline.outputNode = (t.bloom ? this.bloomPass : this.plainPass) as never;
    this.pipeline.needsUpdate = true;
    this.replan();
    this.wake();
  }

  /** Waits for the finest data for the current view, then draws it. */
  async settled(timeoutMs = 8000): Promise<void> {
    this.request();
    const w = this.gpu.window;
    const got = w && this.wanted && w.complete && w.level === this.wanted.level && w.start === this.wanted.start && w.samples === this.wanted.samples && w.metric === this.wanted.metric && w.mode === this.wanted.mode;
    if (!got) await Promise.race([new Promise<void>((ok) => this.arrivals.push(ok)), new Promise<void>((ok) => setTimeout(ok, timeoutMs))]);
    if (this.blend) {
      this.gpu.recolour(this.blend.to);
      this.blend = null;
    }
    this.gpu.dimming.value = this.dimGoal;
    this.light(this.mode === "day" ? 1 : 0);
    this.detail = this.gpu.window?.hasCohorts ? this.lod.detail(this.controller.view.yearsPerScreen) : 0;
    this.replan();
    this.draw();
  }

  /**
   * Renders the current view at any size, in overlapping tiles so posters are not limited by the screen
   * or by the GPU's largest texture. `progress` runs 0 to 1.
   */
  async capture(width: number, height: number, o: { view?: ViewState; progress?: (p: number) => void } = {}): Promise<HTMLCanvasElement> {
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d")!;
    const keep = { w: this.width, h: this.height, ratio: this.renderer.getPixelRatio(), aspect: this.camera.aspect };
    const whole = Math.max(width, height) <= 2048;
    const tile = whole ? 2048 : 1536;
    const pad = whole ? 0 : 128;
    const cols = Math.ceil(width / tile);
    const rows = Math.ceil(height / tile);
    const back = this.controller.view;
    this.capturing = true;
    if (o.view) this.controller.view = o.view;
    try {
      await this.settled();
      this.height = height;
      this.width = width;
      this.camera.aspect = width / height;
      this.aspect.value = this.camera.aspect;
      this.renderer.setPixelRatio(1);
      this.ink = Math.max(1, height / 900);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * tile;
          const y = r * tile;
          const w = Math.min(tile, width - x);
          const h = Math.min(tile, height - y);
          await nextFrame(); // Three.js redraws a scene pass only once per animation frame
          this.renderer.setSize(w + pad * 2, h + pad * 2, false);
          this.tile.value.set((x - pad) / width, (y - pad) / height, (w + pad * 2) / width, (h + pad * 2) / height);
          this.camera.setViewOffset(width, height, x - pad, y - pad, w + pad * 2, h + pad * 2);
          this.camera.updateProjectionMatrix();
          const { v, scale } = this.place();
          this.gpu.px.value = (this.o.config.geometry.viewHeight / height) * Math.max(1, height / 1400);
          this.overlay(v, scale);
          this.pipeline.render();
          ctx.drawImage(this.o.canvas, pad, pad, w, h, x, y, w, h);
          o.progress?.((r * cols + c + 1) / (rows * cols));
        }
      }
    } finally {
      this.capturing = false;
      this.ink = 1;
      this.tile.value.set(0, 0, 1, 1);
      this.controller.view = back;
      this.camera.clearViewOffset();
      this.width = keep.w;
      this.height = keep.h;
      this.renderer.setPixelRatio(keep.ratio);
      this.fit();
      this.draw();
    }
    return out;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.controller.dispose();
    for (const l of [this.bundles, this.strands, this.highlights, this.regionFibres, this.strandFibres, this.beads, ...this.paths.values()]) l.dispose();
    this.renderer.dispose();
  }
}
