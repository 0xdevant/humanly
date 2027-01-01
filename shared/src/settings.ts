export const LANGUAGES = ["auto", "en", "zh-Hant", "zh-Hans", "es", "ja"] as const;
export type Language = typeof LANGUAGES[number];
export type Action = "collapse" | "badge" | "off";

export interface Settings {
  language: Language;
  /** Master switch. Off means the extension does nothing at all. */
  enabled: boolean;

  /** What to do with a post that reaches the farmed band. */
  action: Action;

  /** Minimum score for a visible action. Independent of referral bands. */
  threshold: number;

  /** Include the multilingual phrase library in local scores. */
  templateMode: boolean;

  /** Tune the crypto/InfoFi vocabulary signals up. Primary target audience. */
  web3Mode: boolean;

  /** Show manual report controls. This never authorizes an upload. */
  showReportFlags: boolean;

  /** Separate device-local consent to remote grading of borderline replies. */
  llmGrading: boolean;

  /** Revision of the saved model, or "none" until a profile is saved. */
  analysisTarget: string;

  /**
   * Send evidence about accounts that score in the farmed band to the shared
   * review queue.
   *
   * Separate from `llmGrading` and off by default, because it is a separate
   * decision: grading sends a reply you are reading so *you* get a verdict,
   * while contributing sends it so a stranger's account can be reviewed for a
   * list everyone downloads. Bundling the two would mean a user who wanted a
   * better filter silently became an accuser.
   */
  contribute: boolean;

  /** Per-signal weight multipliers, keyed by signal id. 1 = registry default. */
  signalWeights: Record<string, number>;

  /** Accounts the user muted personally. Never synced to the shared list. */
  localBlocklist: string[];

  /** Whether to consult the shared blocklist. */
  useSharedBlocklist: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  language: "auto",
  enabled: true,
  action: "collapse",
  // Measured, not chosen. On two real captured threads the organic one topped
  // out at 13 while the farmed one clustered from 22 upward, and the default of
  // 70 collapsed nothing whatsoever. 25 sits in that gap: it doubles detection
  // against 40 and keeps ~12 points of margin above anything organic scored.
  //
  // The margin is deliberate because of what the sample does NOT contain. The
  // organic thread is a scam exposé — angry and substantive, the easy case. A
  // thread of genuinely enthusiastic holders would look far more like the
  // farmed one, and the conviction signal cannot tell those apart. Until that
  // case is tested, margin is worth more than the extra detections, and the
  // slider is one click away in the popup for anyone who disagrees.
  threshold: 25,
  web3Mode: true,
  templateMode: true,
  llmGrading: false,
  analysisTarget: "none",
  showReportFlags: true,
  contribute: false,
  signalWeights: {},
  localBlocklist: [],
  useSharedBlocklist: false,
};

/**
 * Merge stored settings over defaults, dropping anything malformed.
 *
 * Storage outlives code: a user can carry settings written by an older
 * version, or a corrupted storage payload, into a newer one. Every field is
 * validated individually so one bad value degrades to its default instead of
 * taking the whole object — and a thrown error here would disable the
 * extension on every page load.
 */
export function coerceSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS, signalWeights: {}, localBlocklist: [] };
  if (typeof raw !== "object" || raw === null) return out;
  const v = raw as Record<string, unknown>;

  if (LANGUAGES.includes(v.language as Language)) out.language = v.language as Language;
  if (typeof v.enabled === "boolean") out.enabled = v.enabled;
  if (v.action === "collapse" || v.action === "badge" || v.action === "off") {
    out.action = v.action;
  }
  if (typeof v.threshold === "number" && Number.isFinite(v.threshold)) {
    out.threshold = Math.min(100, Math.max(0, Math.round(v.threshold)));
  }
  if (typeof v.templateMode === "boolean") out.templateMode = v.templateMode;
  if (typeof v.web3Mode === "boolean") out.web3Mode = v.web3Mode;
  if (typeof v.analysisTarget === "string" && /^[a-f0-9-]{36}$/.test(v.analysisTarget)) {
    out.analysisTarget = v.analysisTarget;
    out.llmGrading = v.llmGrading === true;
  }
  if (typeof v.showReportFlags === "boolean") out.showReportFlags = v.showReportFlags;
  if (typeof v.contribute === "boolean") out.contribute = v.contribute;
  if (typeof v.useSharedBlocklist === "boolean") {
    out.useSharedBlocklist = v.useSharedBlocklist;
  }

  if (typeof v.signalWeights === "object" && v.signalWeights !== null) {
    for (const [id, weight] of Object.entries(v.signalWeights)) {
      if (typeof weight === "number" && Number.isFinite(weight) && weight >= 0 && weight <= 3) {
        out.signalWeights[id] = weight;
      }
    }
  }

  if (Array.isArray(v.localBlocklist)) {
    out.localBlocklist = v.localBlocklist.filter((x): x is string => typeof x === "string");
  }

  return out;
}

export function effectiveWeights(settings: Settings): Record<string, number> {
  return settings.templateMode
    ? settings.signalWeights
    : { ...settings.signalWeights, "content.template_markers": 0 };
}
