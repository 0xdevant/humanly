import { pruneFeedback } from "./feedback.js";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { MemoryStore } from "./store/memory.js";
import { openFileStore } from "./store/file.js";
import { createAccount, makeAuthenticate } from "./auth.js";
import { expire } from "./blocklist-service.js";
import type { Store } from "./store/types.js";

/**
 * Node entry point, for local work against the extension.
 *
 * Production runs on Workers (`worker.ts`) against D1. This exists because
 * developing the extension against a real server should not require a
 * Cloudflare account, and because `wrangler dev` is a heavier loop than
 * `npm run serve` when the thing being changed is the extension.
 */

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 8787);

  const dataPath = process.env.HUMANLY_DATA ?? process.env.STSU_DATA;
  const store: Store = dataPath ? await openFileStore(dataPath) : new MemoryStore();
  if (!dataPath) {
    console.warn("HUMANLY_DATA not set — running with an in-memory store. Nothing persists.");
  }

  const app = createApp({
    authenticate: makeAuthenticate(store),
    store,
    createAccount: () => createAccount(store),
  });

  // On Workers this is a Cron Trigger. Here it is a timer, which is fine
  // because the job is idempotent and cheap.
  const ageing = setInterval(() => {
    void Promise.all([expire(store), pruneFeedback(store)]).catch((error: unknown) => console.error("expiry failed", error));
  }, 86_400_000);
  ageing.unref();
  await Promise.all([expire(store), pruneFeedback(store)]);

  serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
    console.info(`Humanly community server listening on :${info.port}`);
  });
}

void main();
