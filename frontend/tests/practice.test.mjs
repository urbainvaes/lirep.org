import assert from "node:assert/strict";
import test from "node:test";

import { load, treeOf } from "./load.mjs";

const { buildSteps } = await load("practiceSteps");
const { PracticeRun } = await load("practiceRun");
// White's study: 1.e4 e5 2.Nf3 Nc6 3.Bb5 (ids 1-5), 1...c5 2.Nf3 (6, 7).
const study = () => treeOf("e4 e5 Nf3 Nc6 Bb5", "e4 c5 Nf3");

test("the walk goes through every branch that holds a selected move, and only those", async () => {
  const t = await study();
  // Only 3.Bb5 selected: the way to it is played, the Sicilian left out.
  assert.deepEqual(buildSteps(t, t.rootId, new Set([5])), [
    { nodeId: 1, quiz: false },
    { nodeId: 2, quiz: false },
    { nodeId: 3, quiz: false },
    { nodeId: 4, quiz: false },
    { nodeId: 5, quiz: true },
  ]);
  // Both lines: the main line first, then the other from where it branches.
  assert.deepEqual(buildSteps(t, t.rootId, new Set([1, 7])).map((s) => `${s.nodeId}${s.quiz ? "?" : ""}`), ["1?", "6", "7?"]);
  // From a move on: only what follows it.
  assert.deepEqual(buildSteps(t, 6, new Set([1, 5, 7])).map((s) => s.nodeId), [7]);
  assert.deepEqual(buildSteps(t, t.rootId, new Set()), []);
});

function session(t, first, rounds = []) {
  const recorded = [];
  const run = new PracticeRun(t, t.rootId, first, {
    loadQueue: async () => {
      const next = rounds.shift();
      if (next instanceof Error) throw next;
      return next ?? { nodeIds: [], optional: true };
    },
    record: async (nodeId, correct) => {
      recorded.push([nodeId, correct]);
      return { streak: correct ? 1 : 0 };
    },
  });
  return { run, recorded };
}

test("a round asks its positions in the walk's order, counting them", async () => {
  const t = await study();
  const { run, recorded } = session(t, { nodeIds: [1, 3, 7], optional: false });
  assert.equal(run.total, 3);
  assert.equal(run.next(), 1);
  assert.equal(run.expected(1), "e4");
  assert.equal(run.asked, 0);
  assert.deepEqual(await run.recordFirst(1, true), { streak: 1 });
  run.complete();
  assert.equal(run.next(), 3);
  assert.equal(run.asked, 1);
  await run.recordFirst(3, false);
  run.complete();
  assert.equal(run.next(), 7);
  await run.recordFirst(7, true);
  run.complete();
  assert.equal(run.next(), null);
  assert.deepEqual([run.asked, run.answered, run.right], [3, 3, 2]);
  assert.deepEqual(recorded, [[1, true], [3, false], [7, true]]);
});

test("only the first answer counts: what follows are retries", async () => {
  const t = await study();
  const { run, recorded } = session(t, { nodeIds: [1], optional: false });
  run.next();
  assert.equal(run.graded, false);
  await run.recordFirst(1, false);
  assert.equal(run.graded, true);
  assert.equal(run.awaiting, 1);
  // The page lets the move be tried again, then completes it: nothing more is recorded.
  run.complete();
  assert.equal(run.awaiting, null);
  assert.equal(run.graded, false);
  assert.deepEqual([run.answered, run.right], [1, 0]);
  assert.deepEqual(recorded, [[1, false]]);
});

test("the next round: started when positions are due or new, offered when only review, none when empty", async () => {
  const t = await study();
  const { run } = session(t, { nodeIds: [1], optional: false }, [
    { nodeIds: [3], optional: false },
    { nodeIds: [1, 3], optional: true },
    { nodeIds: [], optional: true },
  ]);
  run.next();
  await run.recordFirst(1, true);
  run.complete();
  assert.equal(await run.nextRound(), "started");
  assert.deepEqual([run.total, run.asked, run.optional], [1, 0, false]);
  assert.equal(run.next(), 3);
  run.complete();
  // Only review left: offered, and `next` starts it.
  assert.equal(await run.nextRound(), "optional");
  assert.equal(run.optional, true);
  assert.equal(run.next(), 1);
  run.complete();
  run.next();
  run.complete();
  assert.equal(await run.nextRound(), "empty");
  assert.equal(run.next(), null);
  // The session's counts go on across rounds.
  assert.equal(run.answered, 1);
});

test("a queue that can't be loaded rejects, and the session can try again", async () => {
  const t = await study();
  const { run } = session(t, { nodeIds: [], optional: false }, [new Error("offline"), { nodeIds: [1], optional: false }]);
  assert.equal(run.next(), null);
  await assert.rejects(run.nextRound(), /offline/);
  assert.equal(await run.nextRound(), "started");
  assert.equal(run.next(), 1);
});
