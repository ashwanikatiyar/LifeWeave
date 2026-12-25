/** The renderer alone, driven by hand. Browser tests use it to look at exact views without the interface. */
import { WorkerDataSource } from "@lifeweave/data";
import DataWorker from "@lifeweave/data/worker?worker";
import { defaultConfig } from "@lifeweave/domain/config";
import { CableEngine } from "@lifeweave/render";

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);
const data = new WorkerDataSource(new DataWorker());
const opened = await data.open("packs/v1", defaultConfig);
const engine = await CableEngine.create({
  canvas: document.getElementById("c") as HTMLCanvasElement, config: defaultConfig, data, opened, manual: true,
  metric: q.get("metric") ?? "population", mode: q.has("day") ? "day" : "night", tier: q.get("tier") ?? "high", forceWebGL: q.has("webgl"),
  view: { focus: num("y", -3900), yearsPerScreen: num("span", 13600), rotation: num("rot", 0.4), tilt: num("tilt", 0), phase: [0, 0, 0] },
});
Object.assign(window, { engine, data, opened, config: defaultConfig });
await engine.settled(60000);
engine.draw();
document.title = `ready ${engine.backend}`;
