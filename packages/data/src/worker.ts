/** Runs DataService off the main thread. Large arrays are handed over, never copied. */
import type { WindowData } from "./assemble.ts";
import type { Reply, Request } from "./protocol.ts";
import { providerFor } from "./provider.ts";
import { DataService } from "./service.ts";

const post = (r: Reply, transfer: Transferable[] = []) => (self as unknown as { postMessage(m: Reply, t: Transferable[]): void }).postMessage(r, transfer);
let service: Promise<DataService> | null = null;
let latestWindow = 0;

self.onmessage = async ({ data: m }: MessageEvent<Request>) => {
  try {
    if (m.type === "open") {
      service = DataService.open(providerFor(m.base, m.encoding), m.config);
      return post({ id: m.id, ok: true, value: (await service).opened(), done: true });
    }
    const s = await service!;
    switch (m.type) {
      case "window": {
        latestWindow = m.id;
        await s.window(
          m.req,
          (w: WindowData) => post({ id: m.id, ok: true, value: w, done: w.complete }, [w.ropes.buffer, w.regions.buffer, w.strands.buffer, w.colours.buffer, w.cable.buffer]),
          () => latestWindow !== m.id,
        );
        return;
      }
      case "prefetch":
        return post({ id: m.id, ok: true, value: await s.prefetch(m.level, m.from, m.to), done: true });
      case "inspect":
        return post({ id: m.id, ok: true, value: await s.inspect(m.region, m.year, m.window), done: true });
      case "lifeCurve":
        return post({ id: m.id, ok: true, value: await s.lifeCurve(m.region, m.window, m.metrics), done: true });
      case "offsets":
        return post({ id: m.id, ok: true, value: await s.offsets(m.region, m.window, m.year), done: true });
      case "history":
        return post({ id: m.id, ok: true, value: s.history(), done: true });
    }
  } catch (e) {
    post({ id: m.id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
