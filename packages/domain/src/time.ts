/**
 * Time. Years are astronomical (1 BCE = 0, 2 BCE = -1) and may be fractional.
 * TimePoint is whole days since 1 Jan 1 CE, for sources that need months or days.
 */
export type Year = number;
export type TimePoint = number & { readonly __days?: never };

const DAYS_PER_400_YEARS = 146097;

const floorDiv = (a: number, b: number) => Math.floor(a / b);

/** Days since 1 Jan 1 CE for a proleptic Gregorian date. Exact for +/- 200,000 years and far beyond. */
export function toTimePoint(year: number, month = 1, day = 1): TimePoint {
  const y = month <= 2 ? year - 1 : year;
  const era = floorDiv(y, 400);
  const yoe = y - era * 400;
  const doy = floorDiv(153 * (month + (month > 2 ? -3 : 9)) + 2, 5) + day - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * DAYS_PER_400_YEARS + doe - 306;
}

export function toYear(t: TimePoint): Year {
  let y = Math.floor(t / 365.2425) + 1;
  while (toTimePoint(y + 1) <= t) y++;
  while (toTimePoint(y) > t) y--;
  const start = toTimePoint(y);
  return y + (t - start) / (toTimePoint(y + 1) - start);
}

/** Half-open range [start, end). */
export interface TimeSpan {
  start: Year;
  end: Year;
}

export interface TimeResolution {
  id: string;
  years: number;
  plural: string;
}

/** Natural units the view settles on. Months later = one more row. */
export const RESOLUTIONS: readonly TimeResolution[] = [
  { id: "millennium", years: 1000, plural: "millennia" },
  { id: "century", years: 100, plural: "centuries" },
  { id: "decade", years: 10, plural: "decades" },
  { id: "year", years: 1, plural: "years" },
];

export const resolutionFor = (yearsOnScreen: number): TimeResolution =>
  RESOLUTIONS.find((r) => yearsOnScreen / r.years >= 2.5) ?? RESOLUTIONS[RESOLUTIONS.length - 1];

const grouped = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

export function formatYear(year: Year, style: "short" | "long" = "short"): string {
  const y = Math.floor(year);
  if (y <= 0) return `${1 - y >= 10000 ? grouped.format(1 - y) : 1 - y} BCE`;
  return style === "long" && y < 1000 ? `${y} CE` : `${y}`;
}

export function formatSpan(start: Year, end?: Year): string {
  if (end === undefined || Math.floor(end) === Math.floor(start)) return formatYear(start, "long");
  const [a, b] = [Math.floor(start), Math.floor(end)];
  if (a <= 0 && b <= 0) return `${1 - a}–${1 - b} BCE`;
  return `${formatYear(a)}–${formatYear(b, "long")}`;
}

/** Round tick positions for a ruler; BCE ticks land on round BCE years. */
export function ticks(span: TimeSpan, target = 8): Year[] {
  const raw = (span.end - span.start) / target;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw);
  const out: Year[] = [];
  for (let n = Math.ceil((span.start - 1) / step); n * step <= span.end; n++) {
    const label = n * step;
    const year = label <= 0 ? label + 1 : label; // label -500 means 500 BCE = year -499
    if (label !== 0 && year >= span.start && year <= span.end) out.push(year);
  }
  return out;
}
