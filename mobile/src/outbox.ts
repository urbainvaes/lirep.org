// What the app sends while offline waits here (practice answers, Bullet
// runs), in this browser, and goes out in order once the connection is
// back. Each carries the time it happened (answeredAt, finishedAt), so the
// server counts it then (backend/app/practice.py's _when), and an id of its
// own (eventId), so the server counts it once: one that reached it without
// its reply reaching here is sent again.
//
// What waits belongs to the account that made it: it is sent only while
// that account is signed in. Another account signing in on this browser
// leaves it where it is, for its owner's next sign-in (sent with the other
// account's session, the server would refuse it, and it would be dropped).

const KEY = "lirep-m-outbox";
const USER_KEY = "lirep-m-outbox-user";

interface Item {
  url: string;
  body: object;
  /** Whose it is: the account's username, in lower case. Absent from what
   * was queued before accounts were kept: whoever is signed in sends it. */
  user?: string;
}

// The account signed in, once the server has said so in this page (main.ts
// tells, or identify() asks); and the last one known, kept, for what is
// queued while the server can't be asked.
let verified: string | null = null;

function lastUser(): string | undefined {
  try {
    return localStorage.getItem(USER_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The account signed in is `username` (the server said so), or nobody. */
export function setUser(username: string | null): void {
  verified = username?.toLowerCase() ?? null;
  if (verified) {
    try {
      localStorage.setItem(USER_KEY, verified);
    } catch {
      // Known for this page all the same.
    }
  }
  notify();
}

/** Who is signed in, asking the server unless it is known: null if nobody
 * is, or if the server can't be asked. */
async function identify(): Promise<string | null> {
  if (verified) return verified;
  try {
    const res = await fetch("/api/me", { credentials: "same-origin" });
    const me = res.ok ? await res.json() : null;
    if (me?.authenticated && typeof me.username === "string") setUser(me.username);
  } catch {
    // Offline: not known.
  }
  return verified;
}

const isOf = (item: Item, user: string | undefined) => item.user === undefined || item.user === user;
/** What waits for the account using the app (as far as is known). */
const mine = (items: Item[]) => items.filter((item) => isOf(item, verified ?? lastUser()));

// What waits when the browser wouldn't store it (storage full or blocked):
// kept here, so it is still sent if the connection comes back while the
// page is open, and lost with the page. Null while storage works.
let unstored: Item[] | null = null;

function read(): Item[] {
  if (unstored) return unstored;
  try {
    const items = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

/** Whether the browser stored them (else they are only kept in the page). */
function write(items: Item[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
    unstored = null;
  } catch {
    unstored = items;
  }
  notify();
  return unstored === null;
}

const listeners = new Set<(waiting: number, stored: boolean) => void>();

function notify(): void {
  const waiting = mine(read()).length;
  listeners.forEach((listener) => listener(waiting, unstored === null));
}

/** Told how many of the account's items wait, and whether the browser has
 * stored them (else they last only as long as the page), whenever that
 * changes. */
export function onWaiting(listener: (waiting: number, stored: boolean) => void): () => void {
  listeners.add(listener);
  listener(mine(read()).length, unstored === null);
  return () => listeners.delete(listener);
}

/** "sent", with the server's answer; "refused" (it won't take it, e.g. a
 * study since deleted); or "offline", and it waits here: `stored` by the
 * browser, or, if it wouldn't, only for as long as the page stays open. */
type Result = { status: "sent"; data: unknown } | { status: "refused" } | { status: "offline"; stored: boolean };

type Posted = { status: "sent"; data: unknown } | { status: "refused" } | { status: "offline" };

// Held (offline mode, chosen by hand: network.ts): nothing is sent, and
// everything waits, as with no connection.
let held = false;

/** Holds what is to be sent, or lets it go again (and sends what waits). */
export function hold(on: boolean): void {
  held = on;
  if (!on) void flush();
}

async function post(item: Item): Promise<Posted> {
  if (held) return { status: "offline" };
  let res: Response;
  try {
    res = await fetch(item.url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(item.body),
    });
  } catch {
    return { status: "offline" };
  }
  // Signed out, or the server down: try again later. Anything else it
  // refuses would be refused again.
  if (res.status === 401) verified = null; // who is signed in is asked again
  if (res.status === 401 || res.status >= 500) return { status: "offline" };
  if (!res.ok) return { status: "refused" };
  return { status: "sent", data: await res.json().catch(() => null) };
}

/** An id for something sent: a UUID where the browser makes them. */
function newEventId(): string {
  const random = globalThis.crypto?.randomUUID?.();
  return random ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/** Takes `item` out of what waits (itself, wherever it is by now: another
 * tab may have added or sent things meanwhile). */
function remove(item: Item): void {
  const key = JSON.stringify(item);
  const items = read();
  const index = items.findIndex((other) => JSON.stringify(other) === key);
  if (index >= 0) write([...items.slice(0, index), ...items.slice(index + 1)]);
}

async function drain(): Promise<void> {
  if (held) return;
  // Only the signed-in account's, and only once it is known who that is.
  const user = await identify();
  if (!user) return;
  for (;;) {
    const item = read().find((waiting) => isOf(waiting, user));
    if (!item) return;
    if ((await post(item)).status === "offline") return;
    remove(item);
  }
}

let flushing: Promise<void> | null = null;

/** Sends what's waiting, oldest first, until done or still offline. One
 * tab at a time, where the browser can arrange it (Web Locks): two would
 * each send everything. */
export function flush(): Promise<void> {
  // Schedule the drain after assigning its promise, even when it is empty.
  flushing ??= Promise.resolve().then(async () => {
    try {
      const locks = globalThis.navigator?.locks;
      if (locks) await locks.request("lirep-m-outbox", drain);
      else await drain();
    } finally {
      flushing = null;
    }
  });
  return flushing;
}

/** Sends `body` to `url` now, or keeps it for later behind what already
 * waits (so things arrive in order). */
export async function send(url: string, body: object): Promise<Result> {
  // Its id from the start: the same at every try. And whose it is.
  const item: Item = { url, body: { ...body, eventId: newEventId() }, user: verified ?? lastUser() };
  if (mine(read()).length) {
    await flush();
    if (mine(read()).length) return { status: "offline", stored: write([...read(), item]) };
  }
  const result = await post(item);
  if (result.status === "offline") return { status: "offline", stored: write([...read(), item]) };
  return result;
}

window.addEventListener("online", () => void flush());
