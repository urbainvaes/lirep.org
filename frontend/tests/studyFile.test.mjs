import assert from "node:assert/strict";
import test from "node:test";

import { load, treeOf } from "./load.mjs";

const { studyToFile, studyFromFile } = await load("studyFile");
const { sanPathTo } = await load("tree");

const settings = { enabled: true, source: "lichess", database: "lichess", player: null, minRating: 1800, speeds: ["blitz", "rapid"] };
// Every line of a tree, as moves from the start.
const lines = (tree) =>
  Object.values(tree.nodes)
    .filter((node) => node.children.length === 0 && node.id !== tree.rootId)
    .map((node) => sanPathTo(tree, node.id).join(" "))
    .sort();

test("a study written to a file reads back the same", async () => {
  const tree = await treeOf("e4 e5 Nf3 Nc6 Bb5", "e4 c5 Nf3 d6", "e4 c5 Nf3 Nc6", "e4 e6 d4");
  tree.nodes[5].comment = "The Spanish";
  const study = { name: "Open games", side: "white", tree, startNodeId: 1, explorerSettings: settings, games: [{ section: "Models", pgn: "1. e4 e5 *" }] };
  const read = studyFromFile(JSON.stringify(studyToFile(study)));
  assert.equal(read.name, "Open games");
  assert.equal(read.side, "white");
  assert.deepEqual(lines(read.tree), lines(tree));
  // The starting point is found again, by its moves (ids aren't kept).
  assert.deepEqual(sanPathTo(read.tree, read.startNodeId), ["e4"]);
  assert.deepEqual(Object.values(read.tree.nodes).filter((n) => n.comment).map((n) => [n.san, n.comment]), [["Bb5", "The Spanish"]]);
  assert.equal(read.explorerSettings.minRating, 1800);
  assert.deepEqual(read.games, [{ section: "Models", pgn: "1. e4 e5 *" }]);
});

test("a file that can't be a study says what is wrong", () => {
  const file = (changes) => JSON.stringify({ format: "lirep-study", version: 1, name: "Test", side: "white", moves: [{ san: "e4" }], ...changes });
  assert.throws(() => studyFromFile("{"), /isn't valid JSON/);
  assert.throws(() => studyFromFile("{}"), /isn't a Lirep study file/);
  assert.throws(() => studyFromFile(file({ version: 9 })), /version 9/);
  assert.throws(() => studyFromFile(file({ name: " " })), /no name/);
  assert.throws(() => studyFromFile(file({ side: "both" })), /"side"/);
  assert.throws(() => studyFromFile(file({ moves: [{ san: "e5" }] })), /e5 is not a legal move/);
  // Two moves of the study's side in one position.
  assert.throws(() => studyFromFile(file({ moves: [{ san: "e4", variations: [[{ san: "d4" }]] }] })), /one prepared move per position/);
  assert.equal(studyFromFile(file({})).tree.nodes[1].san, "e4");
});
