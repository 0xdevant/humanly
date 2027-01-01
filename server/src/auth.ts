import type { Store } from "./store/types.js";

/**
 * Accounts and bearer tokens.
 *
 * A random installation key scopes private reports and contributions.
 *
 * Tokens are stored **hashed**. A dump of the store must not yield working
 * credentials, and since the token is opaque and high-entropy there is nothing
 * to gain from a slow KDF — SHA-256 is the right tool for a random 256-bit
 * secret, where it would be the wrong one for a human-chosen password.
 *
 * WebCrypto rather than `node:crypto`: this runs on Workers, where the Node
 * module is not available without a compatibility flag, and WebCrypto is
 * present in both runtimes.
 */

const TOKEN_BYTES = 32;
const KEY_BYTES = 12;

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomBase64url(length: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(length)));
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface NewAccount {
  accountKey: string;
  /** Shown exactly once. We keep only the hash, so it cannot be recovered. */
  token: string;
}

export async function createAccount(store: Store): Promise<NewAccount> {
  const accountKey = `acct_${randomBase64url(KEY_BYTES)}`;
  const token = randomBase64url(TOKEN_BYTES);

  await store.createAccount({
    accountKey,
    tokenHash: await hashToken(token),
    createdAt: new Date().toISOString(),
  });

  return { accountKey, token };
}

/**
 * Resolves the caller from an Authorization header, or null.
 *
 * Lookup is by hash on an indexed column, so there is no comparison loop to
 * time and no need for a constant-time compare: an attacker learns nothing from
 * how long a miss takes on a 256-bit random key.
 */
export function makeAuthenticate(store: Store) {
  return async (authorization: string | undefined): Promise<string | null> => {
    const token = bearer(authorization);
    if (!token) return null;
    return store.accountByTokenHash(await hashToken(token));
  };
}

function bearer(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}
