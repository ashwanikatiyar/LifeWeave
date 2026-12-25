/**
 * Three.js Shading Language with loose types. The published typings cannot follow swizzles and mixed
 * node maths, so shader code uses `N` and everything around it stays strictly typed.
 */
import * as untyped from "three/tsl";
import * as THREE from "three/webgpu";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
export const T = untyped as unknown as Record<string, N>;

/**
 * One blend for both modes. Shaders return colour already multiplied by strength, and `strength * day` as
 * alpha: with alpha 0 that adds light to a dark ground, with full alpha it covers a light one.
 */
export function glowOrInk(m: THREE.Material): void {
  m.transparent = true;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
}
