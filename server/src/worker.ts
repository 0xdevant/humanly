import { pruneFeedback } from "./feedback.js";
import { createApp } from "./app.js";
import { D1Store, type D1Database } from "./store/d1.js";
import { createAccount, makeAuthenticate } from "./auth.js";
import { expire } from "./blocklist-service.js";

/**
 * Cloudflare Workers entry point.
 *
 * The app itself is unchanged — it was already a pure function of its
 * dependencies, which is what made this port a matter of constructing them
 * differently rather than rewriting routes.
 *
 * Two things are Workers-shaped rather than Node-shaped. There is no process to
 * hold a store, so bindings arrive per request and the store is built per
 * request; and there is no `setInterval`, so blocklist ageing runs on a Cron
 * Trigger through `scheduled` instead of a timer.
 */

export interface Env {
  DB: D1Database;
  /** Optional so local runs and tests work without the binding. */
  API_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

function build(env: Env) {
  const store = new D1Store(env.DB);

  return createApp({
    authenticate: makeAuthenticate(store),
    store,
    createAccount: () => createAccount(store),
  });
}

// Keep per-isolate rate limits separate for distinct database bindings.
const apps = new WeakMap<Env, ReturnType<typeof build>>();

export default {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    // The limits inside the app live in one isolate. This one is shared by every
    // isolate in a Cloudflare location, and runs before any database work.
    if (env.API_LIMIT && new URL(request.url).pathname.startsWith("/v1/")) {
      const key = request.headers.get("cf-connecting-ip") ?? "unknown";
      if (!(await env.API_LIMIT.limit({ key })).success) {
        return Response.json({ error: "rate_limited" }, { status: 429, headers: { "cache-control": "no-store" } });
      }
    }
    let app = apps.get(env);
    if (!app) {
      app = build(env);
      apps.set(env, app);
    }
    return app.fetch(request, env, ctx as never);
  },

  /**
   * Cron Trigger. Prunes older feedback, ages entries off the shared list and drops tombstones nobody
   * needs any more — the list has to be able to forget, or it becomes a
   * permanent record of accusations nobody re-checked.
   *
   * Idempotent, so a missed or doubled run costs nothing.
   */
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const store = new D1Store(env.DB);
    await Promise.all([expire(store), pruneFeedback(store)]);
  },
};
