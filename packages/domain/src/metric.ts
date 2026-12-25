/** Measurements are data, not code: one descriptor file each, looked up through a registry. */
import { z } from "zod";

export const MetricSchema = z.object({
  id: z.string(),
  order: z.number(),
  name: z.string(),
  short: z.string(),
  unit: z.string(),
  format: z.enum(["compact", "fixed1", "currency", "percent"]),
  range: z.tuple([z.number(), z.number()]),
  scale: z.enum(["linear", "log"]),
  logFloor: z.number().positive().optional(),
  aggregation: z.enum(["sum", "populationWeightedMean"]),
  maxGapYears: z.number().positive(),
  tolerance: z.number().positive(),
  ramp: z.string(),
  display: z.tuple([z.number(), z.number()]),
  sources: z.array(z.string()).min(1),
  about: z.string(),
});
export type MetricDescriptor = z.infer<typeof MetricSchema>;

/** Position of a value on the metric's colour scale, 0..1. */
export function normalise(m: MetricDescriptor, value: number): number {
  const [lo, hi] = m.display;
  const t = m.scale === "log" ? Math.log(Math.max(value, lo) / lo) / Math.log(hi / lo) : (value - lo) / (hi - lo);
  return Math.min(1, Math.max(0, t));
}

export function denormalise(m: MetricDescriptor, t: number): number {
  const [lo, hi] = m.display;
  return m.scale === "log" ? lo * (hi / lo) ** t : lo + t * (hi - lo);
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 });
const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** 1.43 billion, 23.2 million, 14,700. */
export function formatPeople(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.?0+$/, "")} billion`;
  if (n >= 1e6) return `${Number((n / 1e6).toPrecision(3))} million`;
  return whole.format(Number(Math.max(0, n).toPrecision(3)));
}

export function formatValue(m: MetricDescriptor, value: number): string {
  if (!Number.isFinite(value)) return "No data";
  switch (m.format) {
    case "compact":
      return formatPeople(value);
    case "fixed1":
      return `${value.toFixed(1)} ${m.unit}`;
    case "currency":
      return `$${whole.format(Number(value.toPrecision(3)))}`;
    case "percent":
      return `${(value * 100).toFixed(0)}%`;
  }
}

export const formatTick = (m: MetricDescriptor, v: number) => (m.format === "currency" ? `$${compact.format(v)}` : compact.format(v));

export class MetricRegistry {
  private readonly map = new Map<string, MetricDescriptor>();
  constructor(list: readonly MetricDescriptor[]) {
    for (const m of [...list].sort((a, b) => a.order - b.order)) this.map.set(m.id, m);
  }
  get(id: string): MetricDescriptor {
    const m = this.map.get(id);
    if (!m) throw new Error(`Unknown measurement "${id}"`);
    return m;
  }
  has(id: string) {
    return this.map.has(id);
  }
  get all(): MetricDescriptor[] {
    return [...this.map.values()];
  }
}
