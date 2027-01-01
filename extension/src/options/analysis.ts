import { t } from "../i18n.js";
import { analyze, normalizeBase, permissionFor, PRESETS, validateModel, type Model, type Preset, type Profile } from "../model.js";
import { getProfile, patchSettings } from "../storage.js";
import { DEFAULT_SETTINGS, type Settings } from "../../../shared/src/settings.js";

const byId = (id: string) => document.getElementById(id)!;
const input = (id: string) => byId(id) as HTMLInputElement;
const editor = byId("modelEditor") as HTMLFieldSetElement;
const provider = byId("provider") as HTMLSelectElement;
const model = input("modelId");
const base = input("modelBase");
const key = input("modelKey");
const instructions = byId("instructions") as HTMLTextAreaElement;
const enable = input("llmGrading");
const status = byId("modelStatus");
const save = byId("saveModel") as HTMLButtonElement;
const test = byId("testModel") as HTMLButtonElement;
const forget = byId("forgetModel") as HTMLButtonElement;

for (const [value, preset] of Object.entries(PRESETS)) provider.add(new Option(preset.name, value));

let saved: Profile | undefined;
let target = "";
let dirty = false;
let reconnect = false;
let busy = false;
let ready = false;

function notify(message = "", error = false): void {
  status.textContent = t(message);
  status.dataset.error = String(error);
}

function refresh(): void {
  const selected = PRESETS[provider.value as Preset];
  editor.disabled = busy || !ready;
  enable.disabled = busy || !ready || !saved || (dirty && !enable.checked);
  byId("analysisToggle").hidden = !saved;
  byId("modelLabel").hidden = byId("customFields").hidden = !selected;
  save.hidden = !selected;
  save.disabled = !dirty && !reconnect;
  forget.hidden = !saved;
  test.hidden = byId("testHint").hidden = !saved || dirty;
  if (saved) {
    const active = saved.model + " · " + new URL(saved.base).host;
    byId("analysisLabel").textContent = t("Analyze eligible replies with {0}", active);
    byId("analysisDetails").textContent = [
      dirty ? t("Unsaved changes. Saving turns analysis off.") : "",
      t("Send the parent and reply text directly to this server."),
      t("This can include your own posts or limited-audience posts visible to you."),
    ].filter(Boolean).join(" ");
  }
  if (!selected) return;
  model.placeholder = t(selected.example);
  const suffix = { chat: "/chat/completions", responses: "/responses", messages: "/messages",
    gemini: "/models/{model}:generateContent", ollama: "/api/chat" }[selected.protocol];
  byId("urlHint").textContent = t("Requests use {0}. Use HTTPS or HTTP on localhost or 127.0.0.1.", suffix);
  let keep = false;
  try { keep = saved?.preset === provider.value && normalizeBase(base.value) === saved.base && !!saved.key; }
  catch { /* The user may be midway through editing a URL. */ }
  key.placeholder = t(keep ? "Saved • leave blank to keep" : "Enter a key if required");
}

function populate(profile?: Profile): void {
  saved = profile;
  provider.options[0]!.disabled = !!profile;
  provider.value = profile?.preset ?? "none";
  model.value = profile?.model ?? "";
  base.value = profile?.base ?? "";
  instructions.value = profile?.instructions ?? "";
  key.value = "";
  dirty = false;
  reconnect = false;
  ready = true;
  refresh();
}

export async function renderAnalysis(next: Settings): Promise<void> {
  enable.checked = next.llmGrading;
  if (target === next.analysisTarget) return refresh();
  const revision = target = next.analysisTarget;
  ready = false;
  editor.disabled = enable.disabled = true;
  notify();
  try {
    const profile = await getProfile();
    if (target !== revision) return;
    if (profile && profile.revision === revision) populate(profile);
    else if (!profile && revision === "none") populate();
    else throw new Error();
  } catch {
    notify("Couldn’t load this connection. Reload settings or reset the extension.", true);
  }
}

provider.addEventListener("change", () => {
  notify();
  if (provider.value === "none" || provider.value === saved?.preset) return populate(saved);
  base.value = PRESETS[provider.value as Preset]?.base ?? "";
  key.value = model.value = instructions.value = "";
  dirty = true;
  refresh();
});

for (const field of [base, key, model, instructions]) {
  field.addEventListener("input", () => {
    if (field === base) key.value = "";
    dirty = true;
    notify();
    refresh();
  });
}

async function releaseAccess(old: Profile | undefined, next?: Model | null): Promise<void> {
  if (!old) return;
  const origin = permissionFor(old.base);
  if (next && permissionFor(next.base) === origin) return;
  if (chrome.runtime.getManifest().host_permissions?.includes(origin)) return;
  await chrome.permissions.remove({ origins: [origin] });
}

async function replaceConnection(connection: Model | null, reset = false): Promise<void> {
  const old = saved;
  const next = await patchSettings(reset ? DEFAULT_SETTINGS : {}, connection);
  if (reset) {
    await chrome.storage.local.remove("theme");
  }
  target = next.analysisTarget;
  enable.checked = false;
  populate(connection ? { ...connection, revision: target } : undefined);
  notify(reset ? "Settings reset." : connection ? "Saved. Test the connection or turn on analysis below." :
    "Connection and key removed. Analysis is off.");
  try { await releaseAccess(old, connection); }
  catch { notify("Connection updated. Check site access in Chrome to remove the previous permission.", true); }
}

async function run(task: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  refresh();
  try { await task(); }
  catch { notify("Couldn’t update this connection. Check site access and try again.", true); }
  finally { busy = false; refresh(); }
}

save.addEventListener("click", () => {
  if (provider.value === "none") return;
  let connection: Model;
  try {
    connection = validateModel({
      preset: provider.value as Preset, base: base.value, key: key.value, model: model.value,
      instructions: instructions.value,
    }, saved);
  } catch (err) {
    return notify((err as Error).message, true);
  }
  void run(async () => {
    // Request only this host, synchronously from the user's click.
    const allowed = await chrome.permissions.request({ origins: [permissionFor(connection.base)] });
    if (!allowed) return notify("Site access was declined. Your previous settings are unchanged.", true);
    await replaceConnection(connection);
  });
});

test.addEventListener("click", () => void run(async () => {
  if (!saved || dirty) return;
  notify("Waiting for the model…");
  const active = saved;
  const result = await analyze(active, {
    parentText: "The library now opens at nine on Saturday.",
    replyText: "Does the book return open at nine too?",
  });
  if (active === saved) reconnect = !result.ok;
  if (active === saved) notify(result.ok ? "Connected. The model returned a valid score and reasons." : result.message, !result.ok);
}));

forget.addEventListener("click", () => {
  if (confirm(t("Remove this model, its key and instructions, and turn off analysis?"))) {
    void run(() => replaceConnection(null));
  }
});

export function resetSettings(): void {
  if (confirm(t("Clear mutes, model and API key, and restore default settings?"))) {
    void run(() => replaceConnection(null, true));
  }
}
