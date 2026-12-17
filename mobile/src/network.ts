// Offline mode, chosen by hand: the dot at the top right of the tabs'
// screens (lists.ts). For a connection that comes and goes, where each
// request would be waited for. While it is on, no screen waits for the
// network, as when the phone itself is offline: the app reads the copies
// the service worker keeps (api.ts), and what it would send waits in the
// outbox (outbox.ts, held by main.ts). Kept on this phone until turned
// off, the app closed or not. (The boards' look is still asked of the
// server at the app's start, behind: frontend/src/board.ts.)

const KEY = "lirep-m-offline";

let mode: boolean | null = null;
const listeners = new Set<() => void>();

/** Whether offline mode is on. */
export function offlineMode(): boolean {
  if (mode === null) {
    try {
      mode = localStorage.getItem(KEY) === "1";
    } catch {
      mode = false; // blocked storage: off, and for this visit only
    }
  }
  return mode;
}

export function setOfflineMode(on: boolean): void {
  mode = on;
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Blocked storage: for this visit only.
  }
  listeners.forEach((listener) => listener());
}

/** `listener` is called whenever offline mode is turned on or off. */
export function onOfflineMode(listener: () => void): void {
  listeners.add(listener);
}

/** "held": offline mode is on; "offline": the phone says it has no
 * connection; else "online". */
export type Net = "online" | "offline" | "held";

export function net(): Net {
  if (offlineMode()) return "held";
  return globalThis.navigator?.onLine === false ? "offline" : "online";
}
