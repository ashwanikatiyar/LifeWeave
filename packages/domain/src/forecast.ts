/** The open end of the cable. Version 1 draws no future; a model-backed provider can replace this. */
import type { Year } from "./time.ts";

export interface ForecastBand {
  year: Year;
  low: number;
  mid: number;
  high: number;
}

export interface ForecastProvider {
  readonly horizon: number;
  population(region: number): Promise<ForecastBand[]>;
}

export const noForecast: ForecastProvider = { horizon: 0, population: async () => [] };
