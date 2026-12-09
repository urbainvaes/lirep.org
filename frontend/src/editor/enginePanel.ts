// Stockfish in the editor's tools card: its top lines for the position, as
// arrows on the board and chips to play (with the Explorer's popular moves
// it misses), the evaluation gauge beside the board, and its depth control.

import type { Api } from "@lichess-org/chessground/api";
import type { Chess } from "chess.js";

import {
  engineMovesView,
  ENGINE_DEPTH_MAX,
  ENGINE_DEPTH_MIN,
  ENGINE_DEPTH_STEP,
  getSavedEngineDepth,
  missingPopularMoves,
  moveShares,
  saveEngineDepth,
  type Tool,
} from "../analysisTools";
import { Engine, whiteGaugeShare, type EngineAnalysis } from "../engine";
import type { ExplorerSettings } from "../explorer";
import { fetchExplorerData } from "../explorerClient";

export interface EnginePanelDeps {
  settings: ExplorerSettings;
  side: () => "white" | "black";
  /** The editor's board (made after the panel). */
  board: () => Api;
  /** Whether a tool is on. */
  on: (tool: Tool) => boolean;
  /** The position on the board. */
  position: () => Chess;
  /** Plays one of its moves on the board. */
  play: (uci: string) => void;
}

export type EnginePanel = ReturnType<typeof createEnginePanel>;

export function createEnginePanel(deps: EnginePanelDeps) {
  const { settings } = deps;
  const engineStatusEl = document.getElementById("engine-status") as HTMLElement;
  const enginePanelEl = document.getElementById("engine-panel") as HTMLElement;
  const depthDownBtn = document.getElementById("depth-down") as HTMLButtonElement;
  const depthUpBtn = document.getElementById("depth-up") as HTMLButtonElement;
  const gaugeEl = document.getElementById("eval-gauge") as HTMLElement;
  const gaugeBlackEl = document.getElementById("eval-gauge-black") as HTMLElement;
  let engine: Engine | null = null;
  let engineAnalysisId = 0;
  let engineDepth = getSavedEngineDepth();

  // Lichess's evaluation gauge, beside the board while Stockfish is on:
  // White's share fills from White's side of the board, so it flips with it.
  function setGauge(whiteShare: number): void {
    gaugeBlackEl.style.height = `${(1 - whiteShare) * 100}%`;
    gaugeEl.setAttribute("aria-label", `Evaluation: White ${Math.round(whiteShare * 100)}%`);
  }

  // Stockfish's top lines for the last position analysed, reused when only
  // the Explorer side changes (turned on or off, other settings).
  let topLines: { fen: string; depth: number; analysis: EngineAnalysis } | null = null;
  // The position the arrows and chips on show are for.
  let shownFen: string | null = null;

  async function update(chess: Chess): Promise<void> {
    const analysisId = ++engineAnalysisId;
    if (!deps.on("engine")) return;
    const stale = () => analysisId !== engineAnalysisId || !deps.on("engine");

    if (chess.isGameOver()) {
      deps.board().set({ drawable: { autoShapes: [] } });
      setGauge(chess.isCheckmate() ? (chess.turn() === "w" ? 0 : 1) : 0.5);
      engineStatusEl.textContent = "Game over";
      engineStatusEl.classList.remove("engine-eval--busy");
      enginePanelEl.innerHTML = "";
      return;
    }

    if (!engine) engine = new Engine();
    const fen = chess.fen();
    // Another position's arrows would point at the wrong squares while this
    // one is analysed: they go, and only come back for this position.
    if (shownFen !== fen) {
      shownFen = null;
      deps.board().set({ drawable: { autoShapes: [] } });
      enginePanelEl.innerHTML = "";
    }
    const sideToMoveIsWhite = chess.turn() === "w";
    // Fetched alongside the analysis; deduplicated with the Explorer panel's
    // own request and served from the browser cache when it can be.
    const explorerRequest = deps.on("explorer")
      ? fetchExplorerData(fen, settings, deps.side(), { priority: "interactive" }).catch(() => null)
      : Promise.resolve(null);

    const depth = engineDepth;
    let analysis = topLines?.fen === fen && topLines.depth === depth ? topLines.analysis : null;
    if (!analysis) {
      engineStatusEl.textContent = `depth ${depth}`;
      engineStatusEl.classList.add("engine-eval--busy");
      analysis = await engine.analyze(fen, depth);
      if (stale()) return;
      topLines = { fen, depth, analysis };
    }
    setGauge(whiteGaugeShare(analysis.lines[0], sideToMoveIsWhite));

    const explorer = await explorerRequest;
    if (stale()) return;
    const shares = moveShares(chess, explorer);
    const lines = [...analysis.lines];
    const extra = missingPopularMoves(lines, shares);
    if (extra.length) {
      engineStatusEl.textContent = `depth ${depth}`;
      engineStatusEl.classList.add("engine-eval--busy");
      engineStatusEl.title = "Evaluating popular Explorer moves";
      const more = await engine.analyze(fen, depth, extra);
      if (stale()) return;
      lines.push(...more.lines.filter((l) => !lines.some((known) => known.move === l.move)));
    }

    const { shapes, chipsHtml } = engineMovesView(chess, lines, shares, "Play");
    deps.board().set({ drawable: { autoShapes: shapes } });
    shownFen = fen;
    engineStatusEl.textContent = `depth ${depth}`;
    engineStatusEl.classList.remove("engine-eval--busy");
    engineStatusEl.title = "Stockfish's search depth, in this browser";
    enginePanelEl.innerHTML = chipsHtml;

    enginePanelEl.querySelectorAll<HTMLButtonElement>("[data-move]").forEach((btn) => {
      btn.addEventListener("click", () => deps.play(btn.dataset.move as string));
    });
  }

  /** Stockfish off: its search stops, and what it showed goes. */
  function stop(): void {
    engineAnalysisId++;
    deps.board().set({ drawable: { autoShapes: [] } });
    engineStatusEl.textContent = "";
    enginePanelEl.innerHTML = "";
    setGauge(0.5);
    engine?.terminate();
    engine = null;
  }

  function setDepth(depth: number): void {
    engineDepth = Math.min(ENGINE_DEPTH_MAX, Math.max(ENGINE_DEPTH_MIN, depth));
    depthDownBtn.disabled = engineDepth <= ENGINE_DEPTH_MIN;
    depthUpBtn.disabled = engineDepth >= ENGINE_DEPTH_MAX;
    depthDownBtn.title = `Depth ${Math.max(ENGINE_DEPTH_MIN, engineDepth - ENGINE_DEPTH_STEP)}`;
    depthUpBtn.title = `Depth ${Math.min(ENGINE_DEPTH_MAX, engineDepth + ENGINE_DEPTH_STEP)}`;
    saveEngineDepth(engineDepth);
  }

  depthDownBtn.addEventListener("click", () => {
    setDepth(engineDepth - ENGINE_DEPTH_STEP);
    void update(deps.position());
  });
  depthUpBtn.addEventListener("click", () => {
    setDepth(engineDepth + ENGINE_DEPTH_STEP);
    void update(deps.position());
  });
  setDepth(engineDepth);

  return {
    /** Analyses a position, if Stockfish is on. */
    update,
    stop,
  };
}
