/** The one place JSON config enters the app. A bad file fails the build and names the exact key. */
import budgets from "../../../../config/budgets.json";
import eras from "../../../../config/eras.json";
import everBorn from "../../../../config/ever-born.json";
import features from "../../../../config/features.json";
import geometry from "../../../../config/geometry.json";
import lod from "../../../../config/lod.json";
import gdpPerCapita from "../../../../config/metrics/gdpPerCapita.json";
import lifeExpectancy from "../../../../config/metrics/lifeExpectancy.json";
import population from "../../../../config/metrics/population.json";
import schooling from "../../../../config/metrics/schooling.json";
import rail from "../../../../config/rail.json";
import span from "../../../../config/span.json";
import theme from "../../../../config/theme.json";
import { AppConfigSchema, type AppConfig } from "./schema.ts";

export function parseConfig(raw: unknown): AppConfig {
  const r = AppConfigSchema.safeParse(raw);
  if (!r.success) throw new Error(`Config problem:\n${r.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
  return r.data;
}

export const defaultConfig: AppConfig = parseConfig({ rail, eras, everBorn, span, geometry, lod, budgets, theme, features, metrics: [population, lifeExpectancy, schooling, gdpPerCapita] });
