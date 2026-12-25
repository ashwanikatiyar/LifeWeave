/** Every tunable number in the app, typed. Files live in /config and are validated here once. */
import { z } from "zod";
import { MetricSchema } from "../metric.ts";

const n = z.number();
const pair = z.tuple([n, n]);
export const Oklch = z.tuple([n.min(0).max(1), n.min(0).max(0.4), n]);

export const SpanSchema = z.object({
  firstYear: n.int(), lastYear: n.int(), rootSpanYears: n.int().positive(), rootEndYear: n.int(),
  samplesPerTile: n.int().positive(), finestStepYears: n.positive(), cohortYears: n.int().positive(),
  cohortSlots: n.int().min(2), cohortMinLevel: n.int().min(0), regionDepth: z.string(), regionGroups: z.array(z.string()).min(1),
});

export const GeometrySchema = z.object({
  viewHeight: n.positive(), gamma: n.min(0.2).max(0.6), overviewRadius: n.positive(), closeRadius: n.positive(),
  radiusZoomYears: pair,
  twist: z.object({ cable: n, rope: n, bundle: n, strand: n }),
  packing: z.object({ strandFit: n, strandInset: n, ropeGap: n, iterations: n.int().positive(), gravity: n.min(0).max(0.5), smoothing: n.min(0) }),
  openEnd: z.object({ years: n.min(0), splay: n.min(0) }),
});

export const LodSchema = z.object({
  windowSamples: n.int().min(32).max(2048), wideSamples: n.int().min(32).max(4096), windowMargin: n.min(1.1), bundleToStrandYears: pair, crossFadeMs: n.min(0), minStrandPx: n.min(0),
  bundleRings: n.int().positive(), bundleSides: n.int().min(3), strandRings: n.int().positive(), strandSides: n.int().min(3), fibreSegments: n.int().positive(),
});

export const TierSchema = z.object({ id: z.string(), pixelRatio: n.positive(), fibres: n.int().min(0), strands: n.int().positive(), bloom: z.boolean() });
export const BudgetsSchema = z.object({
  tileCacheMB: n.positive(), targetFrameMs: n.positive(), slowFrameMs: n.positive(), fastFrameMs: n.positive(), idleMs: n.positive(),
  tiers: z.array(TierSchema).min(1), startTier: z.object({ desktop: z.string(), phone: z.string() }),
});

/** The parts of the look that day mode may replace. */
const LookSchema = z.object({
  lightness: pair, chroma: pair, noValue: Oklch, background: z.object({ top: Oklch, bottom: Oklch, glow: Oklch }),
  stars: Oklch, thread: Oklch, arc: Oklch, you: Oklch, dim: n.min(0).max(1), exposure: n.positive(),
});

export const ThemeSchema = LookSchema.extend({
  anchors: z.record(z.string(), z.object({ oklch: Oklch, lat: n, lon: n })),
  anchorSharpness: n.positive(), homeWeight: n.positive(), maxChroma: n.max(0.2), hueNudge: n,
  smoothingSamples: n.int().min(0), estimatedChromaLoss: n.min(0).max(1),
  strandGlow: n, fibreGlow: n,
  bloom: z.object({ strength: n, radius: n, threshold: n }),
  day: LookSchema.partial(),
});

export const FeatureFlagsSchema = z.object({ features: z.record(z.string(), z.object({ enabled: z.boolean() }).passthrough()) });

export const CATEGORIES = ["invention", "belief", "art", "science", "war", "disaster", "turning-point"] as const;
export const EventSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/), title: z.string(), start: n.int(), end: n.int().optional(),
  regions: z.array(z.string()).min(1), category: z.enum(CATEGORIES), importance: n.int().min(1).max(5),
  global: z.boolean().default(false), summary: z.string().min(10), wiki: z.string(), links: z.array(z.string()).default([]),
});
export type HistoryEvent = z.infer<typeof EventSchema>;

export const JourneySchema = z.object({
  id: z.string(), order: n, title: z.string(), span: z.string(), intro: z.string(), metric: z.string().default("population"),
  steps: z.array(z.object({
    seconds: n.positive(), focus: n, yearsPerScreen: n.positive(), turn: n.default(0), tilt: n.default(0),
    caption: z.string(), events: z.array(z.string()).default([]), regions: z.array(z.string()).default([]),
  })).min(2),
});
export type Journey = z.infer<typeof JourneySchema>;

export const ErasSchema = z.array(z.object({ from: n.int(), name: z.string() })).min(1);
export const EverBornSchema = z.object({ source: z.object({ title: z.string(), page: z.string() }), benchmarks: z.array(pair).min(2) });

export const RailSchema = z.object({
  recentYears: n.positive(), screenShare: n.positive().max(1), labels: z.array(n.int()).min(2),
  fine: z.array(z.object({ beyondPx: n.min(0), speed: n.positive().max(1) })), wideLevel: n.int().min(0), followMs: n.positive(),
});
export type RailConfig = z.infer<typeof RailSchema>;

export const AppConfigSchema = z.object({
  rail: RailSchema,
  eras: ErasSchema, everBorn: EverBornSchema,
  span: SpanSchema, geometry: GeometrySchema, lod: LodSchema, budgets: BudgetsSchema, theme: ThemeSchema,
  features: FeatureFlagsSchema, metrics: z.array(MetricSchema).min(1),
}).superRefine((c, ctx) => {
  const fail = (path: string[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (!c.metrics.some((m) => m.id === "population")) fail(["metrics"], "population is required: it sets thickness");
  for (const [k, id] of Object.entries(c.budgets.startTier)) if (!c.budgets.tiers.some((t) => t.id === id)) fail(["budgets", "startTier", k], `no tier called ${id}`);
  for (const [k, a] of Object.entries(c.theme.anchors)) if (a.oklch[1] > c.theme.maxChroma) fail(["theme", "anchors", k], "brighter than maxChroma");
  if (c.span.cohortYears * c.span.cohortSlots < 105) fail(["span"], "cohortYears x cohortSlots must cover a full human lifetime");
});

export type SpanConfig = z.infer<typeof SpanSchema>;
export type GeometryConfig = z.infer<typeof GeometrySchema>;
export type LodConfig = z.infer<typeof LodSchema>;
export type BudgetsConfig = z.infer<typeof BudgetsSchema>;
export type QualityTier = z.infer<typeof TierSchema>;
export type ThemeConfig = z.infer<typeof ThemeSchema>;
export type Mode = "night" | "day";
/** The theme as it looks in one mode. Night is the base; day replaces what it names. */
export const themeFor = (t: ThemeConfig, mode: Mode): ThemeConfig => (mode === "day" ? { ...t, ...t.day } : t);
export type AppConfig = z.infer<typeof AppConfigSchema>;
