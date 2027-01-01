import type { Post } from "../../../shared/src/types/post.js";

// Import just the fields needed for local scoring. Preserve equality across
// authors, but never use pasted handles, URLs, labels or IDs in the page.
export function importThread(input: string): Post[] {
  if (input.length > 500_000) throw new Error("This copy is too large. Try a shorter thread.");
  const invalid = "Use Copy thread on an open X or Threads post, then paste the entire copy.";
  let parsed;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error(invalid);
  }
  const threads = parsed?.threads;
  if (!Array.isArray(threads) || threads.length !== 1) throw new Error(invalid);
  const thread = threads[0];
  if (typeof thread?.parent !== "string" || !Array.isArray(thread.replies) || !thread.replies.length) {
    throw new Error(invalid);
  }
  if (thread.replies.length > 150) throw new Error("Try a thread with at most 150 visible replies.");
  const authors = new Map<string, string>();
  const results: Post[] = [{
    id: "0", platform: "x", author: {}, authorId: "original", authorHandle: "original",
    text: thread.parent.slice(0, 8192),
  }];
  const ids = new Set<string>();
  for (const row of thread.replies) {
    if (typeof row?.authorId !== "string" || !row.authorId.trim() ||
      typeof row?.id !== "string" || !row.id || typeof row?.text !== "string") {
      throw new Error(invalid);
    }
    if (ids.has(row.id)) continue;
    ids.add(row.id);
    const author = authors.get(row.authorId) ?? "reader" + (authors.size + 1);
    authors.set(row.authorId, author);
    results.push({
      id: String(results.length), platform: "x", author: {}, authorId: author, authorHandle: author,
      text: row.text.slice(0, 8192),
    });
  }
  return results;
}
