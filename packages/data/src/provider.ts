/** Where packs come from. Swap this to bundle data in a native shell or read a newer remote release. */
import { ManifestSchema, type Manifest } from "./manifest.ts";

export interface TileProvider {
  manifest(): Promise<Manifest>;
  file(name: string): Promise<ArrayBuffer>;
}

export class StaticTileProvider implements TileProvider {
  constructor(private readonly base: string, private readonly retries = 2) {}

  private async get(name: string): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(`${this.base}/${name}`);
        if (r.ok) return r;
        if (r.status < 500 || attempt >= this.retries) throw new Error(`${name}: HTTP ${r.status}`);
      } catch (e) {
        if (attempt >= this.retries) throw e;
      }
      await new Promise((ok) => setTimeout(ok, 250 * 2 ** attempt));
    }
  }

  async manifest() {
    return ManifestSchema.parse(await (await this.get("manifest.json")).json());
  }

  async file(name: string) {
    return (await this.get(name)).arrayBuffer();
  }
}

/** For hosts that only serve text files: a few neighbouring tiles per JSON file, in base64 (tools/text-packs.mjs). */
export class TextTileProvider extends StaticTileProvider {
  private readonly bundles = new Map<string, Promise<Record<string, string>>>();

  /** Names look like "7-31.json#7-127": the file, then the tile in it. */
  override async file(name: string) {
    const [file, key] = name.split("#");
    let bundle = this.bundles.get(file);
    if (!bundle) {
      bundle = super.file(file).then((b) => JSON.parse(new TextDecoder().decode(b)));
      this.bundles.set(file, bundle);
      bundle.catch(() => this.bundles.delete(file));
      if (this.bundles.size > 6) this.bundles.delete(this.bundles.keys().next().value!);
    }
    const tile = (await bundle)[key];
    if (!tile) throw new Error(`${name} is missing`);
    return Uint8Array.from(atob(tile), (c) => c.charCodeAt(0)).buffer;
  }
}

/** How a host serves packs. */
export type PackEncoding = "binary" | "text";
export const providerFor = (base: string, encoding: PackEncoding): TileProvider => (encoding === "text" ? new TextTileProvider(base) : new StaticTileProvider(base));

/** Serves files already in memory: tests, and single-file builds. */
export class MemoryTileProvider implements TileProvider {
  constructor(private readonly man: unknown, private readonly files: (name: string) => Promise<ArrayBuffer> | ArrayBuffer) {}
  async manifest() {
    return ManifestSchema.parse(this.man);
  }
  async file(name: string) {
    return this.files(name);
  }
}
