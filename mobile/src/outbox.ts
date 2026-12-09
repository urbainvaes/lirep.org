// What the app sends while offline waits here (practice answers, Bullet
// runs), in this browser, and goes out in order once the connection is
// back. Each carries the time it happened (answeredAt, finishedAt), so the
// server counts it then (backend/app/practice.py's _when), and an id of its
// own (eventId), so the server counts it once: one that reached it without
// its reply reaching here is sent again.

const KEY = "lirep-m-outbox";

interface Item {
  url: string;
  body: object;
}

function read(): Item[] {
  try {
    const items = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function write(items: Item[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Storage blocked: what's waiting is lost with the page.
  }
  listeners.forEach((listener) => listener(items.length));
}

const listeners = new Set<(waiting: number) => void>();

/** Told how many items wait, whenever that changes. */
export function onWaiting(listener: (waiting: number) => void): () => void {
  listeners.add(listener);
  listener(read().length);
  return () => listeners.delete(listener);
}

/** "sent", with the server's answer; "refused" (it won't take it, e.g. a
 * study since deleted); or "offline", and it waits here. */
type Result = { status: "sent"; data: unknown } | { status: "refused" } | { status: "offline" };

async function post(item: Item): Promise<Result> {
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
  for (let items = read(); items.length; items = read()) {
    if ((await post(items[0])).status === "offline") return;
    remove(items[0]);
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
  // Its id from the start: the same at every try.
  const item: Item = { url, body: { ...body, eventId: newEventId() } };
  if (read().length) {
    await flush();
    if (read().length) {
      write([...read(), item]);
      return { status: "offline" };
    }
  }
  const result = await post(item);
  if (result.status === "offline") write([...read(), item]);
  return result;
}

window.addEventListener("online", () => void flush());
