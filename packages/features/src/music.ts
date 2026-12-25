/** Turns a generation's life into about twenty seconds of soft chimes. */
export interface LifeCurve {
  years: number[];
  alive: number[];
  life: number[];
  schooling: number[];
}

export interface Note {
  /** Seconds from the start. */
  at: number;
  year: number;
  /** Hertz. */
  pitch: number;
  loud: number;
  bright: number;
}

const SCALE = [0, 2, 4, 7, 9]; // pentatonic: any two notes sound well together
export const SECONDS = 20;

const fill = (a: readonly number[], fallback: number) => {
  let last = a.find(Number.isFinite) ?? fallback;
  return a.map((v) => (Number.isFinite(v) ? (last = v) : last));
};

/** Pitch follows life expectancy, loudness the people alive, brightness their schooling. */
export function compose(c: LifeCurve, from: number): Note[] {
  const life = fill(c.life, 45);
  const school = fill(c.schooling, 4);
  const start = Math.max(0, c.years.indexOf(from));
  const span = c.years.length - 1 - start;
  const n = Math.min(44, Math.max(16, span + 1));
  const peak = Math.max(...c.alive, 1);
  return Array.from({ length: n }, (_, i) => {
    const k = start + Math.round((span * i) / Math.max(1, n - 1));
    const t = Math.min(1, Math.max(0, (life[k] - 25) / 60));
    const step = Math.round(t * 13);
    const midi = 50 + 12 * Math.floor(step / 5) + SCALE[step % 5] + (i % 4 === 2 ? 7 : 0);
    return { at: (i / n) * (SECONDS - 2.4), year: c.years[k], pitch: 440 * 2 ** ((midi - 69) / 12), loud: 0.25 + 0.75 * Math.sqrt(c.alive[k] / peak), bright: Math.min(1, school[k] / 13) };
  });
}

/** Plays the notes into any audio context, live or offline. */
export function perform(ctx: BaseAudioContext, out: AudioNode, notes: readonly Note[], t0: number): void {
  const master = ctx.createGain();
  master.gain.value = 0.95;
  const echo = ctx.createDelay(1);
  echo.delayTime.value = 0.38;
  const back = ctx.createGain();
  back.gain.value = 0.34;
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 2400;
  master.connect(out);
  master.connect(echo).connect(soft).connect(back).connect(echo);
  back.connect(out);
  notes.forEach((n, i) => {
    const at = t0 + n.at;
    const partials: [number, number][] = [[1, 1], [2.001, 0.3 * n.bright], [3.01, 0.16 * n.bright], [0.5, 0.25]];
    for (const [ratio, level] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const pan = ctx.createStereoPanner();
      osc.frequency.value = n.pitch * ratio;
      pan.pan.value = Math.sin(i * 0.9) * 0.4;
      const loud = n.loud * level * (i % 2 ? 0.7 : 1);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, loud * 0.5), at + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 2.1 / Math.sqrt(ratio));
      osc.connect(g).connect(pan).connect(master);
      osc.start(at);
      osc.stop(at + 2.3);
    }
  });
}

export async function toWav(notes: readonly Note[]): Promise<Blob> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, rate * SECONDS, rate);
  perform(ctx, ctx.destination, notes, 0.05);
  const b = await ctx.startRendering();
  const [l, r] = [b.getChannelData(0), b.getChannelData(1)];
  const v = new DataView(new ArrayBuffer(44 + l.length * 4));
  const word = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  word(0, "RIFF"), v.setUint32(4, 36 + l.length * 4, true), word(8, "WAVEfmt "), v.setUint32(16, 16, true);
  v.setUint16(20, 1, true), v.setUint16(22, 2, true), v.setUint32(24, rate, true), v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true), v.setUint16(34, 16, true), word(36, "data"), v.setUint32(40, l.length * 4, true);
  const s16 = (x: number) => Math.max(-1, Math.min(1, x)) * 32767;
  for (let i = 0; i < l.length; i++) v.setInt16(44 + i * 4, s16(l[i]), true), v.setInt16(46 + i * 4, s16(r[i]), true);
  return new Blob([v], { type: "audio/wav" });
}
