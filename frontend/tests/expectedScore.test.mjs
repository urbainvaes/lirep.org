import assert from "node:assert/strict";
import test from "node:test";

import { load, treeOf } from "./load.mjs";

const { calculateExpectedScore, scoreFromCp } = await load("expectedScore");
const { positionAt } = await load("tree");

const close = (got, expected, what) => assert.ok(Math.abs(got - expected) < 1e-9, `${what}: ${got}, expected ${expected}`);
const move = (san, white, draws, black) => ({ san, white, draws, black, averageRating: null });
const data = (...moves) => ({
  source: "lichess",
  database: "lichess",
  minRating: 1600,
  opening: null,
  totals: { white: moves.reduce((n, m) => n + m.white, 0), draws: moves.reduce((n, m) => n + m.draws, 0), black: moves.reduce((n, m) => n + m.black, 0) },
  moves,
  fetchedAt: "2026-01-01T00:00:00.000Z",
});

// White's study: 1.e4 e5 2.Nf3 (ids 1-3) and 1...c5 2.Nf3 (4, 5).
// After 1.e4, of 100 games: 60 play 1...e5, 30 play 1...c5, 10 play 1...e6
// (not in the study). 2.Nf3 scores 60% after 1...e5 and 50% after 1...c5;
// 1...e6 scores 70% for White.
async function explorerFor(t) {
  const answers = new Map([
    [positionAt(t, 1).fen(), data(move("e5", 30, 12, 18), move("c5", 9, 12, 9), move("e6", 6, 2, 2))],
    [positionAt(t, 2).fen(), data(move("Nf3", 50, 20, 30))],
    [positionAt(t, 4).fen(), data(move("Nf3", 30, 40, 30))],
  ]);
  return async (fen) => answers.get(fen);
}

test("the expected score weighs each reply by how often it is played", async () => {
  const t = await treeOf("e4 e5 Nf3", "e4 c5 Nf3");
  const positions = [];
  const result = await calculateExpectedScore(t, t.rootId, "white", await explorerFor(t), "explorer", undefined, (p) => positions.push(p));
  // 60% × 0.60 + 30% × 0.50 + 10% × 0.70.
  close(result.score, 0.58, "score");
  // After the opponent's first move, 90% of the games are still in the study.
  close(result.coverage[0], 0.9, "coverage");
  assert.deepEqual(result.missingPositions, []);
  // The reply the study lacks is reported with its share and its value.
  const other = positions.find((p) => p.san === "e6");
  close(other.probability, 0.1, "the unprepared reply's share");
  close(other.score, 0.7, "the unprepared reply's score");
  // The lines' ends account for every game.
  close(positions.filter((p) => p.lineEnd).reduce((n, p) => n + p.probability, 0), 1, "the ends' shares");
});

test("for Black, the same games count from the other side", async () => {
  // Black's study: 1.e4 e5 (ids 1, 2). White's first moves: 80% 1.e4, 20% 1.d4 (not in the study).
  const t = await treeOf("e4 e5");
  const answers = new Map([
    [positionAt(t, t.rootId).fen(), data(move("e4", 40, 20, 20), move("d4", 10, 4, 6))],
    [positionAt(t, 1).fen(), data(move("e5", 30, 30, 40))],
  ]);
  const result = await calculateExpectedScore(t, t.rootId, "black", async (fen) => answers.get(fen));
  // 80% × (40% + 30%/2) + 20% × (30% + 20%/2).
  close(result.score, 0.8 * 0.55 + 0.2 * 0.4, "score");
});

test("a position without Explorer data is listed as missing, with the move it follows", async () => {
  const t = await treeOf("e4 e5 Nf3", "e4 c5 Nf3");
  const explorer = await explorerFor(t);
  const withoutSicilian = async (fen) => (fen === positionAt(t, 4).fen() ? undefined : explorer(fen));
  const result = await calculateExpectedScore(t, t.rootId, "white", withoutSicilian);
  assert.deepEqual(result.missingPositions, [{ fen: positionAt(t, 4).fen(), nodeId: 4 }]);
});

test("an evaluation becomes an expected score: even at 0.00, higher for the better side", () => {
  close(scoreFromCp(0), 0.5, "0.00");
  assert.ok(scoreFromCp(100) > 0.5 && scoreFromCp(100) < 1);
  close(scoreFromCp(100) + scoreFromCp(-100), 1, "symmetry");
  assert.ok(scoreFromCp(300) > scoreFromCp(100));
  assert.ok(scoreFromCp(5000) <= 1);
});
