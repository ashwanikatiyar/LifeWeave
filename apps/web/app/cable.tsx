"use client";
import { WorkerDataSource } from "@lifeweave/data";
import { defaultConfig } from "@lifeweave/domain/config";
import dynamic from "next/dynamic";

// Three.js needs a browser, so the app loads there only.
const Lifeweave = dynamic(() => import("@lifeweave/app").then((m) => ({ default: () => <m.Lifeweave config={defaultConfig} packs={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/packs/v1`} createData={createData} platform={m.webPlatform(process.env.NEXT_PUBLIC_SITE_URL)} /> })), { ssr: false });
const createData = () => new WorkerDataSource(new Worker(new URL("./data-worker.ts", import.meta.url), { type: "module" }));

export const Cable = () => <Lifeweave />;
