import type { Post } from "../../../../shared/src/types/post.js";
import type { Score } from "../../../../shared/src/types/score.js";
import type { Settings } from "../../../../shared/src/settings.js";

export type Outcome =
  | { kind: "none" }
  | { kind: "badge"; score: Score }
  | { kind: "collapse"; score: Score };

/**
 * Decides what happens to a post, separated from the DOM work so the
 * interaction between muting, threshold and action is testable.
 *
 * Order matters and is not obvious: an explicit mute is the user's own
 * judgement and outranks the score entirely, but it still respects the chosen
 * action — someone running in badge mode asked not to have posts collapsed,
 * and silently overriding that for muted accounts would be us deciding we know
 * better.
 */
export function decide(
  post: Post,
  score: Score,
  settings: Settings,
  blocklist: ReadonlySet<string> = new Set(),
): Outcome {
  if (!settings.enabled || settings.action === "off") return { kind: "none" };

  const personal = settings.localBlocklist.some(key => {
    const value = key.replace(/^@/, "").toLowerCase();
    return value === post.authorId.toLowerCase() || value === post.authorHandle?.toLowerCase();
  });
  const shared = settings.useSharedBlocklist && /^\d+$/.test(post.authorId) && blocklist.has(post.authorId);
  if (personal || shared) {
    const muted = mutedScore(post, !personal);
    return settings.action === "badge"
      ? { kind: "badge", score: muted }
      : { kind: "collapse", score: muted };
  }

  if (score.value < settings.threshold) return { kind: "none" };

  return settings.action === "badge"
    ? { kind: "badge", score }
    : { kind: "collapse", score };
}

export function mutedScore(post: Post, shared = false): Score {
  return {
    value: 100,
    band: "farmed",
    hits: [
      {
        id: shared ? "shared.listed" : "user.muted",
        family: "behavioral",
        strength: 1,
        points: 100,
        evidence: shared ? "account on the shared blocklist" : `you muted ${post.authorHandle ? "@" + post.authorHandle : "this account"}`,
      },
    ],
  };
}
