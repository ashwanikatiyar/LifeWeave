import { MetricSchema, RegionSchema, SpanSchema } from "@lifeweave/domain";
import { z } from "zod";

export const ManifestSchema = z.object({
  format: z.literal("LWT1"),
  version: z.string(),
  span: SpanSchema,
  maxLevel: z.number().int(),
  regions: z.array(RegionSchema),
  metrics: z.array(MetricSchema),
  overview: z.string(),
  tiles: z.array(z.object({ l: z.number(), i: z.number(), g: z.string(), f: z.string(), b: z.number() })),
  sources: z.record(z.string(), z.object({ title: z.string(), licence: z.string(), page: z.string() })),
  joins: z.array(z.object({ region: z.string(), year: z.number(), jump: z.number() })).default([]),
  checks: z.array(z.object({ name: z.string(), ok: z.boolean(), detail: z.string() })).default([]),
});
export type Manifest = z.infer<typeof ManifestSchema>;
