/** How a value came to be. Codes are shared with the Python and Go tools. */
export const Quality = { Measured: 0, Estimated: 1, Modelled: 2, Interpolated: 3, Missing: 255 } as const;
export type QualityCode = (typeof Quality)[keyof typeof Quality];

export const QUALITY_TEXT: Record<number, { label: string; about: string }> = {
  0: { label: "Measured", about: "From censuses, registers or the UN's official estimates." },
  1: { label: "Estimated", about: "A historian's or demographer's estimate." },
  2: { label: "Modelled", about: "Worked out from population totals and standard life tables." },
  3: { label: "Filled in", about: "Drawn between two sourced values." },
  255: { label: "No data", about: "No source has a figure here." },
};
