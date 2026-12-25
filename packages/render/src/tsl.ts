/**
 * Three.js Shading Language with loose types. The published typings cannot follow swizzles and mixed
 * node maths, so shader code uses `N` and everything around it stays strictly typed.
 */
import * as untyped from "three/tsl";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
export const T = untyped as unknown as Record<string, N>;
