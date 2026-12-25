import { useSyncExternalStore } from "react";
import type { AppState, FeatureContext } from "./contract.ts";

/** Reads one part of the app state; re-renders only when it changes. */
export function useApp<T>(ctx: Pick<FeatureContext, "store">, pick: (s: AppState) => T): T {
  const get = () => pick(ctx.store.getState());
  return useSyncExternalStore(ctx.store.subscribe, get, get);
}
