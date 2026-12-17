import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const DAY = 86_400_000;

function transpile(name) {
  const source = readFileSync(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
}

function rules() {
  const exports = {};
  vm.runInNewContext(transpile("practiceQueue"), { exports });
  return exports;
}

const iso = (ms) => new Date(ms).toISOString();

test("answers update the streak and stability as the server does", () => {
  const { applyAnswer } = rules();
  assert.deepEqual({ ...applyAnswer(undefined, true) }, { streak: 1, tauDays: 1 });
  assert.deepEqual({ ...applyAnswer(undefined, false) }, { streak: 0, tauDays: 1 });
  const prev = { streak: 2, tauDays: 2, lastSeenAt: iso(0) };
  assert.deepEqual({ ...applyAnswer(prev, true) }, { streak: 3, tauDays: 4 });
  assert.deepEqual({ ...applyAnswer({ ...prev, streak: 3 }, true) }, { streak: 3, tauDays: 4 });
  assert.deepEqual({ ...applyAnswer(prev, false) }, { streak: 0, tauDays: 1 });
});

test("the queue: due first, longest unseen first, then new ones in tree order", () => {
  const { buildQueue } = rules();
  const now = 100 * DAY;
  const states = {
    1: { streak: 1, tauDays: 1, lastSeenAt: iso(now - 2 * DAY) }, // due
    2: { streak: 1, tauDays: 1, lastSeenAt: iso(now - 3 * DAY) }, // due, older
    3: { streak: 3, tauDays: 8, lastSeenAt: iso(now - DAY) }, // not due
  };
  const queue = buildQueue([1, 2, 3, 5, 4], states, now);
  assert.deepEqual([...queue.nodeIds], [2, 1, 5, 4]);
  assert.equal(queue.optional, false);
});

test("with nothing due or new, optional review of what isn't at 100%", () => {
  const { buildQueue } = rules();
  const now = 100 * DAY;
  // Microseconds, as the server writes them.
  const states = {
    1: { streak: 3, tauDays: 64, lastSeenAt: iso(now - 1000).replace("Z", "123+00:00") }, // 100%
    2: { streak: 1, tauDays: 1, lastSeenAt: iso(now - 2000) },
    3: { streak: 2, tauDays: 2, lastSeenAt: iso(now - 5000) },
  };
  const queue = buildQueue([1, 2, 3], states, now);
  // The soonest due first: 2 (stability 1 day) before 3 (2 days).
  assert.deepEqual([...queue.nodeIds], [2, 3]);
  assert.equal(queue.optional, true);
  assert.deepEqual([...buildQueue([1], states, now).nodeIds], [1]);
});

test("optional review: the soonest due first, not the last seen longest ago", () => {
  const { buildQueue } = rules();
  const now = 100 * DAY;
  const states = {
    // Seen 3 days ago, stable (32 days): due in about 4 days.
    1: { streak: 2, tauDays: 32, lastSeenAt: iso(now - 3 * DAY) },
    // Seen 1 day ago, less stable (8 days): due in about 18 hours.
    2: { streak: 2, tauDays: 8, lastSeenAt: iso(now - 1 * DAY) },
  };
  assert.deepEqual([...buildQueue([1, 2], states, now).nodeIds], [2, 1]);
});

// The cases the server's rules are held to as well
// (backend/tests/test_practice_cases.py), so that the two can't drift apart.
const shared = JSON.parse(readFileSync(new URL("../../backend/tests/practice_cases.json", import.meta.url), "utf8"));
const close = (got, expected, what) => assert.ok(Math.abs(got - expected) < 1e-9, `${what}: ${got}, expected ${expected}`);

for (const c of shared.cases) {
  test(`shared case: ${c.name}`, () => {
    const { knowledge, isDue, studyKnowledge, summarize, buildQueue } = rules();
    const now = Date.parse(shared.now);
    for (const nodeId of c.items) {
      const expected = c.knowledge[nodeId];
      const got = knowledge(c.states[nodeId], now);
      if (expected === null) assert.equal(got, null);
      else close(got, expected, `knowledge of ${nodeId}`);
    }
    assert.deepEqual(c.items.filter((nodeId) => isDue(c.states[nodeId], now)), c.due);
    const summary = summarize(c.items, c.states, now);
    assert.equal(summary.dueCount, c.due.length);
    assert.equal(summary.newCount, c.new.length);
    const aggregate = studyKnowledge(c.items, c.states, now);
    if (c.studyKnowledge === null) assert.equal(aggregate, null);
    else close(aggregate, c.studyKnowledge, "the study's knowledge");
    const queue = buildQueue(c.items, c.states, now);
    assert.deepEqual([...queue.nodeIds], c.queue);
    assert.equal(queue.optional, c.optional);
  });
}

test("shared cases: the streak and stability after an answer", () => {
  const { applyAnswer } = rules();
  for (const answer of shared.answers) {
    const prev = answer.prev ? { ...answer.prev, lastSeenAt: shared.now } : undefined;
    assert.deepEqual({ ...applyAnswer(prev, answer.correct) }, answer.after);
  }
});

function api() {
  const storage = new Map();
  const context = {
    exports: {},
    Date,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    online: true,
    sent: [],
  };
  context.require = (name) => {
    if (name === "./practiceQueue") return rules();
    // Offline mode, when the test turns it on.
    if (name === "./network") return { offlineMode: () => Boolean(context.offlineMode) };
    // The copies kept in memory, as in the app.
    if (name === "./kept") {
      const kept = { exports: {}, Date };
      vm.runInNewContext(transpile("kept"), kept);
      return kept.exports;
    }
    if (name === "./outbox") {
      return {
        send: async (url, body) => {
          if (!context.online) return { status: "offline" };
          context.sent.push(body);
          return { status: "sent", data: { streak: 1, tauDays: 1, knowledge: 1 / 3 } };
        },
      };
    }
    return {};
  };
  vm.runInNewContext(transpile("api"), context);
  return context;
}

test("offline, a round after the kept queue: the positions left, the streaks known", async () => {
  const now = Date.now();
  const ctx = api();
  // The copy the service worker kept: 1 known well, 2 and 3 new.
  const copy = {
    nodeIds: [2, 3],
    optional: false,
    items: [1, 2, 3, 4],
    states: { 1: { streak: 2, tauDays: 8, lastSeenAt: iso(now - DAY) } },
  };
  ctx.fetch = async () => Response.json(copy);
  ctx.online = false;
  const first = await ctx.exports.practiceQueue(7);
  assert.deepEqual([...first.nodeIds], [2, 3]);

  const answer = await ctx.exports.recordAttempt(7, 2, true);
  assert.equal(answer.later, true);
  assert.equal(answer.streak, 1);
  await ctx.exports.recordAttempt(7, 3, false);

  // The same copy again: 2 and 3 were answered since, 4 is still new.
  const next = await ctx.exports.practiceQueue(7);
  assert.deepEqual([...next.nodeIds], [4]);
  assert.equal(next.optional, false);

  // Answering 1 builds on its kept state.
  assert.equal((await ctx.exports.recordAttempt(7, 1, true)).streak, 3);

  // Online again, a copy that has the answers: the server's queue, and
  // the answers made here forgotten.
  ctx.online = true;
  const fresh = {
    nodeIds: [9],
    optional: true,
    items: [1, 2, 3, 4],
    states: Object.fromEntries(
      Object.entries(JSON.parse(ctx.localStorage.getItem("lirep-m-practice"))["7"]).map(([node, state]) => [
        node,
        { ...state, lastSeenAt: state.lastSeenAt.replace("Z", "000+00:00") },
      ]),
    ),
  };
  ctx.fetch = async () => Response.json(fresh);
  const served = await ctx.exports.practiceQueue(7);
  assert.deepEqual([...served.nodeIds], [9]);
  assert.equal(ctx.localStorage.getItem("lirep-m-practice"), "{}");
});

test("offline, the summary kept from before counts the answers made since", async () => {
  const now = Date.now();
  const ctx = api();
  ctx.online = false;
  const before = new Date(now - 3600_000).toUTCString();
  const summary = { 7: { totalItems: 2, dueCount: 0, newCount: 2, aggregateKnowledge: 0, bullet: { runs: 3 } } };
  ctx.fetch = async (url) =>
    url.endsWith("/summary")
      ? Response.json(summary, { headers: { Date: before } })
      : Response.json({ nodeIds: [1, 2], optional: false, items: [1, 2], states: {} }, { headers: { Date: before } });
  await ctx.exports.practiceQueue(7);
  await ctx.exports.recordAttempt(7, 1, true);
  const study = (await ctx.exports.practiceSummary())["7"];
  assert.equal(study.newCount, 1);
  assert.equal(study.dueCount, 0);
  assert.ok(Math.abs(study.aggregateKnowledge - 1 / 6) < 1e-6);
  assert.equal(study.bullet.runs, 3);

  // A summary made after the answers has them: the server's, as it is.
  ctx.fetch = async () => Response.json(summary, { headers: { Date: new Date(now + 120_000).toUTCString() } });
  await ctx.exports.recordAttempt(7, 2, true); // drops the summary kept in memory
  assert.equal((await ctx.exports.practiceSummary())["7"].newCount, 2);
});

test("in offline mode, what is kept on the phone is read there, and the network asked nothing", async () => {
  const ctx = api();
  const summary = { 7: { totalItems: 2, dueCount: 1, newCount: 1, aggregateKnowledge: 0.5 } };
  const asked = [];
  ctx.fetch = async (url) => {
    asked.push(url);
    return Response.json({});
  };
  // The service worker's copies: the summary, not the studies.
  ctx.caches = { match: async (url) => (url === "/api/practice/summary" ? Response.json(summary) : undefined) };
  ctx.offlineMode = true;
  assert.equal((await ctx.exports.practiceSummary())["7"].dueCount, 1);
  // (NotKept, which names what is missing.)
  await assert.rejects(ctx.exports.studies(), { message: "/api/studies" });
  // Nothing is saved either: a study's prep is left as it is.
  await assert.rejects(ctx.exports.replacePrep(7, ["e4"]), /Offline mode/);
  assert.deepEqual(asked, []);
  // Off again: the server is asked.
  ctx.offlineMode = false;
  ctx.fetch = async (url) => {
    asked.push(url);
    return Response.json([]);
  };
  assert.deepEqual([...(await ctx.exports.studies())], []);
  assert.deepEqual(asked, ["/api/studies"]);
});
