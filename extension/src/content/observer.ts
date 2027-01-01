export interface ObserverHandle {
  refresh(): void;
  disconnect(): void;
}

export interface ObserverOptions {
  onScan: () => void;
  onNavigate?: () => void;
  debounceMs?: number;
}

export function observePage({ onScan, onNavigate, debounceMs = 150 }: ObserverOptions): ObserverHandle {
  let timer: number | undefined;
  let lastUrl = location.href;

  function schedule(): void {
    // A trailing debounce can starve forever on a busy live timeline.
    if (timer !== undefined) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      onScan();
    }, debounceMs);
  }

  function checkRoute(): void {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    onNavigate?.();
    schedule();
  }

  const observer = new MutationObserver(() => {
    checkRoute();
    schedule();
  });

  observer.observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ["href", "data-testid", "data-user-id"],
  });
  // Patching history in an isolated content script misses page-world calls.
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener("currententrychange", checkRoute);
  window.addEventListener("popstate", checkRoute);
  schedule();

  return {
    refresh: schedule,
    disconnect() {
      clearTimeout(timer);
      observer.disconnect();
      navigation?.removeEventListener("currententrychange", checkRoute);
      window.removeEventListener("popstate", checkRoute);
    },
  };
}
