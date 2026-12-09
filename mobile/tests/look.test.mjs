import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// boardLook.ts, with the website's board module in its place: what it is
// asked to show.
function look(kept, lichess = { theme: "wood", pieceSet: "merida" }) {
  const storage = new Map(kept ? [["lirep-m-board-look", JSON.stringify(kept)]] : []);
  const shown = [];
  const context = {
    exports: {},
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    require: () => ({
      // As the website's: Lichess's board and pieces, through the choice.
      applyBoardTheme: async (choose) => { shown.push({ ...choose(lichess) }); },
      applyLichessBoardTheme: (theme, pieceSet) => { shown.push({ theme, pieceSet, direct: true }); },
    }),
  };
  const source = readFileSync(new URL("../src/boardLook.ts", import.meta.url), "utf8");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  return { ...context.exports, shown, storage };
}

test("by default the boards are as on the Lichess account", async () => {
  const app = look(null);
  assert.deepEqual({ ...app.boardLook() }, { board: "lichess", pieces: "lichess" });
  await app.applyBoardLook();
  assert.deepEqual(app.shown, [{ theme: "wood", pieceSet: "merida" }]);
});

test("a board or a piece set chosen on the phone replaces Lichess's, each on its own", async () => {
  const app = look(null);
  app.setBoardLook({ pieces: "staunty" });
  assert.deepEqual(app.shown.at(-1), { theme: "wood", pieceSet: "staunty" });
  assert.deepEqual(JSON.parse(app.storage.get("lirep-m-board-look")), { board: "lichess", pieces: "staunty" });
  // Both chosen: shown without asking Lichess.
  app.setBoardLook({ board: "blue-marble" });
  assert.deepEqual(app.shown.at(-1), { theme: "blue-marble", pieceSet: "staunty", direct: true });
  // Back to Lichess's board, the pieces kept.
  app.setBoardLook({ board: "lichess" });
  assert.deepEqual(app.shown.at(-1), { theme: "wood", pieceSet: "staunty" });
});

test("the choice is kept on the phone, and a damaged one falls back to Lichess", async () => {
  const kept = look({ board: "green", pieces: "lichess" });
  await kept.applyBoardLook();
  assert.deepEqual(kept.shown, [{ theme: "green", pieceSet: "merida" }]);
  const damaged = look({ board: 3 });
  assert.deepEqual({ ...damaged.boardLook() }, { board: "lichess", pieces: "lichess" });
});
