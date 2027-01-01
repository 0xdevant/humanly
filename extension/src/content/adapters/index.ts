import type { PlatformAdapter } from "./types.js";
import { xAdapter } from "./x.js";
import { threadsAdapter } from "./threads.js";

export const ADAPTERS: readonly PlatformAdapter[] = [xAdapter, threadsAdapter];

export function adapterFor(hostname: string): PlatformAdapter | null {
  return ADAPTERS.find((adapter) => adapter.matches(hostname)) ?? null;
}

export type { PlatformAdapter } from "./types.js";
export { xAdapter } from "./x.js";
export { threadsAdapter } from "./threads.js";
