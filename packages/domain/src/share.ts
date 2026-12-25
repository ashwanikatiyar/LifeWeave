/**
 * Share links. The whole state fits in the page's #fragment as plain letters, digits and hyphens:
 * #v1-me-1999-IND-family-father-1968-IND. Fragments never reach a server.
 */
export interface SharePart {
  key: string;
  tokens: string[];
}

export interface ShareCodec {
  version: string;
  encode(parts: SharePart[]): string;
  decode(body: string): SharePart[];
}

/** v1: each part is its key, a token count, then the tokens. */
const v1: ShareCodec = {
  version: "v1",
  encode: (parts) => parts.flatMap((p) => [p.key, String(p.tokens.length), ...p.tokens.map(clean)]).join("-"),
  decode(body) {
    const t = body.split("-");
    const out: SharePart[] = [];
    for (let i = 0; i + 1 < t.length; ) {
      const n = Number(t[i + 1]);
      if (!Number.isInteger(n) || n < 0 || n > 64 || i + 2 + n > t.length) break;
      out.push({ key: t[i], tokens: t.slice(i + 2, i + 2 + n) });
      i += 2 + n;
    }
    return out;
  },
};

/** Old versions stay here forever, so old links keep working. */
const CODECS: Record<string, ShareCodec> = { v1 };
const CURRENT = v1;

const clean = (s: string) => s.replace(/[^A-Za-z0-9]/g, "");
/** Negative years (BCE) are written with a leading n. */
export const yearToken = (y: number) => (y < 0 ? `n${-Math.round(y)}` : String(Math.round(y)));
export const tokenYear = (s: string | undefined): number => (!s ? NaN : s[0] === "n" ? -Number(s.slice(1)) : Number(s));

export const encodeShare = (parts: SharePart[]) => (parts.length ? `${CURRENT.version}-${CURRENT.encode(parts)}` : "");

/** Never throws: a damaged link gives whatever parts survive. */
export function decodeShare(fragment: string): SharePart[] {
  const s = fragment.replace(/^#/, "");
  const cut = s.indexOf("-");
  if (cut < 0 || s.length > 4000) return [];
  return CODECS[s.slice(0, cut)]?.decode(s.slice(cut + 1)) ?? [];
}
