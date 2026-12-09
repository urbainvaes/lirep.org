import assert from "node:assert/strict";
import test from "node:test";

import { load } from "./load.mjs";

// The page's world, as far as the requests go: `fetch` answers by URL (a
// Response, or an Error for a request that gets no answer).
function world(answers, online = true) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const key = Object.keys(answers).find((k) => String(url).startsWith(k));
    const answer = key === undefined ? new Response("{}", { status: 404 }) : answers[key];
    const value = typeof answer === "function" ? answer() : answer;
    if (value instanceof Error) throw value;
    return value.clone();
  };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: online }, configurable: true });
  globalThis.window ??= globalThis; // for its timers
  return calls;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("a request carries the session's cookie, and a JSON body as JSON", async () => {
  const { api, sendJson } = await load("api");
  const calls = world({ "/api/": json({}) });
  await api("/api/studies");
  await sendJson("/api/studies/3/shared", "PUT", { shared: false });
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.deepEqual(
    { ...calls[1].init },
    { credentials: "same-origin", method: "PUT", headers: { "Content-Type": "application/json" }, body: '{"shared":false}' },
  );
});

test("a request that gets no answer says why: offline, or the server out of reach", async () => {
  const { api, ApiError } = await load("api");
  world({ "/api/": new TypeError("Failed to fetch") }, false);
  await assert.rejects(api("/api/me"), (err) => err instanceof ApiError && err.status === null && err.message === "No internet connection.");
  world({ "/api/": new TypeError("Failed to fetch") }, true);
  await assert.rejects(api("/api/me"), /Couldn't reach lirep\.org/);
});

test("getJson gives the answer's JSON, or says why it was refused", async () => {
  const { getJson, fetchStudy, ApiError } = await load("api");
  world({ "/api/studies/1": json({ id: 1 }), "/api/studies/2": json({ detail: "not found" }, 404), "/api/down": json({}, 503), "/api/mine": json({}, 401) });
  assert.deepEqual(await getJson("/api/studies/1"), { id: 1 });
  await assert.rejects(getJson("/api/mine"), (err) => err instanceof ApiError && err.status === 401 && /session has expired/.test(err.message));
  await assert.rejects(getJson("/api/down"), /server failed \(503\)/);
  await assert.rejects(getJson("/api/studies/2"), /refused the request \(404\)/);
  // A study that isn't given is null, not an error.
  assert.deepEqual(await fetchStudy(1), { id: 1 });
  assert.equal(await fetchStudy(2), null);
});

// The Explorer's client, asking Lichess with the account's token.
const settings = { enabled: true, source: "lichess", database: "lichess", player: null, minRating: 1600, speeds: ["blitz"] };
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const LICHESS = "https://explorer.lichess.org/";
const signedIn = { "/api/me": json({ authenticated: true }), "/api/lichess-token": json({ token: "secret" }) };

test("the Explorer's answer is shaped for the pages, asked with the account's token", async () => {
  const { fetchExplorerData } = await load("explorerClient");
  const calls = world({
    ...signedIn,
    [LICHESS]: json({ white: 5, draws: 3, black: 2, opening: { name: "Start" }, moves: [{ san: "e4", white: 5, draws: 3, black: 2, averageRating: 1700 }] }),
  });
  const data = await fetchExplorerData(START, settings, "white", { priority: "interactive" });
  assert.deepEqual(data.totals, { white: 5, draws: 3, black: 2 });
  assert.deepEqual(data.moves, [{ san: "e4", white: 5, draws: 3, black: 2, averageRating: 1700 }]);
  assert.equal(data.opening, "Start");
  const asked = calls.find((c) => c.url.startsWith(LICHESS));
  assert.equal(asked.init.headers.Authorization, "Bearer secret");
  const params = new URL(asked.url).searchParams;
  assert.equal(params.get("fen"), START);
  assert.equal(params.get("speeds"), "blitz");
  // A minimum rating selects its bucket and every one above it.
  assert.equal(params.get("ratings"), "1600,1800,2000,2200,2500");
});

test("the Explorer says why it has no data", async () => {
  const cases = [
    [{ ...signedIn, [LICHESS]: json({}, 429) }, true, /Too many requests/],
    [{ ...signedIn, [LICHESS]: json({}, 503) }, true, /down or overloaded \(503\)/],
    [{ ...signedIn, [LICHESS]: json({}, 400) }, true, /refused the request \(400\)/],
    [{ ...signedIn, [LICHESS]: json({}, 401) }, true, /sign out and sign in again/],
    [{ ...signedIn, [LICHESS]: new Response("<html>", { status: 200 }) }, true, /couldn't be read/],
    [{ ...signedIn, [LICHESS]: new TypeError("Failed to fetch") }, true, /Couldn't reach Lichess/],
    [{ ...signedIn, [LICHESS]: new TypeError("Failed to fetch") }, false, /No internet connection/],
    [{ "/api/me": json({ authenticated: false }), "/api/lichess-token": json({}, 401) }, true, /Sign in with Lichess/],
    [{ "/api/me": json({}), "/api/lichess-token": json({}, 500) }, true, /Lirep's server failed \(500\)/],
    [{ "/api/": new TypeError("Failed to fetch") }, true, /Couldn't reach lirep\.org/],
  ];
  for (const [answers, online, message] of cases) {
    // A fresh client each time: it remembers a rate limit and the token.
    const { fetchExplorerData, errorMessage } = await load("explorerClient");
    world(answers, online);
    const err = await fetchExplorerData(START, settings, "white", { priority: "interactive" }).then(() => null, (e) => e);
    assert.match(errorMessage(err) ?? `not an Explorer error: ${err}`, message);
  }
});

test("a failure says what couldn't be done, then why if the request says", async () => {
  const { api, checked, failure, ApiError } = await load("api");
  // No answer at all.
  world({ "/api/": new TypeError("Failed to fetch") }, false);
  const offline = await api("/api/forum/topics").then(() => null, (err) => err);
  assert.equal(failure("Could not load the forum.", offline), "Could not load the forum. No internet connection.");
  // Answers the server refuses: the first one that is.
  world({ "/api/a": json({}), "/api/b": json({}, 503), "/api/c": json({}, 401) });
  const [a, b, c] = await Promise.all([api("/api/a"), api("/api/b"), api("/api/c")]);
  assert.deepEqual(checked(a), [a]);
  const down = (() => { try { checked(a, b, c); } catch (err) { return err; } })();
  assert.ok(down instanceof ApiError && down.status === 503);
  assert.equal(failure("Could not save the settings.", down), "Could not save the settings. Lirep's server failed (503); try again later.");
  const expired = (() => { try { checked(c); } catch (err) { return err; } })();
  assert.equal(failure("Could not delete the study.", expired), "Could not delete the study. Your session has expired: sign in again.");
  // Anything else: nothing to add but to try again.
  assert.equal(failure("Could not import this opening.", new Error("bad file")), "Could not import this opening. Please try again.");
});
