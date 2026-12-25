/** Line icons on a 24 grid, one weight throughout. */
import type { SVGProps } from "react";
const PATHS = {
  you: "M12 3v18M8 21c0-6 8-6 8-12M16 21c0-6-8-6-8-12 0-3 2-6 4-6s4 3 4 6",
  family: "M12 21V11M12 11C12 7 7 8 7 3M12 11c0-4 5-3 5-8M7 14c2 0 5 1 5 4",
  journey: "M4 19c4 0 3-6 8-6s4-8 8-8M4 19h.01M20 5h.01M12 13h.01",
  share: "M12 15V4M8 7.5 12 3.5l4 4M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13",
  about: "M12 11v5.5M12 7.5h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  close: "M6 6l12 12M18 6 6 18",
  play: "M8 5.5v13l10.5-6.5Z",
  pause: "M9 5.5v13M15 5.5v13",
  back: "M14.5 6 8.5 12l6 6",
  next: "M9.5 6l6 6-6 6",
  link: "M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3",
  save: "M12 4v11M8 11.5l4 4 4-4M5 20h14",
  trash: "M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4",
  moon: "M20 14.2A8.3 8.3 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2Z",
  whole: "M12 3v18M9 6l3-3 3 3M9 18l3 3 3-3",
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, ...p }: { name: IconName } & SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d={PATHS[name]} />
  </svg>
);
