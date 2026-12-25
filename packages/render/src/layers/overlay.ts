/** Beads, threads and arcs. Few of them, so they are placed on the CPU from the same maths as picking. */
import * as THREE from "three/webgpu";
import { glowOrInk, T, type N } from "../tsl.ts";

export interface PlacedBead {
  x: number;
  y: number;
  z: number;
  size: number;
  colour: readonly [number, number, number];
  strength: number;
}

export class BeadLayer {
  readonly mesh: THREE.Mesh;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();

  /** The camera's own axes, so beads always face the viewer. */
  private readonly right: N = T.uniform(new THREE.Vector3(1, 0, 0));
  private readonly up: N = T.uniform(new THREE.Vector3(0, 1, 0));

  constructor(day: N, readonly capacity = 160) {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.geometry.setIndex(quad.getIndex());
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.geometry.setAttribute("aAt", this.at);
    this.geometry.setAttribute("aTint", this.tint);
    this.geometry.instanceCount = 0;
    const { attribute, positionLocal, varying, vec4, length, smoothstep, exp, float, Fn } = T;
    const m = new THREE.MeshBasicNodeMaterial();
    const at: N = attribute("aAt", "vec4");
    const tint: N = varying(attribute("aTint", "vec4"), "beadTint");
    const uv: N = varying(T.positionGeometry.xy, "beadUv"); // positionLocal has already been moved by then
    m.positionNode = at.xyz.add(this.right.mul(positionLocal.x.mul(at.w))).add(this.up.mul(positionLocal.y.mul(at.w)));
    m.colorNode = Fn(() => {
      const d = length(uv).toVar();
      const core = smoothstep(0.34, 0.2, d);
      const halo = exp(d.mul(d).mul(-7)).mul(0.5).mul(smoothstep(1, 0.6, d));
      const white = smoothstep(0.24, 0.05, d).mul(0.65);
      const night = vec4(tint.rgb.mul(core.add(halo)).add(float(1).mul(white)).mul(tint.a), 0);
      // By day: a solid bead with a dark rim and a pale heart.
      const body = smoothstep(0.4, 0.34, d);
      const cover = body.add(halo.mul(0.5)).clamp(0, 1).mul(tint.a);
      const rim = smoothstep(0.22, 0.34, d);
      const ink = T.mix(tint.rgb.mul(0.78), tint.rgb.mul(0.2), rim).add(white.mul(0.75));
      return T.mix(night, vec4(ink.mul(cover), cover), day);
    })();
    glowOrInk(m);
    m.depthTest = m.depthWrite = false;
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
  }

  set(list: readonly PlacedBead[], camera: THREE.Camera): void {
    camera.matrixWorld.extractBasis(this.right.value, this.up.value, new THREE.Vector3());
    const n = Math.min(list.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const b = list[i];
      this.at.array.set([b.x, b.y, b.z, b.size], i * 4);
      this.tint.array.set([...b.colour, b.strength], i * 4);
    }
    this.at.needsUpdate = this.tint.needsUpdate = true;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }

  dispose() {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const POINTS = 180;

/** One glowing ribbon through space, rebuilt each frame it moves. */
export class PathRibbon {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly light: THREE.BufferAttribute;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly tint: N = T.uniform(new THREE.Color(1, 1, 1));

  constructor(day: N) {
    this.pos = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3);
    this.light = new THREE.BufferAttribute(new Float32Array(POINTS * 4), 2);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.light.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("position", this.pos);
    this.geometry.setAttribute("aLight", this.light);
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geometry.setIndex(index);
    const { attribute, varying, vec4, exp, vec3, Fn } = T;
    const m = new THREE.MeshBasicNodeMaterial();
    const l: N = varying(attribute("aLight", "vec2"), "pathLight");
    m.colorNode = Fn(() => {
      const d = l.x.mul(l.x);
      const core = exp(d.mul(-26));
      const glow = exp(d.mul(-4.5)).mul(0.3);
      const night = vec4(this.tint.mul(core.add(glow)).add(vec3(1).mul(core.mul(0.35))).mul(l.y), 0);
      // By day: a solid thread on a pale edge, so it reads over strands of any colour.
      const line = T.smoothstep(0.42, 0.3, T.abs(l.x));
      const edge = T.smoothstep(0.72, 0.5, T.abs(l.x));
      const cover = edge.mul(0.85).mul(l.y);
      return T.mix(night, vec4(T.mix(vec3(1), this.tint, line).mul(cover), cover), day);
    })();
    glowOrInk(m);
    m.depthTest = m.depthWrite = false;
    m.side = THREE.DoubleSide;
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  static readonly points = POINTS;

  /** xyz triples, a strength per point, half-width in world units, and where the camera is. */
  set(points: Float32Array, strength: Float32Array, width: number, colour: readonly [number, number, number], eye: THREE.Vector3): void {
    this.tint.value.setRGB(...colour);
    const p = this.pos.array as Float32Array;
    const l = this.light.array as Float32Array;
    for (let i = 0; i < POINTS; i++) {
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(POINTS - 1, i + 1) * 3;
      const [tx, ty, tz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]];
      const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
      const [vx, vy, vz] = [eye.x - x, eye.y - y, eye.z - z];
      let [sx, sy, sz] = [ty * vz - tz * vy, tz * vx - tx * vz, tx * vy - ty * vx];
      const n = width / (Math.hypot(sx, sy, sz) || 1);
      [sx, sy, sz] = [sx * n, sy * n, sz * n];
      p.set([x - sx, y - sy, z - sz, x + sx, y + sy, z + sz], i * 6);
      l.set([-1, strength[i], 1, strength[i]], i * 4);
    }
    this.pos.needsUpdate = this.light.needsUpdate = true;
    this.mesh.visible = true;
  }

  dispose() {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
