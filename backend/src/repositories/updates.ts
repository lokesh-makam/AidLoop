// Hints are best-effort. The normal authenticated reads remain authoritative.
type Notify = () => void;
const channels = new Map<string, Set<Notify>>();
export function subscribe(keys: string[], notify: Notify) {
  for (const key of keys) {
    const listeners = channels.get(key) ?? new Set<Notify>();
    listeners.add(notify);
    channels.set(key, listeners);
  }
  return () => {
    for (const key of keys) {
      const listeners = channels.get(key);
      listeners?.delete(notify);
      if (!listeners?.size) channels.delete(key);
    }
  };
}

export function publish(keys: Set<string>) {
  const listeners = new Set<Notify>();
  for (const key of keys) channels.get(key)?.forEach((fn) => listeners.add(fn));
  for (const notify of listeners) {
    try {
      notify();
    } catch {
      // A disconnected browser must never turn a successful write into an error.
    }
  }
}
