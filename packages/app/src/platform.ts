/** Host differences in one place. Each host picks one of these in its entry file. */
import type { Platform } from "@lifeweave/features";

interface Downloads {
  save(o: { filename: string; data: Blob }): Promise<unknown>;
}
interface ClaudeHost {
  use(name: "downloads"): Promise<Downloads | null>;
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    t.style.cssText = "position:fixed;opacity:0";
    document.body.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  }
}

function canShareFiles(): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File(["x"], "x.png", { type: "image/png" })] });
  } catch {
    return false;
  }
}

export function webPlatform(publicUrl?: string): Platform {
  return {
    async save(blob, name) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      return true;
    },
    copy,
    share: canShareFiles()
      ? async (o) => {
          try {
            await navigator.share({ title: o.title, url: o.url, files: o.file ? [o.file] : undefined });
            return true;
          } catch {
            return false; // closed without sharing
          }
        }
      : null,
    link: (f) => `${publicUrl ?? location.href.split("#")[0]}#${f}`,
  };
}

/** Inside a claude.ai artifact: downloads go through the host, and links must point at the artifact itself. */
export async function artifactPlatform(publicUrl: string): Promise<Platform> {
  const host = (window as unknown as { claude?: ClaudeHost }).claude;
  const wait = new Promise<null>((ok) => setTimeout(() => ok(null), 4000));
  const downloads = host ? await Promise.race([host.use("downloads").catch(() => null), wait]) : null;
  return {
    save: downloads
      ? async (data, filename) => {
          try {
            await downloads.save({ filename, data });
            return true;
          } catch {
            return false;
          }
        }
      : null,
    copy,
    share: null,
    link: (f) => `${publicUrl}#${f}`,
  };
}
