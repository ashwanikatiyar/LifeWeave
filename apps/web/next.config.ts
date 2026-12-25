import type { NextConfig } from "next";
import { join } from "node:path";

const config: NextConfig = {
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  output: "export", // plain files: any static host works, and there is no server to keep awake
  reactStrictMode: false, // the engine owns a GPU device; mounting it twice in development only wastes one
  transpilePackages: ["@lifeweave/app", "@lifeweave/data", "@lifeweave/domain", "@lifeweave/features", "@lifeweave/render", "@lifeweave/ui"],
  turbopack: { root: join(import.meta.dirname, "../..") },
};
export default config;
