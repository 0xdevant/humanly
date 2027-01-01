import type { Post } from "../../../shared/src/types/post.js";

/**
 * Turns the last scan into a labelling fixture.
 *
 * This used to be a standalone script pasted into the console, carrying its own
 * copy of the DOM extraction. That copy was the problem: the same Threads bug —
 * post text coming out as handle, date, body, then engagement counts — had to be
 * found and fixed twice, once in each implementation, and nothing guaranteed the
 * two stayed in step. A fixture captured by different code than the extension
 * scores with is measuring the wrong thing.
 *
 * So capture reads the posts the adapter already extracted. A capture that looks
 * wrong now *is* an adapter bug, visible before it reaches the scoring numbers
 * rather than after.
 */

export interface CaptureOptions {
  /** Cap the reply count — see the "Discover more" note below. */
  limit?: number;
}

export interface CaptureReply {
  id: string;
  authorId: string;
  handle?: string;
  text: string;
  /**
   * The platform's own section heading, verbatim — "Probable spam", "Discover
   * more". Recorded because it is a free second opinion on every capture and
   * the baseline worth measuring against; never fed to the score.
   */
  section?: string;
  /** Ground truth, filled in by `npm run label`. */
  swarm: null;
}

export interface CaptureFixture {
  _note: string;
  threads: [{ id: string; parent: string; replies: CaptureReply[] }];
}

export type CaptureResult =
  | {
      ok: true;
      fixture: CaptureFixture;
      distinctAuthors: number;
      /** Reply counts per platform section, in the order the sections appear. */
      sections: { name: string; count: number }[];
    }
  | { ok: false; reason: "no-posts" | "no-parent" };

/**
 * Groups replies by the platform's own section, preserving document order.
 *
 * This is what makes the "Discover more" boundary visible rather than something
 * to eyeball: X appends unrelated recommended posts below the real replies
 * under a heading of their own, and there is no way to know from the text where
 * the conversation stopped. Printing the section breakdown turns the cut into a
 * number the person capturing can read off.
 */
function groupSections(replies: readonly CaptureReply[]): { name: string; count: number }[] {
  const groups: { name: string; count: number }[] = [];
  for (const reply of replies) {
    const name = reply.section ?? "replies";
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.count += 1;
    else groups.push({ name, count: 1 });
  }
  return groups;
}

/**
 * Posts carry their parent rather than the parent being a post in the list —
 * that is what the pipeline hands downstream — so the parent text is recovered
 * from any reply. On a feed there is no parent at all, and a reply set without
 * the post it replies to cannot be labelled or scored for coordination.
 */
export function buildCapture(
  posts: readonly Post[],
  host: string,
  options: CaptureOptions = {},
): CaptureResult {
  if (posts.length === 0) return { ok: false, reason: "no-posts" };

  const parent = posts[0]?.parent;
  if (!parent) return { ok: false, reason: "no-parent" };

  const replies = posts.slice(0, options.limit ?? posts.length).map(
    (post): CaptureReply => ({
      id: post.id,
      authorId: post.authorId,
      handle: post.authorHandle,
      text: post.text,
      ...(post.section ? { section: post.section } : {}),
      swarm: null,
    }),
  );

  return {
    ok: true,
    distinctAuthors: new Set(replies.map((r) => r.authorId)).size,
    sections: groupSections(replies),
    fixture: {
      _note:
        `Captured from ${host} on ${new Date().toISOString()} by the extension's ` +
        "own adapter. Label each reply: true = farmed/coordinated, false = organic. " +
        "authorId is derived from the handle and is provisional — resolve it to the " +
        "platform's numeric id before using this for anything blocklist-related.",
      threads: [{ id: `capture-${Date.now()}`, parent: parent.text, replies }],
    },
  };
}
