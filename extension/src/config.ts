// Optional community service. Keep the deployed hostname and manifest in sync.
// Direct model requests never use these endpoints.
export const API_ORIGIN = "https://deslop.clawify.dev";

export const ENDPOINTS = {
  /** Public, unauthenticated, CDN-cacheable. */
  blocklistDelta: `${API_ORIGIN}/v1/delta`,
  /** Issues an installation token for reports and contributions. */
  accounts: `${API_ORIGIN}/v1/accounts`,
  feedback: `${API_ORIGIN}/v1/feedback`,
  contribute: `${API_ORIGIN}/v1/contribute`,
} as const;
