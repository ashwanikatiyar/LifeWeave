/** Main-thread side of the data worker. The app supplies the worker, since each bundler makes one its own way. */
import type { AppConfig, Offsets, Year } from "@lifeweave/domain";
import type { WindowData, WindowRequest } from "./assemble.ts";
import type { PackEncoding } from "./provider.ts";
import type { Reply, Request } from "./protocol.ts";
import type { HistoryTable, Inspection, Opened } from "./service.ts";

type Body = Request extends infer R ? (R extends Request ? Omit<R, "id"> : never) : never;

export interface DataSource {
  open(base: string, config: AppConfig): Promise<Opened>;
  /** Calls back once or twice; asking again drops earlier requests still waiting. */
  window(req: WindowRequest, deliver: (w: WindowData) => void): void;
  prefetch(level: number, from: Year, to: Year): Promise<void>;
  inspect(region: number, year: Year, window?: number): Promise<Inspection>;
  lifeCurve(region: number, window: number, metrics: string[]): Promise<{ years: number[]; alive: number[]; metrics: Record<string, number[]> }>;
  offsets(region: number, window: number | null, year: Year): Promise<Offsets>;
  history(): Promise<HistoryTable>;
  close(): void;
}

export class WorkerDataSource implements DataSource {
  private next = 1;
  private readonly waiting = new Map<number, { deliver: (v: unknown) => void; fail: (e: Error) => void }>();
  private windowId = 0;
  /** The worker builds one window at a time. While it does, only the newest request waits; the rest are dropped. */
  private building = false;
  private queued: (() => void) | null = null;
  private historyOnce: Promise<HistoryTable> | null = null;

  constructor(private readonly worker: Worker, private readonly encoding: PackEncoding = "binary") {
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const w = this.waiting.get(data.id);
      if (!w) return;
      if (!data.ok || data.done) this.waiting.delete(data.id);
      if (data.ok) w.deliver(data.value);
      else w.fail(new Error(data.error));
    };
    worker.onerror = (e) => {
      for (const w of this.waiting.values()) w.fail(new Error(e.message || "The data worker stopped"));
      this.waiting.clear();
    };
  }

  private send(body: Body, deliver: (v: unknown) => void, fail: (e: Error) => void): number {
    const id = this.next++;
    this.waiting.set(id, { deliver, fail });
    this.worker.postMessage({ ...body, id });
    return id;
  }
  private ask<T>(body: Body): Promise<T> {
    return new Promise((ok, no) => this.send(body, ok as (v: unknown) => void, no));
  }

  open(base: string, config: AppConfig) {
    return this.ask<Opened>({ type: "open", base: new URL(base, location.href).href.replace(/\/$/, ""), encoding: this.encoding, config });
  }
  window(req: WindowRequest, deliver: (w: WindowData) => void) {
    if (this.building) {
      this.queued = () => this.window(req, deliver);
      return;
    }
    this.building = true;
    this.waiting.delete(this.windowId);
    const free = () => {
      this.building = false;
      const next = this.queued;
      this.queued = null;
      next?.();
    };
    let first = true;
    this.windowId = this.send(
      { type: "window", req },
      (v) => {
        (deliver as (v: unknown) => void)(v);
        if (first) free();
        first = false;
      },
      (e) => {
        console.error(e);
        if (first) free();
        first = false;
      },
    );
  }
  prefetch(level: number, from: Year, to: Year) {
    return this.ask<void>({ type: "prefetch", level, from, to });
  }
  inspect(region: number, year: Year, window?: number) {
    return this.ask<Inspection>({ type: "inspect", region, year, window });
  }
  lifeCurve(region: number, window: number, metrics: string[]) {
    return this.ask<{ years: number[]; alive: number[]; metrics: Record<string, number[]> }>({ type: "lifeCurve", region, window, metrics });
  }
  offsets(region: number, window: number | null, year: Year) {
    return this.ask<Offsets>({ type: "offsets", region, window, year });
  }
  history() {
    return (this.historyOnce ??= this.ask<HistoryTable>({ type: "history" }));
  }
  close() {
    this.worker.terminate();
  }
}
