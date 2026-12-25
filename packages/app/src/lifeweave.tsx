/** The composition root: wires data, renderer, features and interface together. The only place that knows them all. */
import type { DataSource } from "@lifeweave/data";
import { denormalise, formatTick, keyAt, lerpKeys, mergeScenes, MetricRegistry, noForecast, normalise, oklchToCss, PlaceAndMeasure, RailScale, RegionTable, regionColour, themeFor, type AppConfig, type MetricDescriptor, type Mode, type ThemeConfig } from "@lifeweave/domain";
import { loadContent } from "@lifeweave/domain/content";
import {
  createAppStore, enabledFeatures, FindForm, fragmentFor, isShowing, openEvent, openFragment, ownState, patchOwn, showPerson, useApp, type AnyFeature, type AppState, type FeatureContext, type Platform,
} from "@lifeweave/features";
import { CableEngine, type FrameInfo } from "@lifeweave/render";
import { describeView, Dock, Icon, LabelLayer, RulerCanvas, Sheet, TimeRail, type IconName } from "@lifeweave/ui";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { StoreApi } from "zustand";

export interface LifeweaveProps {
  config: AppConfig;
  /** Folder the data packs are served from. */
  packs: string;
  createData: () => DataSource;
  platform: Promise<Platform> | Platform;
}

/** Opening view: the last two thousand years, where the cable is richest, before the visitor pulls back or dives in. */
const OPENING = { focus: 1330, yearsPerScreen: 2300, rotation: 0.35, tilt: 0.1, phase: [0, 0, 0] as [number, number, number] };

export function Lifeweave(props: LifeweaveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<(f: FrameInfo) => void>(() => {});
  const [ctx, setCtx] = useState<FeatureContext | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let gone = false;
    let engine: CableEngine | null = null;
    const data = props.createData();
    const patience = setTimeout(() => setSlow(true), 7000);
    (async () => {
      const { config } = props;
      const [opened, content, platform] = await Promise.all([data.open(props.packs, config), loadContent(), props.platform]);
      const query = new URLSearchParams(location.search);
      const debug = query.has("debug") ? query : null;
      const history = await data.history();
      if (gone) return;
      const metrics = new MetricRegistry(config.metrics);
      const store = createAppStore(metrics.all[0].id, rememberedMode());
      const features = enabledFeatures(config);
      engine = await CableEngine.create({
        canvas: canvas.current!, config, data, opened, view: OPENING, tier: debug?.get("tier") ?? undefined, metric: metrics.all[0].id, mode: store.getState().mode,
        onFrame: (f) => frame.current(f),
        onPick: (h) => {
          const s = store.getState();
          if (s.playing) return;
          store.setState(h ? { selection: { region: h.region, window: h.window, year: h.year }, panel: "inspector", intro: false, eventId: null } : s.panel === "inspector" ? { panel: null, selection: null } : {});
        },
        onBead: (id) => id.startsWith("event:") && !store.getState().playing && openEvent(next, id.slice(6)),
      });
      if (gone) return engine.dispose();
      const e = engine;
      const calm = matchMedia("(prefers-reduced-motion: reduce)");
      const heed = () => (e.controller.reducedMotion = calm.matches);
      const inset = () => {
        const s = store.getState();
        const [w, h] = [canvas.current!.clientWidth, canvas.current!.clientHeight];
        const sheet = s.panel !== null && !s.playing;
        e.setInsets(w > 860 ? { left: s.intro ? 330 : 0, right: sheet ? 408 : 0, bottom: s.playing ? 150 : 0 } : { bottom: sheet ? h * 0.5 : s.intro ? h * 0.32 : s.playing ? 190 : 0 });
      };
      store.subscribe((s, was) => (s.panel !== was.panel || s.intro !== was.intro || s.playing !== was.playing) && inset());
      addEventListener("resize", inset);
      inset();
      calm.addEventListener("change", heed);
      heed();
      const next: FeatureContext = {
        config, manifest: opened.manifest, regions: new RegionTable(opened.manifest.regions), metrics, ...content, history, data, platform, store, features, forecast: noForecast,
        cable: {
          fly: (t, ms) => e.fly(t, ms), flyToStrand: (...a) => e.flyToStrand(...a), facing: (...a) => e.facing(...a), capture: (...a) => e.capture(...a), scrub: (...a) => e.scrub(...a), endScrub: () => e.endScrub(), profile: opened.cable, view: () => e.controller.view,
        },
        options: (id) => config.features.features[id] ?? {},
      };
      if (debug) Object.assign(window, { __lifeweave: { engine: e, ctx: next } });

      // The scene is whatever the features on screen ask for.
      const compose = (s: AppState) => mergeScenes(features.filter((f) => isShowing(f, s)).map((f) => f.scene?.(s, ownState(s, f), next)));
      store.subscribe((s, was) => {
        if (s.metric !== was.metric) e.setMetric(s.metric);
        if (s.mode !== was.mode) {
          e.setMode(s.mode);
          remember(s.mode);
        }
        if (s.panel !== was.panel) {
          for (const f of features) if (isShowing(f, was) && !isShowing(f, s)) f.onLeave?.(next);
          for (const f of features) if (!isShowing(f, was) && isShowing(f, s)) f.onEnter?.(next);
        }
        if (s.own !== was.own || s.panel !== was.panel || s.person !== was.person || s.selection !== was.selection || s.eventId !== was.eventId || s.playing !== was.playing || s.mode !== was.mode) e.setScene(compose(s));
      });

      // A shared link opens straight into what was shared.
      const open = (fragment: string, ms: number) => {
        const o = openFragment(fragment, next);
        if (!o) return;
        store.setState((s) => ({ ...o.app, own: { ...s.own, ...o.app.own } }));
        const p = store.getState().person;
        if (o.view) void e.fly(o.view, ms);
        else if (p) {
          const host = features.find((f) => f.id === o.app.panel && f.arrive);
          if (host) void host.arrive!(next, ownState(store.getState(), host), ms);
          else void showPerson(next, p, ms);
        }
      };
      await e.settled(6000); // lift the curtain on a finished picture
      if (gone) return;
      setCtx(next);
      open(location.hash, 3200);
      addEventListener("hashchange", () => location.hash.slice(1) !== fragmentFor(next, store.getState()) && open(location.hash, 1600));
    })()
      .catch((err) => {
        console.error(err);
        if (!gone) setFailed(err instanceof Error ? err.message : String(err));
      })
      .finally(() => clearTimeout(patience));
    return () => {
      gone = true;
      clearTimeout(patience);
      engine?.dispose();
      data.close();
    };
    // The app is wired once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="lw" data-mode={rememberedMode()} id="lifeweave">
      {ctx ? <Interface ctx={ctx} frame={frame} canvas={canvas} /> : null}
      <canvas ref={canvas} className="lw-stage" tabIndex={0} role="img" aria-label="The cable of human history. Arrow keys turn it and move through time, plus and minus zoom. The About panel has the same data as a list." style={{ order: -1 }} />
      {!ctx && (
        <div className="lw-wait" role="status">
          <h1>Lifeweave</h1>
          {failed ? (
            <>
              <p>The cable could not be drawn. {/webgl|webgpu|context/i.test(failed) ? "This browser has 3D graphics switched off." : "The data did not load."}</p>
              <button type="button" className="lw-btn" onClick={() => location.reload()}>
                Try again
              </button>
            </>
          ) : (
            <p>{slow ? "Still weaving. The first load brings in 12,000 years." : "Weaving 12,000 years"}</p>
          )}
        </div>
      )}
    </div>
  );
}

function Interface({ ctx, frame, canvas }: { ctx: FeatureContext; frame: React.RefObject<(f: FrameInfo) => void>; canvas: React.RefObject<HTMLCanvasElement | null> }) {
  const { store, config, features } = ctx;
  const panel = useApp(ctx, (s) => s.panel);
  const intro = useApp(ctx, (s) => s.intro);
  const playing = useApp(ctx, (s) => s.playing);
  const message = useApp(ctx, (s) => s.toast);
  const mode = useApp(ctx, (s) => s.mode);
  const drawRuler = useRef<RulerCanvas | null>(null);
  const ruler = useRef<HTMLCanvasElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const drawRail = useRef<TimeRail | null>(null);
  const labels = useRef<HTMLDivElement>(null);
  const year = useRef<HTMLDivElement>(null);
  const era = useRef<HTMLDivElement>(null);
  const zoomNote = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const r = new RulerCanvas(ruler.current!, config.span.firstYear, config.span.lastYear);
    drawRuler.current = r;
    r.restyle();
    const l = new LabelLayer(labels.current!, (id) => id.startsWith("event:") && !store.getState().playing && openEvent(ctx, id.slice(6)));
    const scale = new RailScale(config.span, config.rail);
    const { years, radius } = ctx.cable.profile;
    const root = document.getElementById("lifeweave")!;
    let from = 0;
    const t = new TimeRail(rail.current!, {
      scale, labels: config.rail.labels, eras: config.eras,
      girth: (y) => lerpKeys(radius, 1, 0, keyAt(years, y)) / radius[radius.length - 1],
    }, {
      scrub(year, travelled) {
        if (root.dataset.scrub !== "true") {
          from = ctx.cable.view().yearsPerScreen;
          root.dataset.scrub = "true";
          store.setState({ intro: false, playing: false });
        }
        // Small moves keep the visitor's own zoom; longer ones ease into a zoom that suits the age.
        const k = Math.min(1, travelled / 0.07);
        const w = k * k * (3 - 2 * k);
        ctx.cable.scrub(year, Math.exp(Math.log(from) * (1 - w) + Math.log(scale.zoom(year)) * w));
      },
      release() {
        root.dataset.scrub = "";
        ctx.cable.endScrub();
      },
      jump(year) {
        store.setState({ intro: false, playing: false });
        void ctx.cable.fly({ focus: year, yearsPerScreen: scale.zoom(year) }, 900);
      },
    });
    drawRail.current = t;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const put = (el: HTMLElement | null, text: string) => el && el.textContent !== text && (el.textContent = text);
    frame.current = (f) => {
      const words = describeView(f.view, config.eras, config.span.lastYear);
      r.draw(f.view, f.raised);
      t.follow(f.view.focus);
      const w = labels.current!.clientWidth;
      const covered = w > 860 && store.getState().panel ? 420 : 8;
      l.draw(f.beads, w < 600 ? 7 : 12, w - covered, w > 860 ? 40 : 128);
      put(year.current, words.year);
      put(era.current, words.era);
      put(zoomNote.current, f.magnified > 1.6 ? `Width magnified ${f.magnified < 10 ? f.magnified.toFixed(1) : Math.round(f.magnified)}× for this era` : "Width to one scale across all of history");
      clearTimeout(timer);
      timer = setTimeout(() => syncHash(ctx), 700);
    };
    return () => {
      frame.current = () => {};
      t.dispose();
      clearTimeout(timer);
    };
  }, [ctx, config, frame, store]);

  useEffect(() => store.subscribe(() => syncHash(ctx)), [ctx, store]);
  useLayoutEffect(() => {
    const root = document.getElementById("lifeweave")!;
    root.dataset.sheet = panel && !playing ? "open" : "";
    root.dataset.intro = intro ? "open" : "";
    root.dataset.playing = String(playing);
  }, [panel, intro, playing]);

  useLayoutEffect(() => {
    const root = document.getElementById("lifeweave")!;
    root.dataset.mode = mode;
    const ground = getComputedStyle(root).getPropertyValue("--night").trim();
    document.documentElement.style.background = document.body.style.background = ground;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", ground);
    drawRuler.current?.restyle();
    drawRail.current?.draw();
  }, [mode]);

  const showing = features.filter((f) => (f.placement === "you" || f.placement === "share" ? panel === f.placement : panel === f.id));
  const stage = playing ? showing.find((f) => f.Stage) : undefined;
  const dock = useMemo(() => {
    const items: { id: string; title: string; icon: IconName }[] = [];
    if (features.some((f) => f.placement === "you")) items.push({ id: "you", title: "You", icon: "you" });
    for (const f of features) if (f.placement === "dock" && f.id !== "about") items.push({ id: f.id, title: f.title, icon: f.icon ?? "about" });
    if (features.some((f) => f.placement === "share")) items.push({ id: "share", title: "Share", icon: "share" });
    items.push({ id: "about", title: "About", icon: "about" });
    return items;
  }, [features]);
  const close = useCallback(() => {
    store.setState({ panel: null, selection: null, eventId: null });
    canvas.current?.focus({ preventScroll: true });
  }, [store, canvas]);
  const title = panel === "you" ? "Your strand" : panel === "share" ? "Share" : showing[0]?.title;

  return (
    <>
      <button type="button" className="sr skip" onClick={() => store.setState({ panel: "list", intro: false })}>
        Read the cable as a list
      </button>
      <canvas ref={ruler} className="lw-ruler" aria-hidden="true" style={{ zIndex: 2 }} />
      <div ref={rail} className="lw-rail" />
      <div ref={labels} className="lw-labels" style={{ zIndex: 2 }} />
      <header className="lw-head" style={{ zIndex: 3 }}>
        <div className="bar">
        <button type="button" className="mark" title="See all of history" onClick={() => (store.setState({ panel: null, intro: false, selection: null, eventId: null }), void ctx.cable.fly({ focus: -3950, yearsPerScreen: 13400, tilt: 0 }, 2600))}>
          Lifeweave
        </button>
        <button type="button" className="lw-icon" aria-label="Day mode" aria-pressed={mode === "day"} title={mode === "day" ? "Switch to night" : "Switch to day"} onClick={() => store.setState({ mode: mode === "day" ? "night" : "day" })}>
          <Icon name={mode === "day" ? "moon" : "sun"} />
        </button>
        </div>
        <div className="year" ref={year} />
        <div className="era" ref={era} />
      </header>
      {intro && (
        <div className="lw-intro">
          <h1>Every strand is a generation of people</h1>
          <p>Twelve thousand years of humanity, woven into one rope. Somewhere in it is yours.</p>
          <FindForm ctx={ctx} up onDone={(p) => void showPerson(ctx, p, 3600)} />
          <button type="button" className="lw-link" style={{ marginTop: 14 }} onClick={() => (store.setState({ intro: false }), void ctx.cable.fly({ focus: -3950, yearsPerScreen: 13400, tilt: 0 }, 3000))}>
            Just look around
          </button>
        </div>
      )}
      <Key ctx={ctx} note={zoomNote} />
      <Dock items={dock} active={panel} onPick={(id) => (panel === id ? close() : store.setState({ panel: id, intro: false, selection: null, eventId: null }))} />
      {stage?.Stage ? (
        <Bound ctx={ctx} f={stage} as="Stage" />
      ) : (
        panel && title && (
          <Sheet title={title} onClose={close}>
            {showing.map((f) => (
              <Bound key={f.id} ctx={ctx} f={f} as="Panel" />
            ))}
          </Sheet>
        )
      )}
      {message && (
        <div className="lw-toast" role="status">
          {message}
        </div>
      )}
    </>
  );
}

/** Gives a feature its own slice of state and nothing else. */
function Bound({ ctx, f, as }: { ctx: FeatureContext; f: AnyFeature; as: "Panel" | "Stage" }) {
  const own = useApp(ctx, (s) => s.own[f.id]) ?? f.initial;
  const set = useCallback((patch: object) => patchOwn(ctx.store as StoreApi<AppState>, f.id, f.initial, patch), [ctx, f]);
  const View = f[as]!;
  return <View ctx={ctx} own={own} set={set} />;
}

const MODE_KEY = "lifeweave.mode";
/** The visitor's last choice; night until they make one. Storage can be blocked, and then nothing is remembered. */
function rememberedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "day" ? "day" : "night";
  } catch {
    return "night";
  }
}
function remember(mode: Mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // It still works for this visit.
  }
}

function Key({ ctx, note }: { ctx: FeatureContext; note: React.RefObject<HTMLParagraphElement | null> }) {
  const id = useApp(ctx, (s) => s.metric);
  const mode = useApp(ctx, (s) => s.mode);
  const m = ctx.metrics.get(id);
  return (
    <div className="lw-key" style={{ zIndex: 3 }}>
      <div className="names" role="radiogroup" aria-label="Colour the cable by">
        {ctx.metrics.all.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={x.id === id} title={x.about} onClick={() => ctx.store.setState({ metric: x.id })}>
            {x.name}
          </button>
        ))}
      </div>
      <div className="ramp" style={{ background: ramp(themeFor(ctx.config.theme, mode), m) }} />
      <div className="ends">
        <span>{formatTick(m, m.display[0])}</span>
        <span>{formatTick(m, denormalise(m, 0.5))}</span>
        <span>{formatTick(m, m.display[1])}{m.format === "fixed1" ? " years" : ""}</span>
      </div>
      <p className="note" ref={note} />
    </div>
  );
}

function ramp(theme: ThemeConfig, m: MetricDescriptor): string {
  const map = new PlaceAndMeasure(theme);
  const base = regionColour({ lat: 26, lon: 100, rope: "asia" }, theme);
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => oklchToCss(map.oklch(base, normalise(m, denormalise(m, t)), true)));
  return `linear-gradient(90deg in oklab, ${stops.join(", ")})`;
}

function syncHash(ctx: FeatureContext) {
  const f = fragmentFor(ctx, ctx.store.getState());
  if (location.hash.slice(1) === f) return;
  try {
    history.replaceState(null, "", f ? `#${f}` : location.pathname + location.search);
  } catch {
    // Some embedded pages do not allow it; the share panel still has the link.
  }
}
