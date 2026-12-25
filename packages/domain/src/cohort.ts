/** Cohorts: the people born in one place in one birth window. One cohort = one strand. */
import type { TimeSpan, Year } from "./time.ts";

export interface CohortRule {
  cohortYears: number;
  /** How many generations can be alive at once; also the period after which a storage slot is reused. */
  cohortSlots: number;
}

export interface CohortId {
  /** Region index in the pack's region table. */
  region: number;
  /** Birth window number: window k covers [k * width, (k + 1) * width). */
  window: number;
}

export const windowOf = (birthYear: Year, rule: CohortRule) => Math.floor(Math.floor(birthYear) / rule.cohortYears);
export const slotOf = (window: number, rule: CohortRule) => ((window % rule.cohortSlots) + rule.cohortSlots) % rule.cohortSlots;
export const birthSpan = (window: number, rule: CohortRule): TimeSpan => ({ start: window * rule.cohortYears, end: (window + 1) * rule.cohortYears });
/** From the first birth to the year the storage slot passes to the next generation. */
export const lifeSpan = (window: number, rule: CohortRule): TimeSpan => ({ start: window * rule.cohortYears, end: (window + rule.cohortSlots) * rule.cohortYears });

/** Windows with anyone alive somewhere in the span. */
export function windowsAlive(span: TimeSpan, rule: CohortRule): [number, number] {
  return [Math.floor(span.start / rule.cohortYears) - rule.cohortSlots + 1, Math.floor(span.end / rule.cohortYears)];
}

export const cohortKey = (c: CohortId) => `${c.region}:${c.window}`;
