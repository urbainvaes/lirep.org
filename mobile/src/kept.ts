// The server's answers the tabs are drawn from, kept in memory while the
// app is open, so that a tap on a tab doesn't wait for the network.
//
// - A copy under a minute old is the answer.
// - An older one is still the answer for who asks for it "old" (the tabs'
//   lists and the Profile, drawn at once): the server is then asked again
//   behind, and those who listen (onRenewed) are told when its answer has
//   come, to draw the screen again if it changed anything.
// - What the app changes itself (answers, runs, a study's prep) drops the
//   copies it makes stale: the next one who asks waits for the server.

const KEEP_MS = 60_000;

interface Copy {
  at: number;
  data: Promise<unknown>;
  /** The server is being asked again, behind. */
  renewing?: boolean;
}

const kept = new Map<string, Copy>();
const listeners: ((url: string, failure?: unknown) => void)[] = [];

/** `url`'s answer: the copy kept, or `load`'s. `old`: a copy over a minute
 * old is given too, and renewed behind. */
export function keptGet<T>(url: string, load: (url: string) => Promise<T>, old = false): Promise<T> {
  const copy = kept.get(url);
  if (copy && Date.now() - copy.at < KEEP_MS) return copy.data as Promise<T>;
  if (copy && old) {
    renew(url, load, copy);
    return copy.data as Promise<T>;
  }
  const data = load(url);
  kept.set(url, { at: Date.now(), data });
  // A failure isn't kept.
  data.catch(() => kept.get(url)?.data === data && kept.delete(url));
  return data;
}

function renew(url: string, load: (url: string) => Promise<unknown>, copy: Copy): void {
  if (copy.renewing) return;
  copy.renewing = true;
  load(url).then(
    (fresh) => {
      // Dropped meanwhile (the app changed what it holds): this answer
      // may be from before the change.
      if (kept.get(url) !== copy) return;
      kept.set(url, { at: Date.now(), data: Promise.resolve(fresh) });
      for (const tell of listeners) tell(url);
    },
    (failure) => {
      // Offline, say: the copy stays, and the next one who asks tries again.
      copy.renewing = false;
      for (const tell of listeners) tell(url, failure);
    },
  );
}

/** Drops `url`'s copy, or every copy. */
export function drop(url?: string): void {
  if (url === undefined) kept.clear();
  else kept.delete(url);
}

/** Every copy is an old one from now on: still given to who takes old
 * ones, and renewed. (Back online: the copies were read off the phone.) */
export function expire(): void {
  for (const copy of kept.values()) copy.at = -Infinity;
}

/** `tell` is called when an old copy's renewal has come (`url`), or has
 * failed (`failure`: why). */
export function onRenewed(tell: (url: string, failure?: unknown) => void): void {
  listeners.push(tell);
}
