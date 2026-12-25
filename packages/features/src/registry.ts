/** Every feature, looked up by the ids in features.json. Adding one: write a module, list it here, flag it on. */
import type { AppConfig } from "@lifeweave/domain";
import type { AnyFeature } from "./contract.ts";
import { about } from "./modules/about.tsx";
import { count } from "./modules/count.tsx";
import { event } from "./modules/event.tsx";
import { family } from "./modules/family.tsx";
import { generation } from "./modules/generation.tsx";
import { inspector } from "./modules/inspector.tsx";
import { journeys } from "./modules/journeys.tsx";
import { lifetime } from "./modules/lifetime.tsx";
import { list } from "./modules/list.tsx";
import { poster } from "./modules/poster.tsx";
import { share } from "./modules/share.tsx";
import { sound } from "./modules/sound.tsx";
import { twin } from "./modules/twin.tsx";

const OPTIONAL: AnyFeature[] = [generation, count, lifetime, twin, sound, family, journeys, share, poster];
/** The parts of the app itself: always on, built to the same contract. */
const CORE: AnyFeature[] = [inspector, event, list, about];

export function enabledFeatures(config: AppConfig): AnyFeature[] {
  const flags = config.features.features;
  const order = Object.keys(flags);
  return [...OPTIONAL.filter((f) => flags[f.id]?.enabled).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)), ...CORE];
}
