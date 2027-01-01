import { coerceSettings, type Settings } from "../../shared/src/settings.js";
import type { Model, Profile } from "./model.js";

const KEY = "settings";
export const PROFILE_KEY = "private-model";

export function restrictStorage(): Promise<void> {
  return chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
}

// Used only by trusted extension pages and the worker. The public settings
// object carries a revision so stale tabs cannot submit to a different model.
export async function getProfile(): Promise<Profile | undefined> {
  return (await chrome.storage.local.get(PROFILE_KEY))[PROFILE_KEY] as Profile | undefined;
}

// Earlier builds synced both mutes and permission to send text. Keep the
// user's local preferences but require fresh consent on each installation.
// This runs only in the worker. Never remove the old copy before a good write.
export async function migrateSettings(): Promise<void> {
  const legacy = (await chrome.storage.sync.get(KEY))[KEY];
  if (legacy === undefined) return;
  if ((await chrome.storage.local.get(KEY))[KEY] === undefined) {
    await saveSettings({ ...coerceSettings(legacy), llmGrading: false, contribute: false });
  }
  await chrome.storage.sync.remove(KEY);
}

export async function getSettings(): Promise<Settings> {
  return coerceSettings((await chrome.storage.local.get(KEY))[KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: coerceSettings(settings) });
}

// Serialize rapid changes from one view. Always merge into the latest stored
// state so leaving Settings open cannot re-enable a switch changed in the popup.
let writes = Promise.resolve();
export function patchSettings(patch: Partial<Settings>, model?: Model | null): Promise<Settings> {
  const result = writes.then(async () => {
    const next = coerceSettings({ ...await getSettings(), ...patch });
    if (model === undefined) {
      await saveSettings(next);
    } else {
      await restrictStorage();
      const revision = model ? crypto.randomUUID() : "none";
      next.analysisTarget = revision;
      next.llmGrading = false;
      // Commit the destination and consent together, even across worker restarts.
      await chrome.storage.local.set({
        [KEY]: next,
        [PROFILE_KEY]: model ? { ...model, revision } : null,
      });
    }
    return next;
  });
  writes = result.then(() => {}, () => {});
  return result;
}

export function onSettingsChanged(fn: (settings: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
    if (area === "local" && changes[KEY]) fn(coerceSettings(changes[KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
