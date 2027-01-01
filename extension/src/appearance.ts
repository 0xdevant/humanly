// Theme changes are local to extension pages. Keep them out of the filter
// preferences so changing colors never triggers a scan of open feeds.
export function initAppearance(onError?: () => void): void {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const select = document.querySelector<HTMLSelectElement>("select#theme");
  const radios = document.querySelectorAll<HTMLInputElement>('input[name="theme"]');
  let preference = "system";

  function paint(): void {
    document.documentElement.dataset.theme = preference === "system"
      ? (system.matches ? "dark" : "light") : preference;
  }

  function render(value: unknown): void {
    preference = value === "light" || value === "dark" ? value : "system";
    if (select) select.value = preference;
    for (const radio of radios) radio.checked = radio.value === preference;
    paint();
  }

  system.addEventListener("change", paint);
  render("system");

  // Standalone HTML walkthroughs have no extension storage.
  if (location.protocol !== "chrome-extension:") return;
  const storage = chrome.storage.local;
  storage.onChanged.addListener(changes => {
    if (changes.theme) render(changes.theme.newValue);
  });
  void storage.get("theme").then(({ theme }) => render(theme)).catch(() => onError?.());

  function save(value: string): void {
    void storage.set({ theme: value }).catch(() => {
      render(preference);
      onError?.();
    });
  }
  select?.addEventListener("change", () => save(select.value));
  for (const radio of radios) radio.addEventListener("change", () => save(radio.value));
}
