import { execFileSync } from "node:child_process";
import type { D1Database, D1PreparedStatement } from "./d1.js";

/**
 * A `D1Database` backed by the `wrangler d1 execute` CLI.
 *
 * This exists so `npm run triage` can reach the production database without
 * adding an HTTP endpoint that writes to the shared blocklist. The listing path
 * is the one place in this system that can harm a real person, and giving it a
 * second, network-reachable entrance guarded only by a bearer token is a poor
 * trade against running one command with credentials you already have.
 *
 * It also means `D1Store` is reused unchanged rather than a third
 * implementation existing — the interface was extracted for exactly this.
 *
 * Slow, and deliberately so: every statement is a process spawn and a round
 * trip. That is fine for a human reviewing a queue and would be absurd on a
 * request path, which is the right shape for a tool only a reviewer runs.
 */

/**
 * A SQLite string literal.
 *
 * Wrangler's CLI has no parameter binding, so values are inlined — and some of
 * them are contributor-supplied reply text, which makes this the one place in
 * the project where a quoting mistake is an injection. SQLite has no backslash
 * escape inside string literals; doubling the single quote is the whole rule,
 * and it is complete.
 */
export function literal(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`refusing to inline ${value}`);
    return String(value);
  }
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** Substitutes `?` placeholders left to right. */
export function inline(query: string, values: readonly unknown[]): string {
  let index = 0;
  const out = query.replace(/\?/g, () => {
    if (index >= values.length) throw new Error("more placeholders than bound values");
    return literal(values[index++]);
  });
  if (index !== values.length) throw new Error("more bound values than placeholders");
  return out;
}

interface WranglerResult {
  results?: Record<string, unknown>[];
}

export interface WranglerOptions {
  database: string;
  /** False targets the local miniflare database, for testing this path. */
  remote?: boolean;
}

export function wranglerD1(options: WranglerOptions): D1Database {
  const run = (sql: string): Record<string, unknown>[] => {
    const raw = execFileSync(
      "npx",
      [
        "wrangler",
        "d1",
        "execute",
        options.database,
        options.remote === false ? "--local" : "--remote",
        "--json",
        "--command",
        sql,
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
    );

    // Wrangler prefixes its banner on some versions; the payload is the JSON
    // array, so parse from the first bracket rather than assuming clean output.
    const start = raw.indexOf("[");
    if (start === -1) return [];
    const parsed = JSON.parse(raw.slice(start)) as WranglerResult[];
    return parsed.flatMap((r) => r.results ?? []);
  };

  const statement = (query: string, values: readonly unknown[] = []): D1PreparedStatement => ({
    bind: (...next: unknown[]) => statement(query, next),
    first: async <T>() => (run(inline(query, values))[0] ?? null) as T | null,
    all: async <T>() => ({ results: run(inline(query, values)) as T[] }),
    run: async () => run(inline(query, values)),
  });

  return {
    prepare: (query: string) => statement(query),
    // Wrangler executes statements one at a time. Not atomic, and the callers
    // that use batch() are idempotent writes where a partial application is
    // re-applied rather than corrupted.
    batch: async (statements) => {
      const out: unknown[] = [];
      for (const s of statements) out.push(await s.run());
      return out;
    },
  };
}
