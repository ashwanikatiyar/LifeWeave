/** Textures and uniforms every layer reads. One window of time is on the GPU at once. */
import type { WindowData } from "@lifeweave/data";
import { oklchToLinear, themeFor, yScale, type GeometryConfig, type ThemeConfig, type ViewState } from "@lifeweave/domain";
import * as THREE from "three/webgpu";
import { T, type N } from "./tsl.ts";

const TAU = Math.PI * 2;

function dataTexture(width: number, height: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Float32Array(width * height * 4), width, height, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export class GpuState {
  readonly ropes: THREE.DataTexture;
  readonly regions: THREE.DataTexture;
  readonly strands: THREE.DataTexture;
  readonly colours: THREE.DataTexture;
  window: WindowData | null = null;

  readonly focus: N = T.uniform(0);
  readonly step: N = T.uniform(1);
  readonly samples: N = T.uniform(2);
  readonly yScale: N = T.uniform(1);
  readonly scale: N = T.uniform(1);
  readonly twist: N;
  readonly phase: N = T.uniform(new THREE.Vector3());
  readonly strandTwist: N;
  /** Visible years, relative to the window start. */
  readonly from: N = T.uniform(0);
  readonly to: N = T.uniform(1);
  readonly end: N = T.uniform(1);
  readonly open: N = T.uniform(1);
  /** World size of one pixel at the cable's axis. */
  readonly px: N = T.uniform(0.01);
  /** 0 = whole countries, 1 = single generations. */
  readonly detail: N = T.uniform(0);
  /** 0 = nothing singled out, 1 = everything else dimmed. */
  readonly dimming: N = T.uniform(0);
  readonly reach: N = T.uniform(1);
  readonly eye: N = T.uniform(new THREE.Vector3(0, 0, 20));
  /** How many fibres are drawn: their light is shared out where the cable is thin. */
  readonly fibreCount: N = T.uniform(1);
  readonly dimTo: N;
  readonly you: N;
  /** 0 = night, 1 = day. Night adds light to darkness; day lays ink on paper. */
  readonly day: N = T.uniform(0);
  /** What strands fade towards by day. */
  readonly paper: N = T.uniform(new THREE.Color(1, 1, 1));

  constructor(near: number, wide: number, readonly regionCount: number, ropeCount: number, readonly slots: number, readonly geometry: GeometryConfig, readonly theme: ThemeConfig) {
    const width = Math.max(near, wide);
    this.ropes = dataTexture(width, ropeCount);
    this.regions = dataTexture(width, regionCount);
    this.strands = dataTexture(near, regionCount * slots);
    this.colours = dataTexture(width, regionCount);
    const t = geometry.twist;
    this.twist = T.uniform(new THREE.Vector3(t.cable, t.rope, t.bundle));
    this.strandTwist = T.uniform(t.strand);
    this.dimTo = T.uniform(theme.dim);
    this.you = T.uniform(new THREE.Color());
    this.paper.value.setRGB(...oklchToLinear(themeFor(theme, "day").background.top));
    this.setDay(0);
  }

  /** Moves between night (0) and day (1). */
  setDay(k: number): void {
    const [a, b] = [themeFor(this.theme, "night"), themeFor(this.theme, "day")];
    const colour = (t: ThemeConfig) => new THREE.Color().setRGB(...oklchToLinear(t.you));
    this.day.value = k;
    this.dimTo.value = a.dim + (b.dim - a.dim) * k;
    this.you.value.copy(colour(a)).lerp(colour(b), k);
  }

  private put(t: THREE.DataTexture, data: Float32Array, w: WindowData): void {
      const into = t.image.data as unknown as Float32Array;
      const [from, to] = [w.samples * 4, t.image.width * 4]; // a window can be narrower than the texture
      if (from === to) into.set(data);
      else for (let row = 0; row * from < data.length; row++) into.set(data.subarray(row * from, (row + 1) * from), row * to);
      t.needsUpdate = true;
  }

  upload(w: WindowData): void {
    this.put(this.ropes, w.ropes, w);
    this.put(this.regions, w.regions, w);
    this.put(this.colours, w.colours, w);
    if (w.hasCohorts) this.put(this.strands, w.strands, w);
    this.window = w;
    this.step.value = w.step;
    this.samples.value = w.samples;
  }

  recolour(colours: Float32Array): void {
    if (this.window) this.put(this.colours, colours, this.window);
  }

  /** Copies the view into uniforms. Angles are wrapped here so shaders never see large numbers. */
  setView(v: ViewState, scale: number, lastYear: number, visible: number, px: number): void {
    const start = this.window?.start ?? 0;
    this.focus.value = v.focus - start;
    this.yScale.value = yScale(v, this.geometry);
    this.scale.value = scale;
    this.phase.value.set(...(v.phase.map((p) => (p + v.rotation) % TAU) as [number, number, number]));
    this.from.value = v.focus - start - visible / 2;
    this.to.value = v.focus - start + visible / 2;
    this.end.value = lastYear + 0.999 - start;
    this.open.value = this.geometry.openEnd.years * v.yearsPerScreen;
    this.px.value = px;
  }
}

/** Shader functions shared by every layer. `strandCentre` in @lifeweave/domain/helix.ts is the reference. */
export function shaderLibrary(g: GpuState) {
  const { ivec2, int, vec2, vec3, float, mix, textureLoad, clamp, cos, sin } = T;

  const sampleAt = (tex: THREE.DataTexture, row: N, x: N): N => {
    const i = x.floor();
    const a = textureLoad(tex, ivec2(int(i), int(row)));
    const b = textureLoad(tex, ivec2(int(i).add(1), int(row)));
    return mix(a, b, x.sub(i));
  };
  /** Sample coordinate of a year; years past the last data year hold its values. */
  const coord = (year: N): N => clamp(year.min(g.end), 0, g.samples.sub(1.001).mul(g.step)).div(g.step);
  const rotate = (v: N, a: N): N => vec2(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))));

  /** Centre, direction and radius of a country (strandRow < 0) or one generation at a year. */
  const strand = (year: N, ropeRow: N, regionRow: N, strandRow: N | null) => {
    const x = coord(year).toVar();
    const dy = year.sub(g.focus).mul(g.yScale).toVar();
    const angle = g.twist.mul(dy).add(g.phase).toVar();
    const region = sampleAt(g.regions, regionRow, x).toVar();
    const rope = sampleAt(g.ropes, ropeRow, x).toVar();
    const a = rotate(rope.xy, angle.x).toVar();
    const b = rotate(region.xy, angle.y).toVar();
    let centre = a.add(b);
    let turn = vec2(a.y.negate(), a.x).mul(g.twist.x).add(vec2(b.y.negate(), b.x).mul(g.twist.y));
    let radius = region.z;
    if (strandRow) {
      const s = sampleAt(g.strands, strandRow, x).toVar();
      const c = rotate(s.xy, angle.z).toVar();
      centre = centre.add(c);
      turn = turn.add(vec2(c.y.negate(), c.x).mul(g.twist.z));
      radius = s.z;
    }
    const p = centre.mul(g.scale).toVar();
    const d = turn.mul(g.scale).toVar();
    return { position: vec3(p.x, dy, p.y), tangent: vec3(d.x, 1, d.y).normalize(), radius: radius.mul(g.scale), cable: rope.w.mul(g.scale), dy, x };
  };

  return { sampleAt, coord, rotate, strand };
}
