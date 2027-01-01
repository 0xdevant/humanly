import type { Post } from "../../../shared/src/types/post.js";
import type { Score } from "../../../shared/src/types/score.js";
import { scorePost, scoreThread } from "../../../shared/src/scoring/score.js";

export type PageKind = "thread" | "feed";

/**
 * Coordination is a property of a reply set, so it only means anything on a
 * page where posts share a parent. On a timeline the posts are unrelated and
 * near-duplicate text between them is not evidence of anything — two accounts
 * posting the same stock phrase in different conversations is a coincidence,
 * not a swarm.
 */
export function detectPageKind(url: string): PageKind {
  try {
    const { pathname } = new URL(url);
    if (/\/status\/\d+/.test(pathname)) return "thread"; // x.com/user/status/123
    if (/\/post\/[^/]+/.test(pathname)) return "thread"; // threads.com/@user/post/abc
    return "feed";
  } catch {
    return "feed";
  }
}

export interface ThreadView {
  parent?: Post;
  replies: Post[];
}

/** The post id the URL points at — the focused post on a thread page. */
export function focusedPostId(url: string): string | null {
  try {
    const { pathname } = new URL(url);
    return (
      /\/status\/(\d+)/.exec(pathname)?.[1] ?? /\/post\/([^/]+)/.exec(pathname)?.[1] ?? null
    );
  } catch {
    return null;
  }
}

/**
 * Splits the visible posts into the one being replied to and the replies.
 *
 * The parent is identified by **matching the URL's post id**, not by taking the
 * first post in document order. Document order was wrong in a way that only
 * real data exposed: on a thread whose original post is a video with no text,
 * extraction returns null for it — there is nothing to score — so the first
 * *extracted* post is the top reply, and every other reply was then measured
 * against that reply instead of against the post.
 *
 * When nothing matches, the replies are returned with no parent rather than
 * with a guessed one. That is the honest state for a media-only post: there is
 * no text to refer to, so the referent signals abstain, while coordination —
 * which compares replies to each other — keeps working.
 */
export function buildThreadView(posts: Post[], kind: PageKind, url?: string): ThreadView {
  if (kind === "feed" || posts.length === 0) return { replies: posts };

  const focused = url ? focusedPostId(url) : null;
  const index = focused ? posts.findIndex((p) => p.id === focused) : 0;
  if (index === -1) return { replies: posts };

  return { parent: posts[index], replies: posts.filter((_, i) => i !== index) };
}

/** A permalink can survive an edit, a translation or a click on Show more. */
export function signatureOf(posts: Post[]): string {
  return JSON.stringify(posts);
}

export interface ScoredPost {
  post: Post;
  score: Score;
}

/**
 * Scores the currently visible posts, skipping work when nothing changed.
 *
 * Virtualized feeds fire mutations constantly while scrolling, and re-scoring
 * an unchanged set is pure waste. Scores legitimately move as more replies
 * load — a swarm looks more like a swarm once you can see more of it — so the
 * cache is keyed on the visible set rather than on individual posts.
 */
export interface PipelineOptions {
  /** Weights crypto/InfoFi farming vocabulary higher. */
  web3Mode?: boolean;
  /** Per-signal multipliers from settings. */
  weights?: Record<string, number>;
}

export class ScoringPipeline {
  private lastSignature = "";
  private lastResult: ScoredPost[] = [];

  constructor(private options: PipelineOptions = {}) {}

  /** Settings changed — new options invalidate every cached score. */
  configure(options: PipelineOptions): void {
    this.options = options;
    this.reset();
  }

  run(posts: Post[], kind: PageKind, url?: string): ScoredPost[] {
    const signature = kind + ":" + (url ? focusedPostId(url) : "") + ":" + signatureOf(posts);
    if (signature === this.lastSignature) return this.lastResult;

    const unique = [...new Map(posts.map(p => [p.id, p])).values()];
    const { parent, replies } = buildThreadView(unique, kind, url);

    let result: ScoredPost[];

    if (kind === "feed") {
      // Feed: the posts share no parent, so they are not a reply set and
      // coordination does not apply. Scoring them as one would flag any two
      // accounts that happened to use the same stock phrase in unrelated
      // conversations — a coincidence, not a swarm.
      result = replies.map((post) => ({
        post,
        score: scorePost(
          post,
          { siblings: [], web3Mode: this.options.web3Mode },
          { weights: this.options.weights },
        ),
      }));
    } else {
      // Attach the parent so signals that compare a reply against what it is
      // replying to have it available.
      const withParent: Post[] = !parent ? replies : replies.map((reply) => ({
        ...reply,
        parent: { id: parent.id, authorId: parent.authorId, text: parent.text, restricted: parent.restricted },
      }));
      const scores = scoreThread(withParent, {
        web3Mode: this.options.web3Mode,
        weights: this.options.weights,
      });
      result = withParent.map((post) => ({
        post,
        score: scores.get(post.id) ?? { value: 0, band: "clean" as const, hits: [] },
      }));
    }

    this.lastSignature = signature;
    this.lastResult = result;
    return result;
  }

  /** Called on SPA navigation — the previous page's cache is meaningless. */
  reset(): void {
    this.lastSignature = "";
    this.lastResult = [];
  }
}
