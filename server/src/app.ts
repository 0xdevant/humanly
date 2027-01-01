import { parseFeedback } from "../../shared/src/feedback.js";
import { receiveFeedback } from "./feedback.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { Store } from "./store/types.js";
import { delta } from "./blocklist-service.js";
import { report, validateReport } from "./reports.js";
import { contribute, validateContribution } from "./contributions.js";
import { RateLimiter } from "./ratelimit.js";

export interface AppDeps {
  /** Resolves the caller from the request. Returns null when unauthenticated. */
  authenticate(authorization: string | undefined): Promise<string | null>;
  store: Store;
  /** Mints an account and returns its one-time token. */
  createAccount?(): Promise<{ accountKey: string; token: string }>;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.use(
    "/*",
    cors({
      // The extension calls from the page's origin, so the allowlist is the
      // platforms we run on rather than a single app origin.
      origin: ["https://x.com", "https://twitter.com", "https://www.threads.com"],
      allowMethods: ["POST", "GET", "OPTIONS"],
      allowHeaders: ["content-type", "authorization"],
    }),
  );

  app.use("/v1/*", bodyLimit({ maxSize: 32 * 1024 }));
  app.get("/health", (c) => c.json({ ok: true }));

  registerAccountRoutes(app, deps);
  registerBlocklistRoutes(app, deps);

  return app;
}

function registerAccountRoutes(app: Hono, deps: AppDeps): void {
  if (!deps.createAccount) return;
  const create = deps.createAccount;
  const limiter = new RateLimiter(5, 60 * 60_000);

  app.post("/v1/accounts", async (c) => {
    if (!limiter.allow(clientKey(c.req.raw, c.req.header("x-forwarded-for")))) {
      return c.json({ error: "rate_limited" }, 429);
    }
    const account = await create();
    // The token is returned exactly once; only its hash is stored.
    c.header("cache-control", "no-store");
    return c.json(account, 201);
  });
}

function registerBlocklistRoutes(app: Hono, deps: AppDeps): void {
  const store = deps.store;
  const limiter = new RateLimiter(20, 60 * 60_000);
  // Higher than reports because contributing is automatic while browsing a
  // farmed thread, where a burst is normal rather than suspicious.
  const contributions = new RateLimiter(200, 60 * 60_000);

  /**
   * The shared list. No auth, no credentials, no identifiers — a version number
   * in, a difference out — which is what makes the claim testable with a proxy
   * log rather than merely asserted.
   *
   * Only the shared list schedules requests. Reports require explicit action.
   */
  app.get("/v1/delta", async (c) => {
    const since = Number.parseInt(c.req.query("since") ?? "0", 10);
    const body = await delta(store, Number.isNaN(since) ? 0 : since);

    // Safe to cache: the response is a pure function of (since, version), and
    // a client briefly serving from cache is one sync interval behind at worst.
    c.header("cache-control", "public, max-age=300");
    c.header("access-control-allow-origin", "*");
    return c.json(body);
  });

  /**
   * Contributed evidence. Authenticated, because the account is what makes a
   * corroboration count mean anything at all, and rate-limited on top.
   *
   * It records and ranks. It never lists — see contributions.ts for why the
   * ceiling on automation is lower than the original plan assumed.
   */
  app.post("/v1/contribute", async (c) => {
    const accountKey = await deps.authenticate(c.req.header("authorization"));
    if (!accountKey) return c.json({ error: "unauthenticated" }, 401);
    if (!contributions.allow(accountKey)) return c.json({ error: "rate_limited" }, 429);

    const input = validateContribution(await c.req.json().catch(() => null));
    if (!input) return c.json({ error: "invalid request" }, 400);

    const result = await contribute(store, accountKey, input);
    return c.json({ queued: true, ...result }, 202);
  });

  // Explicit, editable examples live in a separate queue from account reports.
  const feedback = new RateLimiter(30, 60 * 60_000);
  const feedbackBySource = new RateLimiter(120, 60 * 60_000);
  app.post("/v1/feedback", async c => {
    c.header("cache-control", "no-store");
    const key = await deps.authenticate(c.req.header("authorization"));
    if (!key) return c.json({ error: "unauthenticated" }, 401);
    if (!feedback.allow(key) || !feedbackBySource.allow(clientKey(c.req.raw, undefined))) {
      return c.json({ error: "rate_limited" }, 429);
    }
    const example = parseFeedback(await c.req.json().catch(() => null));
    if (!example) return c.json({ error: "invalid_example" }, 400);
    const result = await receiveFeedback(store, key, example);
    return c.json(result, result.duplicate ? 200 : 202);
  });

  app.get("/v1/feedback", async c => {
    c.header("cache-control", "no-store");
    const key = await deps.authenticate(c.req.header("authorization"));
    if (!key) return c.json({ error: "unauthenticated" }, 401);
    const records = await store.feedbackFor(key, 20);
    return c.json({ reports: records.map(r => ({
      receipt: r.id.slice(0, 12), createdAt: r.createdAt, status: r.status,
      label: r.example.label, platform: r.example.platform,
    })) });
  });

  app.post("/v1/reports", async (c) => {
    if (!limiter.allow(clientKey(c.req.raw, c.req.header("x-forwarded-for")))) {
      return c.json({ error: "rate_limited" }, 429);
    }

    const input = validateReport(await c.req.json().catch(() => null));
    if (!input) return c.json({ error: "invalid request" }, 400);

    const record = await report(store, input);
    // Only the queue state comes back. Reporting is not a vote and the response
    // should not imply that it was one.
    return c.json({ queued: true, status: record.status }, 202);
  });
}

/**
 * Rate-limit key. Falls back to a single shared bucket when no forwarded
 * address is available, which throttles harder than it should rather than not
 * at all — the wrong direction to fail is the one that leaves the write paths
 * open.
 */
function clientKey(request: Request, forwardedFor: string | undefined): string {
  const edge = request.headers.get("cf-connecting-ip");
  if (edge) return edge;
  const first = forwardedFor?.split(",")[0]?.trim();
  if (first) return first;
  return new URL(request.url).hostname;
}
