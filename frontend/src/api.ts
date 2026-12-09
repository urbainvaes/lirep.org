// The website's requests to its own server, in one place: the session's
// cookie on each, JSON bodies, and a request that fails saying why. The
// mobile app has its own (mobile/src/api.ts, which also keeps answers for
// offline use) and shares this one's types.

import type { BulletStats } from "./bulletStats";

/** A request the server refused (`status`), or that never reached it
 * (`status` null); its message says why, in short, for the page. */
export class ApiError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
  ) {
    super(message);
  }
}

/** Why a request got the answer `status`, in short. */
export function refusal(status: number): string {
  if (status === 401) return "Your session has expired: sign in again.";
  if (status >= 500) return `Lirep's server failed (${status}); try again later.`;
  return `The server refused the request (${status}).`;
}

/** `fetch`, to this server: with the session's cookie, and with a request
 * that got no answer at all as an ApiError (offline, or the server out of
 * reach). Any answer is returned as it is, refusals included. */
export async function api(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiError(
      null,
      typeof navigator !== "undefined" && navigator.onLine === false
        ? "No internet connection."
        : "Couldn't reach lirep.org: network problem or the server down.",
    );
  }
}

/** The answers, if the server gave them all; else an ApiError saying why
 * the first one was refused. */
export function checked<T extends Response[]>(...responses: T): T {
  for (const res of responses) if (!res.ok) throw new ApiError(res.status, refusal(res.status));
  return responses;
}

/** What to tell the user when something failed: `what` couldn't be done,
 * then why, in short, if the request says (no connection, the server out
 * of reach or failing, signed out); else to try again. */
export function failure(what: string, err: unknown): string {
  return `${what} ${err instanceof ApiError ? err.message : "Please try again."}`;
}

/** A request with a JSON body. */
export function sendJson(url: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body: unknown, init: RequestInit = {}): Promise<Response> {
  return api(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...init });
}

/** The JSON a GET answers with; an ApiError if it is refused. */
export async function getJson<T>(url: string): Promise<T> {
  const res = await api(url);
  if (!res.ok) throw new ApiError(res.status, refusal(res.status));
  return res.json() as Promise<T>;
}

/** The study a page is about: its `?id=`, if any. */
export function studyIdFromUrl(): number | null {
  const id = new URLSearchParams(window.location.search).get("id");
  return id ? Number(id) : null;
}

/** One of your studies, whole; null if the server doesn't give it (not
 * found, or signed out). */
export async function fetchStudy<T>(id: number): Promise<T | null> {
  const res = await api(`/api/studies/${id}`);
  return res.ok ? (res.json() as Promise<T>) : null;
}

/** A study's practice, as /api/practice/summary has it. */
export interface PracticeSummary {
  totalItems: number;
  dueCount: number;
  newCount: number;
  aggregateKnowledge: number | null;
  bullet?: BulletStats;
}

/** Every study's practice summary, by study id. */
export function practiceSummaries(): Promise<Record<string, PracticeSummary>> {
  return getJson("/api/practice/summary");
}
