/** A plain static page. Also what runs as a claude.ai artifact (set VITE_ARTIFACT_URL when building for one). */
import "@fontsource-variable/commissioner";
import "@fontsource/marcellus";
import "@lifeweave/ui/styles.css";
import { artifactPlatform, Lifeweave, webPlatform } from "@lifeweave/app";
import { WorkerDataSource } from "@lifeweave/data";
import DataWorker from "@lifeweave/data/worker?worker";
import { defaultConfig } from "@lifeweave/domain/config";
import { createRoot } from "react-dom/client";

const artifact = import.meta.env.VITE_ARTIFACT_URL as string | undefined;
createRoot(document.getElementById("root")!).render(
  <Lifeweave config={defaultConfig} packs="packs/v1" createData={() => new WorkerDataSource(new DataWorker(), artifact ? "text" : "binary")} platform={artifact ? artifactPlatform(artifact) : webPlatform()} />,
);
