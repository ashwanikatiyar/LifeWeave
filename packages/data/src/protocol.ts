import type { AppConfig } from "@lifeweave/domain";
import type { WindowRequest } from "./assemble.ts";
import type { PackEncoding } from "./provider.ts";

export type Request =
  | { id: number; type: "open"; base: string; encoding: PackEncoding; config: AppConfig }
  | { id: number; type: "window"; req: WindowRequest }
  | { id: number; type: "prefetch"; level: number; from: number; to: number }
  | { id: number; type: "inspect"; region: number; year: number; window?: number }
  | { id: number; type: "lifeCurve"; region: number; window: number; metrics: string[] }
  | { id: number; type: "offsets"; region: number; window: number | null; year: number }
  | { id: number; type: "history" };

export type Reply = { id: number; ok: true; value: unknown; done: boolean } | { id: number; ok: false; error: string };
