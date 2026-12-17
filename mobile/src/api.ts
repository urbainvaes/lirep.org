// The backend's API, as the website uses it (backend/app): same origin,
// the same session cookie.

import type { PracticeSummary } from "@web/api";
import type { BulletStats } from "@web/bulletStats";
import { ENGINE_FILES } from "@web/engine";
import type { ExplorerSettings } from "@web/explorer";
import { addMove, deleteSubtree, type StudyTree } from "@web/tree";

import { drop, keptGet } from "./kept";
import { offlineMode } from "./network";
import { send } from "./outbox";
import { applyAnswer, buildQueue, type PracticeState, seenAt, studyKnowledge, summarize } from "./practiceQueue";

export interface CalculationSettings {
  source?: "lichess" | "lirep";
  database?: "lichess" | "masters" | "player";
  minRating?: number | null;
  speeds?: string[];
  player?: string | null;
}

export interface StudyStats extends CalculationSettings {
  winProbability?: number;
  evalCp?: number;
  winProbabilityMovesFingerprint?: string;
  winProbabilityCalculatedAt?: string;
  evalMovesFingerprint?: string;
  evalCalculatedAt?: string;
  evalDepth?: number | null;
  evalSettings?: CalculationSettings;
  evalMethod?: number;
  evalMisses?: number;
  leafValue?: "explorer" | "stockfish" | "explorer-stockfish";
  scoreDepth?: number | null;
  nodesEvaluated?: number;
  explorerCalls?: number;
}

export interface Study {
  id: number;
  name: string;
  side: "white" | "black";
  tree: StudyTree;
  startNodeId: number | null;
  movesFingerprint?: string;
  /** One more at each save of its moves, name or settings. */
  revision?: number;
  stats?: StudyStats | null;
  archived?: boolean;
  explorerSettings?: ExplorerSettings | null;
  /** Why its stored moves can't be read (see the website's studyCard.ts). */
  broken?: string;
}

export type { PracticeSummary };

export interface Attempt {
  streak?: number;
  knowledge?: number;
  /** It waits in the outbox (offline). */
  later?: boolean;
  /** ...which the browser wouldn't store: it is sent only if the app stays
   * open until the connection is back. */
  unstored?: boolean;
}

/** Thrown when the session has ended: the app then asks to sign in. */
export class SignedOut extends Error {}

/** Thrown when the server answers a request with an error (`status`). */
export class ServerError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`${url}: ${status}`);
  }
}

/** Thrown in offline mode (network.ts) for what isn't kept on the phone. */
export class NotKept extends Error {}

/** Why loading failed, in short, for the screen. */
export function loadFailure(err: unknown): string {
  if (err instanceof NotKept) return "Offline mode is on, and this isn't kept on this phone yet.";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "No internet connection.";
  if (err instanceof ServerError) {
    return err.status >= 500 ? `Lirep's server failed (${err.status}); try again later.` : `Lirep refused the request (${err.status}).`;
  }
  return "Lirep can't be reached: network problem or the server down.";
}

async function fetchOk(url: string): Promise<Response> {
  // Offline mode: the copy the service worker keeps (public/sw.js), read
  // here, and no request at all (through the worker, the network would be
  // waited for first).
  if (offlineMode()) {
    const copy = await globalThis.caches?.match(url).catch(() => undefined);
    if (!copy) throw new NotKept(url);
    return copy;
  }
  const res = await fetch(url, { credentials: "same-origin" });
  if (res.status === 401) {
    drop();
    throw new SignedOut();
  }
  if (!res.ok) throw new ServerError(res.status, url);
  return res;
}

async function get<T>(url: string): Promise<T> {
  return (await fetchOk(url)).json() as Promise<T>;
}

// What the tabs are drawn from is kept in memory (kept.ts), so that a tap
// on a tab doesn't wait for the network. `old`, below: a copy over a
// minute old will do, for a screen that is drawn again once the server's
// answer has come (main.ts).

/** Fetches the main tabs' data ahead, so the first switch is quick too. */
export function prefetch(): void {
  for (const load of [studies, practiceSummary, () => leaderboard("score")]) void load().catch(() => {});
}

/** Where the app has Stockfish's files: under /m/, so that the service
 * worker sees them asked for and keeps them (vite.config.ts, sw.js). */
export const ENGINE_DIR = "/m/engine/";

/** Fetches each study the service worker doesn't keep yet, and its
 * practice queue, so that it keeps them (sw.js): a study never opened on
 * the phone can then be practised offline too. Stockfish likewise, for the
 * analysis offline. */
export async function keepForOffline(): Promise<void> {
  if (offlineMode()) return; // nothing is asked of the network
  try {
    for (const { id } of await studies()) {
      if (await caches.match(`/api/studies/${id}/practice/queue`)) continue;
      await study(id);
      await studyQueue(id);
    }
    for (const file of ENGINE_FILES) {
      if (!(await caches.match(ENGINE_DIR + file))) await (await fetch(ENGINE_DIR + file)).arrayBuffer();
    }
  } catch {
    // Offline, or signed out: next time.
  }
}

export interface Account {
  authenticated: boolean;
  username?: string;
  displayName?: string;
  preferences?: { badgeShine?: string; badgeIcons?: string };
}

/** Who is signed in: asked at the app's start; `old`, as the start had it
 * (the Profile tab, which then needn't wait). */
export const me = (old = false) => keptGet<Account>("/api/me", get, old);

/** A study as the server lists it: without its tree. */
export type StudyListItem = Omit<Study, "tree">;

/** The account's studies, in its order, without the archived ones. */
export async function studies(old = false): Promise<StudyListItem[]> {
  return (await keptGet<StudyListItem[]>("/api/studies", get, old)).filter((study) => !study.archived);
}

export const study = (id: number) => keptGet<Study>(`/api/studies/${id}`, get);

/** Puts `line` (from the initial position) into study `id` in place of
 * the move of yours where it leaves the prep, and of everything after that
 * move, as the website's Replace prep does; the study's tree as saved. The
 * study is read afresh first, so what was edited elsewhere meanwhile stays. */
export const replacePrep = (id: number, line: string[]) => changePrep(id, line, "replace");

/** Adds `line` (from the initial position) to study `id` where it leaves
 * the prep, after the moves already there, when that isn't with a move of
 * yours in place of the study's (Replace prep): an opponent's reply the
 * study doesn't answer, or going on past the end of the prep. Nothing is
 * deleted; the study's tree as saved, read afresh first. */
export const addToPrep = (id: number, line: string[]) => changePrep(id, line, "add");

async function changePrep(id: number, line: string[], how: "replace" | "add"): Promise<StudyTree> {
  if (offlineMode()) throw new Error("Offline mode is on: nothing was saved.");
  const study = await get<Study>(`/api/studies/${id}`);
  const tree = study.tree;
  let nodeId = tree.rootId;
  let at = 0;
  for (; at < line.length; at++) {
    const next = tree.nodes[nodeId].children.find((child) => tree.nodes[child].san === line[at]);
    if (next === undefined) break;
    nodeId = next;
  }
  const yours = (at % 2 === 0) === (study.side === "white");
  const replaced = tree.nodes[nodeId].children;
  const replaces = yours && replaced.length > 0;
  if (at === line.length || replaces !== (how === "replace")) {
    throw new Error("The study has changed meanwhile: this line no longer leaves its prep there. Nothing was saved.");
  }
  if (how === "replace") for (const child of [...replaced]) deleteSubtree(tree, child);
  for (const san of line.slice(at)) nodeId = addMove(tree, nodeId, san);
  // A starting point in what was deleted goes back to the default.
  const startNodeId = study.startNodeId !== null && study.startNodeId in tree.nodes ? study.startNodeId : null;
  let res: Response;
  try {
    res = await fetch(`/api/studies/${id}`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      // (With the revision just read: refused if the study is saved again meanwhile.)
      body: JSON.stringify({ name: study.name, tree, explorerSettings: study.explorerSettings ?? undefined, side: study.side, startNodeId, revision: study.revision }),
    });
  } catch {
    throw new Error("No connection: nothing was saved.");
  }
  if (res.status === 401) throw new Error("Signed out: sign in again to save.");
  if (res.status === 409) throw new Error("The study has changed meanwhile. Nothing was saved: try again.");
  if (!res.ok) throw new Error("The study couldn't be saved.");
  drop(`/api/studies/${id}`);
  drop("/api/studies");
  return tree;
}

/** Each study's practice summary, by id. A study with answers made here
 * since the summary was (a copy kept offline) has it worked out here, from
 * the states, as the server will have it. */
export async function practiceSummary(old = false): Promise<Record<string, PracticeSummary>> {
  const { summaries, madeAt } = await keptGet("/api/practice/summary", async (url) => {
    const res = await fetchOk(url);
    const summaries = (await res.json()) as Record<string, PracticeSummary>;
    return { summaries, madeAt: Date.parse(res.headers.get("Date") ?? "") || 0 };
  }, old);
  const now = Date.now();
  const result = { ...summaries };
  for (const [id, mine] of Object.entries(readLocal())) {
    const study = readServed()[id];
    if (!study || !result[id]) continue;
    if (!Object.values(mine).some((state) => seenAt(state) > madeAt - CLOCK_SKEW_MS)) continue;
    result[id] = { ...result[id], ...summarize(study.items, { ...study.states, ...mine }, now) };
  }
  return result;
}

// The practice states the server last sent with each study's queue (its
// copy may be one the service worker kept, offline), kept here for the
// summary too.
const SERVED_KEY = "lirep-m-served";
type Served = Record<string, { items: number[]; states: Record<string, PracticeState> }>;
let served: Served | null = null;

function readServed(): Served {
  if (!served) {
    try {
      const stored = JSON.parse(localStorage.getItem(SERVED_KEY) ?? "{}");
      served = stored && typeof stored === "object" ? stored : {};
    } catch {
      served = {};
    }
  }
  return served as Served;
}

function keepServed(id: number, items: number[], states: Record<string, PracticeState>): void {
  const all = readServed();
  all[String(id)] = { items, states };
  try {
    localStorage.setItem(SERVED_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked or full: kept for this visit only.
  }
}

// The states after the answers made here that a copy from the server may
// not know of yet (sent or waiting in the outbox), by study, as the server
// will have them: the next rounds are built from them while offline, and
// the dots know the streak. Dropped once a copy from the server has them.
const LOCAL_KEY = "lirep-m-practice";
// Older ones are dropped anyway: the server takes late answers only from
// the last 7 days (backend/app/practice.py's LATE_ANSWER_MAX).
const LOCAL_KEEP_MS = 7 * 24 * 3600_000;
// The server stores an answer's time as the phone said, unless that's
// ahead of its own clock, by at most a minute.
const CLOCK_SKEW_MS = 60_000;

type Local = Record<string, Record<string, PracticeState>>;

function readLocal(): Local {
  try {
    localStorage.removeItem("lirep-m-answered"); // what came before these
    const local = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "{}");
    return local && typeof local === "object" ? local : {};
  } catch {
    return {};
  }
}

function writeLocal(local: Local): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(local));
  } catch {
    // Storage blocked: offline, the next rounds may ask these again.
  }
}

/** Study `id`'s states, the answers made here included. */
function currentStates(id: number): Record<string, PracticeState> {
  return { ...readServed()[String(id)]?.states, ...readLocal()[String(id)] };
}

/** The positions to drill in the next round (see doc/practice.md); optional
 * when nothing is due or new, only review. The server's queue, unless
 * answers made here are missing from its copy (one kept offline): then
 * built here, the same way, with them. */
/** `within`: only these positions (a variation's, see variation.ts), the
 * round built here from the study's, the same way. */
export async function practiceQueue(id: number, within?: Set<number>): Promise<{ nodeIds: number[]; optional: boolean }> {
  const whole = await studyQueue(id);
  if (!within) return whole;
  const items = readServed()[String(id)]?.items;
  if (!items) return { nodeIds: whole.nodeIds.filter((nodeId) => within.has(nodeId)), optional: whole.optional };
  return buildQueue(items.filter((nodeId) => within.has(nodeId)), currentStates(id), Date.now());
}

async function studyQueue(id: number): Promise<{ nodeIds: number[]; optional: boolean }> {
  const url = `/api/studies/${id}/practice/queue`;
  const queue = await get<{
    nodeIds: number[];
    optional?: boolean;
    items?: number[];
    states?: Record<string, PracticeState>;
  }>(url);
  const fromServer = { nodeIds: queue.nodeIds, optional: Boolean(queue.optional) };
  if (!queue.items || !queue.states) return fromServer; // a copy from before they were sent
  keepServed(id, queue.items, queue.states);
  const local = readLocal();
  const mine = local[String(id)] ?? {};
  for (const [nodeId, state] of Object.entries(mine)) {
    const server = queue.states[nodeId];
    const known = server && seenAt(server) >= seenAt(state) - CLOCK_SKEW_MS;
    if (known || Date.now() - seenAt(state) > LOCAL_KEEP_MS) delete mine[nodeId];
  }
  if (Object.keys(mine).length) local[String(id)] = mine;
  else delete local[String(id)];
  writeLocal(local);
  if (!Object.keys(mine).length) return fromServer;
  return buildQueue(queue.items, currentStates(id), Date.now());
}

/** Study `id`'s knowledge, 0..1 (null: nothing to know), with the answers
 * made here; from the summary while its states aren't known. */
export async function practiceKnowledge(id: number, within?: Set<number>): Promise<number | null | undefined> {
  const study = readServed()[String(id)];
  if (study) {
    const items = within ? study.items.filter((nodeId) => within.has(nodeId)) : study.items;
    return studyKnowledge(items, currentStates(id), Date.now());
  }
  // A line's knowledge needs its positions, kept with the study's queue.
  if (within) return undefined;
  return (await practiceSummary())[String(id)]?.aggregateKnowledge;
}

/** Records a first answer: the position's streak after it (the server's,
 * or, offline, as the server will have it; unknown without the states),
 * `later` if it waits in the outbox, or null if the server refused it. */
export async function recordAttempt(id: number, nodeId: number, correct: boolean): Promise<Attempt | null> {
  const at = new Date().toISOString();
  let streak: number | undefined;
  if (readServed()[String(id)]) {
    const after = { ...applyAnswer(currentStates(id)[nodeId], correct), lastSeenAt: at };
    streak = after.streak;
    const local = readLocal();
    (local[String(id)] ??= {})[String(nodeId)] = after;
    writeLocal(local);
  }
  const result = await send(`/api/studies/${id}/practice/attempt`, { nodeId, correct, answeredAt: at });
  drop("/api/practice/summary");
  if (result.status === "offline") return { streak, later: true, unstored: !result.stored };
  if (result.status === "sent") return result.data as Attempt;
  const local = readLocal();
  delete local[String(id)]?.[String(nodeId)];
  writeLocal(local);
  return null;
}

/** Records a Bullet run (see bulletRun.ts): the updated stats, or null
 * (offline: it waits in the outbox). */
export async function recordRun(id: number, run: object): Promise<BulletStats | null> {
  const result = await send(`/api/studies/${id}/bullet/runs`, run);
  drop("/api/practice/summary");
  return result.status === "sent" ? (result.data as BulletStats) : null;
}

/** A leaderboard's row (backend/app/community.py), by expected score or
 * evaluation. */
export interface Ranked {
  rank: number | null;
  id: number;
  name: string;
  side: "white" | "black";
  owner: string | null;
  mine: boolean;
  winProbability?: number | null;
  evalCp?: number | null;
  badge?: StudyStats;
}

/** The leaderboard by expected score ("score") or evaluation ("eval"). */
export const leaderboard = (by: "score" | "eval", old = false) =>
  keptGet<Ranked[]>(by === "score" ? "/api/community/openings" : "/api/community/openings-by-eval", get, old);

/** Signing in with Lichess, then back to where the app was. */
export function signInUrl(): string {
  return `/auth/login?next=${encodeURIComponent(`/m/${location.hash}`)}`;
}
