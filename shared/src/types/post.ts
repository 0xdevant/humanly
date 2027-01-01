export type Platform = "x" | "threads";

/**
 * The platform-agnostic unit every adapter produces and everything downstream
 * consumes. Adding Reddit or Bluesky later means one new adapter emitting this
 * shape — nothing else changes.
 */
export interface Post {
  /** Platform-native post id. */
  id: string;
  platform: Platform;

  /**
   * Stable numeric account id. Never the @handle: handles get recycled, and a
   * handle-keyed judgement eventually lands on whoever inherits the name.
   */
  authorId: string;
  /** Display only — for UI, never for identity or blocklist keys. */
  authorHandle?: string;
  authorDisplayName?: string;

  text: string;
  /** A visible restriction marker. Absence does not establish visibility. */
  restricted?: boolean;
  createdAt?: Date;

  /** Set when this post is a reply. Coordination signals need the parent. */
  parent?: {
    id: string;
    authorId: string;
    text: string;
    restricted?: boolean;
  };

  /**
   * The heading of the platform's own section this post sits under, verbatim —
   * X's "Probable spam", "Discover more", "Show more replies", or the localised
   * equivalent.
   *
   * **Deliberately not a scoring input.** X's spam verdict is the platform's
   * own classifier, and consuming it would mean inheriting its biases and its
   * errors while adding nothing a user can see — X has already folded those
   * replies away. Its worth is as measurement: a free second opinion on every
   * capture, and the baseline that says which farming we catch that the
   * platform does not. That comparison is the product's whole justification, so
   * it is worth recording and worth keeping out of the score.
   */
  section?: string;

  author: AuthorMetadata;
}

/**
 * Everything here is optional by design. DOM extraction yields a thin subset;
 * richer fields arrive later from XHR interception or server-side enrichment.
 * Signals must degrade gracefully rather than assume availability — a signal
 * that can't evaluate returns null rather than guessing.
 */
export interface AuthorMetadata {
  verified?: boolean;
  createdAt?: Date;
  followerCount?: number;
  followingCount?: number;
  postCount?: number;
  hasDefaultAvatar?: boolean;
}
