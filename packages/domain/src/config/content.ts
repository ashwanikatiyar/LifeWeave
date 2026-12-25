/** Events and journeys, loaded on demand and checked once. A new category or journey is a new file here. */
import { z } from "zod";
import { EventSchema, JourneySchema, type HistoryEvent, type Journey } from "./schema.ts";

export interface Content {
  events: HistoryEvent[];
  journeys: Journey[];
}

export async function loadContent(): Promise<Content> {
  const [events, journeys] = await Promise.all([
    Promise.all([
      import("../../../../content/events/art.json"),
      import("../../../../content/events/belief.json"),
      import("../../../../content/events/disaster.json"),
      import("../../../../content/events/invention.json"),
      import("../../../../content/events/science.json"),
      import("../../../../content/events/turning-point.json"),
      import("../../../../content/events/war.json"),
    ]),
    Promise.all([
      import("../../../../config/journeys/black-death.json"),
      import("../../../../config/journeys/cities-and-writing.json"),
      import("../../../../config/journeys/first-farms.json"),
      import("../../../../config/journeys/industrial-age.json"),
      import("../../../../config/journeys/long-life.json"),
    ]),
  ]);
  return {
    events: z.array(EventSchema).parse(events.flatMap((m) => m.default)).sort((a, b) => a.start - b.start),
    journeys: z.array(JourneySchema).parse(journeys.map((m) => m.default)).sort((a, b) => a.order - b.order),
  };
}
