import type { Mode } from "@lifeweave/domain";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { AppState } from "./contract.ts";

export const createAppStore = (metric: string, mode: Mode = "night"): StoreApi<AppState> =>
  createStore<AppState>(() => ({ person: null, panel: null, metric, mode, selection: null, eventId: null, intro: true, playing: false, toast: null, own: {} }));

export function patchOwn(store: StoreApi<AppState>, id: string, initial: object, patch: object) {
  store.setState((s) => ({ own: { ...s.own, [id]: { ...initial, ...(s.own[id] as object | undefined), ...patch } } }));
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function toast(store: StoreApi<AppState>, message: string) {
  clearTimeout(timer);
  store.setState({ toast: message });
  timer = setTimeout(() => store.setState({ toast: null }), 3200);
}
