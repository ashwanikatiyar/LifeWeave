/** Fine glowing threads over the strands: they carry the light at the edges and the frayed open end. */
import * as THREE from "three/webgpu";
import { shaderLibrary, type GpuState } from "../gpu-state.ts";
import { glowOrInk, T, type N } from "../tsl.ts";

export interface FibreInstance {
  rope: number;
  region: number;
  /** -1 = follows the whole country. */
  strandRow: number;
  from: number;
  to: number;
  seed: number;
  seed2: number;
  kept: number;
}

function unitRibbon(segments: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const pos = new Float32Array((segments + 1) * 6);
  const index: number[] = [];
  for (let i = 0; i <= segments; i++) pos.set([i / segments, -1, 0, i / segments, 1, 0], i * 6);
  for (let i = 0; i < segments; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

export class FibreLayer {
  readonly mesh: THREE.Mesh;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private planned = 0;

  constructor(private readonly perStrand: boolean, state: GpuState, readonly capacity: number, segments: number) {
    this.geometry = unitRibbon(segments);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.geometry.setAttribute("aFibre", this.a);
    this.geometry.setAttribute("aSeed", this.b);
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, material(perStrand, state));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** The list is ordered so that any leading part of it is a fair sample: limits only shorten it. */
  set(list: readonly FibreInstance[], limit: number): void {
    const n = Math.min(list.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const f = list[i];
      this.a.array.set([f.region, f.strandRow, f.from, f.to], i * 4);
      this.b.array.set([f.rope, f.seed, f.seed2, f.kept], i * 4);
    }
    this.a.needsUpdate = this.b.needsUpdate = true;
    this.planned = n;
    this.limit(limit);
  }

  limit(n: number): void {
    this.geometry.instanceCount = Math.min(n, this.planned);
    this.mesh.visible = this.geometry.instanceCount > 0;
  }

  show(on: boolean): void {
    this.mesh.visible = on && this.geometry.instanceCount > 0;
  }

  dispose() {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

function material(perStrand: boolean, g: GpuState): THREE.Material {
  const { Fn, attribute, positionLocal, varying, mix, vec3, vec4, float, cos, sin, max, min, step, smoothstep, fract, cross, normalize, pow, cameraPosition } = T;
  const lib = shaderLibrary(g);
  const TAU = Math.PI * 2;
  const m = new THREE.MeshBasicNodeMaterial();
  const at: N = attribute("aFibre", "vec4");
  const seed: N = attribute("aSeed", "vec4");
  const vLight: N = varying(vec4(), "fibreLight");
  const vAcross: N = varying(float(), "fibreAcross");

  m.positionNode = Fn(() => {
    const lo = max(at.z, g.from).toVar();
    // Fibres of the living run on past the last data year and fray: the cable is not finished.
    const reachesEnd = step(g.end.sub(0.5), at.w);
    const tail = g.open.mul(seed.y.mul(0.75).add(0.25)).mul(reachesEnd);
    const hi = min(min(at.w, g.end).add(tail), g.to).toVar();
    const alive = step(lo, hi);
    const year = mix(lo, hi, positionLocal.x).toVar();
    const s = lib.strand(year, seed.x, at.x, perStrand ? at.y : null);
    const beyond = year.sub(g.end).div(g.open).clamp(0, 1).toVar();
    const r3 = fract(seed.y.mul(91.7).add(seed.z.mul(13.3))).toVar();
    const stray = step(0.965, r3);
    const angle = seed.y.mul(TAU).add(s.dy.mul(g.strandTwist.mul(mix(0.75, 1.15, seed.z)))).add(sin(s.dy.mul(1.7).add(seed.z.mul(TAU))).mul(0.35)).toVar();
    const lift = mix(0.93, 1.07, seed.z).add(stray.mul(0.16).mul(sin(s.dy.mul(0.9).add(seed.y.mul(40))).add(1))).add(pow(beyond, 1.4).mul(g.geometry.openEnd.splay).mul(r3.mul(1.6)));
    const morph = perStrand ? mix(0.55, 1, g.detail) : mix(1, 0.6, g.detail);
    const radius = max(s.radius.mul(morph), g.px.mul(0.5)).toVar();
    const p = s.position.add(vec3(cos(angle), 0, sin(angle)).mul(radius.mul(lift))).toVar();
    const view = normalize(cameraPosition.sub(p));
    const side = normalize(cross(s.tangent, view));
    const present = step(1e-7, s.radius).mul(alive);
    const width = max(g.px.mul(0.62), radius.mul(0.011)).mul(present);
    const ends = smoothstep(0, 0.04, positionLocal.x).mul(perStrand ? smoothstep(1, 0.94, positionLocal.x).max(reachesEnd) : 1);
    const shown = perStrand ? g.detail : float(1).sub(g.detail);
    // A slow shimmer along each fibre, fixed to the strand.
    const spark = sin(s.dy.mul(2.3).add(seed.y.mul(160))).mul(0.5).add(0.5);
    const strength = seed.z.mul(0.75).add(0.3).mul(spark.mul(0.55).add(0.6)).mul(ends).mul(shown).mul(pow(max(float(1).sub(beyond), 0), 1.5));
    const depth = smoothstep(g.reach.negate(), g.reach.mul(0.7), p.z).mul(0.8).add(0.2);
    // Hundreds of fibres can cross one pixel where the cable is thin, so they share the light out.
    const crowd = s.cable.div(g.px).mul(4.5).div(g.fibreCount.mul(perStrand ? 0.16 : 1)).clamp(0.004, 1);
    vLight.assign(vec4(lib.sampleAt(g.colours, at.x, s.x).rgb, strength.mul(depth).mul(crowd).mul(mix(1, max(seed.w, g.dimTo.mul(0.6)), g.dimming))));
    vAcross.assign(positionLocal.y);
    return p.add(side.mul(width.mul(positionLocal.y)));
  })();

  m.colorNode = Fn(() => {
    const soft = float(1).sub(vAcross.mul(vAcross));
    const night = vec4(vLight.rgb.mul(vLight.a).mul(soft).mul(g.theme.fibreGlow), 0);
    const cover = vLight.a.mul(soft).mul(0.5).clamp(0, 0.8);
    const day = vec4(vLight.rgb.mul(0.5).mul(cover), cover);
    return mix(night, day, g.day);
  })();
  glowOrInk(m);
  m.depthWrite = false;
  m.side = THREE.DoubleSide;
  return m;
}
