/** Reader for .lwt files. The byte layout is specified in docs/lwt-format.md. */
const MAGIC = 0x3154574c; // "LWT1"
const NO_VALUE = 0xffff;
const U16_MAX = 0xfffe;

export interface ColumnSpec {
  id: string;
  type: "f32" | "u16" | "u8";
  offset: number;
  count: number;
  slots: number;
  predictor?: "delta";
  range?: [number, number];
  scale?: string;
}

export interface TileHeader {
  kind: "tile" | "overview";
  level: number;
  index: number;
  group: string;
  start: number;
  step: number;
  samples: number;
  regions: number;
  years?: number[];
  columns: ColumnSpec[];
}

export class FormatError extends Error {}

/** A decoded file. Columns turn into plain numbers on first use (NaN = no value) and are then kept. */
export class DecodedFile {
  private readonly cache = new Map<string, Float32Array>();
  bytes: number;

  constructor(readonly header: TileHeader, private readonly body: Uint8Array) {
    this.bytes = body.byteLength;
  }

  has(id: string) {
    return this.header.columns.some((c) => c.id === id);
  }

  column(id: string): Float32Array | null {
    const hit = this.cache.get(id);
    if (hit) return hit;
    const c = this.header.columns.find((x) => x.id === id);
    if (!c) return null;
    const out = new Float32Array(c.count);
    const at = this.body.byteOffset + c.offset;
    if (c.type === "f32") out.set(new Float32Array(this.body.buffer, at, c.count));
    else if (c.type === "u8") out.set(new Uint8Array(this.body.buffer, at, c.count));
    else {
      const raw = new Uint16Array(this.body.buffer, at, c.count);
      const [lo, hi] = c.range ?? [0, 1];
      const k = (hi - lo) / U16_MAX;
      const log = c.scale === "log";
      const n = this.header.samples;
      let q = 0;
      for (let i = 0; i < out.length; i++) {
        q = c.predictor === "delta" ? (((i % n === 0 ? 0 : q) + raw[i]) & 0xffff) : raw[i];
        const v = lo + q * k;
        out[i] = q === NO_VALUE ? NaN : log ? Math.exp(v) : v;
      }
    }
    this.cache.set(id, out);
    this.bytes += out.byteLength;
    return out;
  }
}

async function gunzip(data: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(data, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return data; // a host already unpacked it
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export async function decodeFile(data: ArrayBuffer): Promise<DecodedFile> {
  if (data.byteLength < 16) throw new FormatError("File is too short");
  let raw: ArrayBuffer;
  try {
    raw = await gunzip(data);
  } catch {
    throw new FormatError("File is damaged");
  }
  const view = new DataView(raw);
  if (raw.byteLength < 8 || view.getUint32(0, true) !== MAGIC) throw new FormatError("Not an LWT1 file");
  const n = view.getUint32(4, true);
  if (8 + n > raw.byteLength) throw new FormatError("Header runs past the end of the file");
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, n))) as TileHeader;
  const size = { f32: 4, u16: 2, u8: 1 };
  for (const c of header.columns) {
    if (c.count !== header.regions * c.slots * header.samples || 8 + n + c.offset + c.count * size[c.type] > raw.byteLength) throw new FormatError(`Column ${c.id} has the wrong size`);
  }
  return new DecodedFile(header, new Uint8Array(raw, 8 + n));
}
