import assert from "node:assert/strict";
import test from "node:test";

import { load, treeOf } from "./load.mjs";

const tree = await load("tree");
// 1.e4 e5 2.Nf3 Nc6 (ids 1-4), 1...c5 2.Nf3 d6 (5-7), 2...Nc6 (8), 1...e6 (9).
const study = () => treeOf("e4 e5 Nf3 Nc6", "e4 c5 Nf3 d6", "e4 c5 Nf3 Nc6", "e4 e6");

test("moves are added once, and a subtree is deleted with all that follows it", async () => {
  const t = await study();
  assert.equal(Object.keys(t.nodes).length, 10);
  assert.deepEqual(t.nodes[1].children, [2, 5, 9]);
  tree.deleteSubtree(t, 5);
  assert.deepEqual(t.nodes[1].children, [2, 9]);
  for (const id of [5, 6, 7, 8]) assert.equal(t.nodes[id], undefined);
  // A new move never takes a deleted one's id.
  assert.equal(tree.addMove(t, 1, "c6"), 10);
});

test("the path to a move, as nodes and as moves", async () => {
  const t = await study();
  assert.deepEqual(tree.pathTo(t, 7).map((node) => node.id), [0, 1, 5, 6, 7]);
  assert.deepEqual(tree.sanPathTo(t, 7), ["e4", "c5", "Nf3", "d6"]);
  assert.deepEqual(tree.sanPathTo(t, t.rootId), []);
  assert.deepEqual(tree.mainLineSans(t), ["e4", "e5", "Nf3", "Nc6"]);
});

test("the position after a move, and that move's squares", async () => {
  const t = await study();
  assert.equal(tree.positionAt(t, 5).fen(), "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2");
  assert.deepEqual(tree.lastMoveAt(t, 5), ["c7", "c5"]);
  assert.deepEqual(tree.lastMoveAt(t, t.rootId), []);
});

test("the practice filter's lines: where the tree first branches, level by level", async () => {
  const t = await study();
  // From the start: the three replies to 1.e4.
  assert.deepEqual(tree.mainLines(t, t.rootId), [2, 5, 9]);
  // After 1...c5 2.Nf3: its two replies; a single line has none.
  assert.deepEqual(tree.mainLines(t, 5), [7, 8]);
  assert.deepEqual(tree.mainLines(t, 2), []);
  assert.deepEqual(tree.lineLevels(t, t.rootId, null), [0]);
  assert.deepEqual(tree.lineLevels(t, t.rootId, 5), [0]);
  assert.deepEqual(tree.lineLevels(t, t.rootId, 8), [0, 5]);
});

test("the moves prepared in a line: the studied side's, in every variation after it", async () => {
  const t = await study();
  // White's: 1.e4 and 2.Nf3 twice; Black's: every reply.
  assert.equal(tree.preparedMoves(t, t.rootId, "white"), 3);
  assert.equal(tree.preparedMoves(t, t.rootId, "black"), 6);
  // After 1...c5: 2.Nf3 for White; 2...d6 and 2...Nc6 for Black.
  assert.equal(tree.preparedMoves(t, 5, "white"), 1);
  assert.equal(tree.preparedMoves(t, 5, "black"), 2);
  assert.equal(tree.preparedMoves(t, 9, "white"), 0);
});

test("the next and the previous variation at the nearest branching", async () => {
  const t = await study();
  assert.equal(tree.siblingVariation(t, 2, 1), 5);
  assert.equal(tree.siblingVariation(t, 5, -1), 2);
  assert.equal(tree.siblingVariation(t, 2, -1), undefined);
  // From further down a line: the branching above it.
  assert.equal(tree.siblingVariation(t, 4, 1), 5);
});

test("moves with their numbers", () => {
  assert.equal(tree.numberedLine(["e4", "c5", "Nf3"]), "1.e4 c5 2.Nf3");
  assert.equal(tree.lastMoveLabel(["e4", "c5"]), "1...c5");
  assert.equal(tree.lastMoveLabel(["e4", "c5", "Nf3"]), "2.Nf3");
  assert.equal(tree.lastMoveLabel([]), "");
  assert.equal(tree.numberedMove(2, "Nf3"), "2. Nf3");
  assert.equal(tree.numberedMove(3, "Nc6"), "2... Nc6");
});

test("a position reached by two orders of moves, answered differently, is flagged", async () => {
  // 1.e4 e5 2.Nf3 Nc6 3.Bb5, and 1.e4 Nc6 2.Nf3 e5 3.Bc4: the same position, two answers.
  const t = await treeOf("e4 e5 Nf3 Nc6 Bb5", "e4 Nc6 Nf3 e5 Bc4");
  const flagged = tree.transpositionMismatches(t, "white");
  assert.deepEqual([...flagged.keys()].sort((a, b) => a - b), [5, 9]);
  // With the same answer in both, nothing is.
  const same = await treeOf("e4 e5 Nf3 Nc6 Bb5", "e4 Nc6 Nf3 e5 Bb5");
  assert.equal(tree.transpositionMismatches(same, "white").size, 0);
});

test("the move list's HTML escapes what a study holds", async () => {
  const t = await treeOf("e4 e5");
  t.nodes[1].comment = `<img src=x onerror="alert(1)">`;
  const html = tree.renderTree(t, 1, "white", null);
  assert.ok(!html.includes("<img"), html);
  assert.ok(html.includes('data-node-id="2"'));
});
