// localStorage-backed filter persistence keyed by view. Storage can be
// unavailable (private mode, quota, non-browser runtimes), so every access is
// guarded and failures fall back to the provided default.
const STORAGE_PREFIX = 'docclassifier:filters:';

export function loadFilterState<T extends Record<string, unknown>>(
  viewKey: string,
  fallback: T,
): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${viewKey}`);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return fallback;
    return { ...fallback, ...(parsed as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function saveFilterState(viewKey: string, state: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${viewKey}`, JSON.stringify(state));
  } catch {
    // Persistence is a convenience only; ignore quota/private-mode failures.
  }
}
