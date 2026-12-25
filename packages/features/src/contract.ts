/**
 * The plug-in contract. A feature is one module: its state, what it adds to the cable, its panel, its part
 * of the share link and card. The shell never names a feature; it walks the registry.
 */
import type { DataSource, HistoryTable, Manifest } from "@lifeweave/data";
import type { AppConfig, CohortId, ForecastProvider, HistoryEvent, Journey, MetricRegistry, Mode, RegionTable, SceneSpec, SharePart, ViewState, Year } from "@lifeweave/domain";
import type { FlyTarget } from "@lifeweave/render";
import type { IconName } from "@lifeweave/ui";
import type { ComponentType } from "react";
import type { StoreApi } from "zustand";

/** Where in the interface a feature lives. */
export type Placement = "you" | "share" | "dock" | "popup";

export interface Person {
  year: number;
  /** Region code, e.g. IND. */
  country: string;
}

export interface Selection {
  region: number;
  window: number | null;
  year: Year;
}

export interface AppState {
  person: Person | null;
  /** Open panel: "you", "share", a dock feature's id, a popup feature's id, or null. */
  panel: string | null;
  metric: string;
  mode: Mode;
  selection: Selection | null;
  eventId: string | null;
  intro: boolean;
  /** A journey or sound is running: the controls step aside. */
  playing: boolean;
  toast: string | null;
  own: Record<string, unknown>;
}

/** What features may ask of the 3D view. */
export interface CablePort {
  fly(t: FlyTarget, ms?: number): Promise<void>;
  flyToStrand(region: number, window: number | null, year: Year, t: Omit<FlyTarget, "rotation"> & { turn?: number }, ms?: number): Promise<void>;
  facing(region: number, window: number | null, year: Year): Promise<number>;
  capture(width: number, height: number, o?: { view?: ViewState; progress?: (p: number) => void }): Promise<HTMLCanvasElement>;
  view(): ViewState;
  /** Follows a year that keeps changing, as while the time rail is dragged. */
  scrub(year: Year, yearsPerScreen: number): void;
  endScrub(): void;
  /** The cable's thickness through time. */
  profile: { years: ArrayLike<number>; radius: ArrayLike<number> };
}

/** What differs between hosts: a website, an embedded page, a native shell. */
export interface Platform {
  /** Null where files cannot be saved; the picture is then shown for the visitor to keep. */
  save: ((blob: Blob, name: string) => Promise<boolean>) | null;
  copy(text: string): Promise<boolean>;
  share: ((o: { title: string; url: string; file?: File }) => Promise<boolean>) | null;
  link(fragment: string): string;
}

export interface FeatureContext {
  config: AppConfig;
  manifest: Manifest;
  regions: RegionTable;
  metrics: MetricRegistry;
  events: HistoryEvent[];
  journeys: Journey[];
  history: HistoryTable;
  data: DataSource;
  cable: CablePort;
  platform: Platform;
  forecast: ForecastProvider;
  store: StoreApi<AppState>;
  /** Everything switched on, in screen order. */
  features: readonly AnyFeature[];
  /** A feature's settings from features.json. */
  options(id: string): Record<string, unknown>;
}

export interface PanelProps<S> {
  ctx: FeatureContext;
  own: S;
  set(patch: Partial<S>): void;
}

export interface ShareFact {
  value: string;
  label: string;
}

export interface FeatureModule<S extends object = object> {
  id: string;
  title: string;
  placement: Placement;
  icon?: IconName;
  initial: S;
  Panel: ComponentType<PanelProps<S>>;
  /** Drawn while the feature's panel is on screen. */
  scene?(app: AppState, own: S, ctx: FeatureContext): Partial<SceneSpec> | null;
  share?: { key: string; encode(app: AppState, own: S): string[] | null; decode(tokens: string[], ctx: FeatureContext): { app?: Partial<AppState>; own?: Partial<S> } | null };
  shareFacts?(app: AppState, own: S, ctx: FeatureContext): Promise<ShareFact[]>;
  /** Also draw this feature's scene on share cards and posters. */
  inShare?: boolean;
  /** Takes the place of the panel while the feature is playing. */
  Stage?: ComponentType<PanelProps<S>>;
  /** Frames this feature's part of the cable when a shared link opens on it. */
  arrive?(ctx: FeatureContext, own: S, ms: number): Promise<void>;
  onEnter?(ctx: FeatureContext): void;
  onLeave?(ctx: FeatureContext): void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyFeature = FeatureModule<any>;
export const defineFeature = <S extends object>(f: FeatureModule<S>): AnyFeature => f;

export const ownState = <S extends object>(app: AppState, f: { id: string; initial: S }): S => (app.own[f.id] as S | undefined) ?? f.initial;

/** Which features are drawing right now. */
export const isShowing = (f: AnyFeature, app: AppState) => {
  if (app.panel === "share" && f.inShare) return true;
  return f.placement === "you" || f.placement === "share" ? app.panel === f.placement : app.panel === f.id;
};

export type { CohortId, SharePart };
