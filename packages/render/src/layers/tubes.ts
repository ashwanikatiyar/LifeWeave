/** Solid strands with a silk sheen: whole countries, single generations, and the highlighted ones on top. */
import * as THREE from "three/webgpu";
import { shaderLibrary, type GpuState } from "../gpu-state.ts";
import { T, type N } from "../tsl.ts";

export type TubeKind = "bundle" | "strand" | "highlight";

/** One tube to draw. Years are relative to the window start. */
export interface TubeInstance {
  rope: number;
  region: number;
  strandRow: number;
  /** Birth window, for single generations. */
  window?: number;
  from: number;
  to: number;
  seed: number;
  /** 1 = keep its light when the rest dims. */
  kept: number;
}

/** A unit tube: x runs along the strand, y around it. The vertex shader bends it into place. */
function unitTube(rings: number, sides: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const pos = new Float32Array((rings + 1) * (sides + 1) * 3);
  const index: number[] = [];
  for (let r = 0, p = 0; r <= rings; r++) for (let s = 0; s <= sides; s++) pos.set([r / rings, s / sides, 0], 3 * p++);
  const w = sides + 1;
  for (let r = 0; r < rings; r++) for (let s = 0; s < sides; s++) index.push(r * w + s, r * w + s + 1, (r + 1) * w + s, r * w + s + 1, (r + 1) * w + s + 1, (r + 1) * w + s);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

export class TubeLayer {
  readonly mesh: THREE.Mesh;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.InstancedBufferGeometry;

  private readonly look: THREE.Material;
  private ids: THREE.Material | null = null;

  constructor(private readonly kind: TubeKind, private readonly state: GpuState, readonly capacity: number, rings: number, sides: number) {
    this.geometry = unitTube(rings, sides);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.geometry.setAttribute("aTube", this.a);
    this.geometry.setAttribute("aLook", this.b);
    this.geometry.instanceCount = 0;
    this.look = material(kind, state);
    this.mesh = new THREE.Mesh(this.geometry, this.look);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = kind === "highlight" ? 5 : 0;
    this.mesh.visible = false;
  }

  set(list: readonly TubeInstance[]): void {
    const n = Math.min(list.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const t = list[i];
      this.a.array.set([t.region, t.strandRow, t.from, t.to], i * 4);
      this.b.array.set([t.rope, t.seed, t.kept, this.kind === "bundle" ? 0 : 1], i * 4);
    }
    this.a.needsUpdate = this.b.needsUpdate = true;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }

  /** Swaps shading for flat identity colours, to check picking against the picture. */
  showIds(on: boolean): void {
    if (on) this.ids ??= material(this.kind, this.state, true);
    this.mesh.material = on ? this.ids! : this.look;
  }

  get count() {
    return this.geometry.instanceCount;
  }

  dispose() {
    this.geometry.dispose();
    this.look.dispose();
    this.ids?.dispose();
  }
}

function material(kind: TubeKind, g: GpuState, ids = false): THREE.Material {
  const { Fn, attribute, positionLocal, varying, mix, vec3, float, cos, sin, max, min, step, smoothstep, fwidth, fract, floor, mod, dot, normalize, pow, abs, cameraPosition } = T;
  const lib = shaderLibrary(g);
  const TAU = Math.PI * 2;
  const m = new THREE.MeshBasicNodeMaterial();
  const tube: N = attribute("aTube", "vec4");
  const look: N = attribute("aLook", "vec4");

  const vNormal: N = varying(vec3(), "tubeNormal");
  const vTangent: N = varying(vec3(), "tubeTangent");
  const vWorld: N = varying(vec3(), "tubeWorld");
  const vColour: N = varying(vec3(), "tubeColour");
  /** around, along, pixels across, light kept */
  const vCoat: N = varying(T.vec4(), "tubeCoat");
  const vSeed: N = varying(float(), "tubeSeed");

  m.positionNode = Fn(() => {
    const lo = max(tube.z, g.from).toVar();
    const hi = min(min(tube.w, g.to), g.end).toVar();
    const alive = step(lo, hi);
    const year = mix(lo, hi, positionLocal.x).toVar();
    const s = lib.strand(year, look.x, tube.x, kind === "bundle" ? null : tube.y);
    const around = positionLocal.y.mul(TAU).toVar();
    // Turn the cross-section with the strand so its fibres run along it.
    const turn = around.add(s.dy.mul(g.twist.z)).toVar();
    const out = vec3(cos(turn), 0, sin(turn)).toVar();
    const thin = step(1e-7, s.radius);
    // Countries melt into their generations as the view comes closer.
    const morph = kind === "bundle" ? mix(1, 0.45, g.detail) : kind === "strand" ? mix(0.55, 1, g.detail) : float(1.04);
    const radius = max(s.radius.mul(morph), g.px.mul(kind === "highlight" ? 1.1 : 0.42)).mul(thin).mul(alive);
    const p = s.position.add(out.mul(radius)).toVar();
    vNormal.assign(out);
    vTangent.assign(s.tangent);
    vWorld.assign(p);
    vColour.assign(lib.sampleAt(g.colours, tube.x, s.x).rgb);
    vCoat.assign(T.vec4(positionLocal.y, s.dy, radius.div(g.px), mix(1, max(look.z, g.dimTo), g.dimming)));
    vSeed.assign(look.y);
    return p;
  })();

  /** Smooth noise around the strand; wraps at `count` so there is no seam. */
  const grain = (count: number, offset: number): N => {
    const x = vCoat.x.mul(count).add(vCoat.y.mul((g.geometry.twist.strand * count) / TAU)).add(vSeed.mul(count)).toVar();
    const h = (n: N) => fract(sin(mod(n, count).add(offset).add(vSeed.mul(17)).mul(78.233)).mul(43758.5453));
    const f = fract(x);
    const v = mix(h(floor(x)), h(floor(x).add(1)), f.mul(f).mul(float(3).sub(f.mul(2))));
    return mix(v, 0.5, smoothstep(0.35, 0.95, fwidth(x))); // fade before it can shimmer
  };

  m.colorNode = Fn(() => {
    const fine = grain(23, 1.7);
    const finer = grain(61, 9.2);
    const fibre = fine.mul(0.55).add(finer.mul(0.45)).toVar();
    const n0 = normalize(vNormal).toVar();
    const t = normalize(vTangent).toVar();
    const view = normalize(cameraPosition.sub(vWorld)).toVar();
    // Fibres tip the light a little, as strands of silk do.
    const side = T.cross(n0, t).toVar();
    const n = normalize(n0.add(side.mul(fibre.sub(0.5).mul(0.9)))).toVar();
    const lamp = normalize(vec3(-0.45, 0.55, 0.75));
    const rimLamp = normalize(vec3(0.85, -0.1, -0.35));
    const wrap = dot(n, lamp).mul(0.62).add(0.38).clamp(0, 1).toVar();
    // Highlights run across the fibre direction (Kajiya-Kay), one tight and one broad.
    const half = normalize(lamp.add(view));
    const th = dot(normalize(t.add(n.mul(fibre.sub(0.5).mul(0.34)))), half);
    const gloss = pow(max(float(1).sub(th.mul(th)), 0).sqrt(), 38).mul(wrap).toVar();
    const sheen = pow(max(float(1).sub(th.mul(th)), 0).sqrt(), 9).mul(wrap);
    const edge = pow(max(float(1).sub(abs(dot(n0, view))), 0), 2.4).toVar();
    const rim = max(dot(n, rimLamp), 0).mul(edge);
    const depth = smoothstep(g.reach.negate(), g.reach.mul(0.8), vWorld.z);
    const tone = vSeed.mul(0.34).add(0.84); // neighbours in time are told apart by a small shift in brightness
    const base = vColour.mul(tone).toVar();
    let lit = base.mul(wrap.mul(0.82).add(0.2)).mul(fibre.mul(0.7).add(0.62));
    lit = lit.add(base.mul(sheen.mul(0.22)));
    lit = lit.add(mix(base, vec3(1), 0.45).mul(gloss.mul(0.42)));
    lit = lit.add(base.mul(rim.mul(0.55)));
    lit = lit.add(base.mul(edge.mul(g.theme.strandGlow)));
    lit = lit.mul(mix(0.34, 1.12, depth));
    if (kind === "highlight") lit = mix(base, g.you, 0.12).mul(wrap.mul(0.8).add(0.3)).mul(fibre.mul(0.95).add(0.5)).add(mix(base, vec3(1), 0.5).mul(gloss.mul(0.4))).add(g.you.mul(edge.mul(0.7)));
    else lit = lit.mul(vCoat.w);
    // Strands thinner than a pixel give up light instead of flickering.
    const thin = vCoat.z.div(0.42).clamp(0.6, 1).toVar();
    const night = lit.mul(thin);

    // By day the same silk is drawn as a dyed thread: shaded in its own colour, fading into the paper.
    let dyed = base.mul(wrap.mul(0.62).add(0.5)).mul(fibre.mul(0.62).add(0.7));
    dyed = dyed.add(mix(base, vec3(1), 0.7).mul(gloss.mul(0.26))).add(base.mul(sheen.mul(0.12)));
    dyed = dyed.mul(mix(1, 0.62, edge)).mul(mix(0.82, 1.03, depth));
    if (kind === "highlight") dyed = mix(dyed.mul(1.35), g.you, edge.mul(0.95).clamp(0, 1));
    else dyed = mix(g.paper, dyed, vCoat.w.mul(mix(0.7, 1, depth)).mul(thin));
    return T.vec4(mix(night, dyed, g.day), 1);
  })();
  if (ids) {
    const row: N = varying(tube.y, "tubeRow");
    const region: N = varying(tube.x, "tubeRegion");
    const slot = kind === "bundle" ? float(0) : row.add(0.5).floor().mod(g.slots);
    m.colorNode = T.vec4(region.div(255), slot.div(255), 1, 1);
  }

  if (kind === "highlight") {
    m.depthTest = false; // its front faces are drawn over everything, so it is never lost inside the cable
    m.depthWrite = false;
    m.transparent = true;
    m.opacityNode = g.dimming;
  }
  m.side = THREE.FrontSide;
  return m;
}
