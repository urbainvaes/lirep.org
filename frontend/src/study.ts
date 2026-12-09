import { api, sendJson, studyIdFromUrl, fetchStudy } from "./api";
import type { Api } from "@lichess-org/chessground/api";
import type { Key } from "@lichess-org/chessground/types";
import { Chess, type Move } from "chess.js";

import { applyBoardTheme, computeDests, createBoard, formatMoves, playMoveSound, playTreeMoveSound, toColor } from "./board";
import {
  describeStartPoint,
  engineMovesView,
  ENGINE_DEPTH_MAX,
  ENGINE_DEPTH_MIN,
  ENGINE_DEPTH_STEP,
  getSavedEngineDepth,
  getSavedTools,
  missingPopularMoves,
  moveShares,
  QUALITY_BRUSHES,
  saveEngineDepth,
  saveTools,
  toolToggleTitle,
  type Tool,
} from "./analysisTools";
import { Engine, whiteGaugeShare, type EngineAnalysis } from "./engine";
import { setupFocusMode } from "./focusMode";
import {
  DEFAULT_EXPLORER_SETTINGS,
  explorerSummary,
  fetchExplorerDefaults,
  LEAF_VALUE_LABELS,
  bindExplorerSettingsForm,
  renderExplorer,
  renderExplorerError,
  renderExplorerLoading,
  type ExplorerDefaults,
  type ExplorerSettings,
  type ExplorerSpeed,
  type LeafValue,
} from "./explorer";
import {
  EVAL_DEPTH_STORAGE_KEY,
  evaluatePosition,
} from "./evalCache";
import { createLiveFigures } from "./editor/figures";
import { editorHtml, sideLabel } from "./editor/template";
import { renderEditorTips } from "./editorTips";
import { Suggester, type Suggestion } from "./suggest";
import { errorMessage, fetchExplorerData } from "./explorerClient";
import { materialBalance, materialHtml } from "./material";
import { downloadStudyFile } from "./studyFile";
import { escapeHtml, fetchMe, renderAuthArea, renderSignedOut } from "./layout";
import { brokenStudyHtml } from "./studyCard";
import {
  addMove,
  createEmptyTree,
  deleteSubtree,
  getSavedFolding,
  lastMoveAt,
  lichessAnalysisUrl,
  pathTo,
  positionAt,
  renderTree,
  saveFolding,
  sanPathTo,
  setLichessOrientation,
  siblingVariation,
  transpositionMismatches,
  type StudyTree,
} from "./tree";

interface StudyStats {
  winProbability: number;
  calculatedAt: string;
  database: "lichess" | "masters";
  minRating: number | null;
  nodesEvaluated: number;
  explorerCalls: number;
  scoreDepth?: number | null; // Stockfish depth, when Stockfish valued lines' ends
}

interface Study {
  id: number;
  name: string;
  tree: StudyTree;
  explorerSettings: ExplorerSettings;
  side: "white" | "black";
  stats: StudyStats | null;
  shared?: boolean;
  // null (the default) means calculations start at the tree's real root —
  // see doc/starting-point.md.
  startNodeId: number | null;
  // Why its stored moves can't be read (store.py's _broken_study): then
  // it isn't opened, so nothing can save over them.
  broken?: string;
}


function sidePawn(side: "white" | "black"): HTMLElement {
  const pawn = document.createElement("span");
  pawn.className = `side-pawn side-pawn--${side} study-head__side`;
  pawn.title = pawn.ariaLabel = sideLabel(side);
  pawn.textContent = side === "white" ? "♙" : "♟";
  return pawn;
}

function getNewStudySide(): "white" | "black" {
  const params = new URLSearchParams(window.location.search);
  return params.get("side") === "black" ? "black" : "white";
}

async function saveStudy(
  id: number | null,
  name: string,
  tree: StudyTree,
  explorerSettings: ExplorerSettings,
  side: "white" | "black",
  startNodeId: number | null,
): Promise<Study | null> {
  const res = await sendJson(id ? `/api/studies/${id}` : "/api/studies", id ? "PUT" : "POST", { name, tree, explorerSettings, side, startNodeId });
  return res.ok ? res.json() : null;
}

function renderEditor(
  main: HTMLElement,
  existing: Study | null,
  explorerDefaults: ExplorerDefaults | null,
  newStudySide: "white" | "black",
): void {
  const ratingBuckets = explorerDefaults?.ratingBuckets ?? [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];
  // Falls back to a fixed bucket, not DEFAULT_EXPLORER_SETTINGS.minRating
  // (null), even when /api/explorer-defaults failed to load — a null here
  // would silently persist on the first autosave and then make every future
  // Explorer query for this study use explorer.py's own generic 1500-based
  // default forever, regardless of what this fallback actually resolves to.
  const defaultMinRating = explorerDefaults?.defaultMinRating ?? 1600;
  const settings: ExplorerSettings = existing?.explorerSettings ?? {
    ...DEFAULT_EXPLORER_SETTINGS,
    source: explorerDefaults?.defaultSource ?? DEFAULT_EXPLORER_SETTINGS.source,
    // A brand-new study starts at the default bucket (1600: blitz 1600+, as
    // the Browse page's openings are calculated with), saved with it.
    minRating: defaultMinRating,
  };
  const allSpeeds = explorerDefaults?.speeds ?? (["bullet", "blitz", "rapid", "classical"] as ExplorerSpeed[]);

  // Sized so that, scrolled to the bottom, the board fills the screen height.
  main.classList.add("site-main--board");
  main.innerHTML = editorHtml({
    existing,
    newStudySide,
    settings,
    ratingBuckets,
    allSpeeds,
    lirepAvailable: Boolean(explorerDefaults?.lirepAvailable),
  });

  const studyHeadEl = main.querySelector(".study-head") as HTMLElement;
  renderEditorTips();
  const boardEl = document.getElementById("board") as HTMLElement;
  const treeViewEl = document.getElementById("tree-view") as HTMLElement;
  const liveScoreEl = document.getElementById("live-score") as HTMLElement;
  const focusSaveStatusEl = document.getElementById("focus-save-status") as HTMLElement;

  // Focus mode (see focusMode.ts): the site's header and the study's line
  // hide. Either way, the board is sized to what the window has left below
  // whatever is above the editor, so the editor fits without scrolling.
  const focusMode = setupFocusMode({
    main,
    button: document.getElementById("focus-btn") as HTMLButtonElement,
    grid: main.querySelector(".study-grid") as HTMLElement,
    above: [studyHeadEl],
    // The tips push the editor down: the page scrolls rather than the
    // board shrinking.
    aside: [document.getElementById("editor-tips")],
  });

  // Experimental: the moves at each branching in folds (see renderFolds in
  // tree.ts), on unless switched off in this browser.
  const savedFolding = getSavedFolding();
  let foldBranches = savedFolding.fold;
  const openFolds = new Set<number>();
  const foldBtn = document.getElementById("fold-btn") as HTMLButtonElement;
  foldBtn.setAttribute("aria-checked", String(foldBranches));
  foldBtn.addEventListener("click", () => {
    foldBranches = !foldBranches;
    foldBtn.setAttribute("aria-checked", String(foldBranches));
    autoFoldBtn.disabled = !foldBranches;
    saveFolding("fold", foldBranches);
    renderTreeView();
  });

  // With folding on: moving to another move closes the folds not on the
  // way to it, so a variation folds up once you leave it. Off unless
  // switched on in this browser.
  let autoFold = savedFolding.autoFold;
  const autoFoldBtn = document.getElementById("autofold-btn") as HTMLButtonElement;
  autoFoldBtn.setAttribute("aria-checked", String(autoFold));
  autoFoldBtn.disabled = !foldBranches;
  autoFoldBtn.addEventListener("click", () => {
    autoFold = !autoFold;
    autoFoldBtn.setAttribute("aria-checked", String(autoFold));
    saveFolding("autoFold", autoFold);
    if (autoFold) {
      openFolds.clear();
      renderTreeView();
    }
  });
  const commentInputEl = document.getElementById("study-comment") as HTMLTextAreaElement;
  const keyboardHelpButton = document.getElementById("keyboard-help-btn") as HTMLButtonElement;
  const keyboardHelpPanel = document.getElementById("keyboard-help") as HTMLElement;
  const explorerPanelEl = document.getElementById("explorer-panel") as HTMLElement;
  const engineStatusEl = document.getElementById("engine-status") as HTMLElement;
  const engineDepthEl = document.getElementById("engine-depth") as HTMLElement;
  const depthDownBtn = document.getElementById("depth-down") as HTMLButtonElement;
  const depthUpBtn = document.getElementById("depth-up") as HTMLButtonElement;
  let engineDepth = getSavedEngineDepth();
  const enginePanelEl = document.getElementById("engine-panel") as HTMLElement;
  const nameInput = document.getElementById("study-name") as HTMLInputElement;
  const titleEl = document.getElementById("study-title") as HTMLElement;
  const renameBtn = document.getElementById("rename-btn") as HTMLButtonElement;
  const colorSelect = document.getElementById("study-color") as HTMLSelectElement | null;
  const saveStatusEl = document.getElementById("study-save-status") as HTMLElement;
  focusSaveStatusEl.textContent = saveStatusEl.textContent?.trim() ?? "";
  const deleteStudyBtn = document.getElementById("delete-study-btn") as HTMLButtonElement;
  const sharedInput = document.getElementById("study-shared") as HTMLInputElement;
  const deleteBtn = document.getElementById("delete-btn") as HTMLButtonElement;
  const flipBoardBtn = document.getElementById("flip-board-btn") as HTMLButtonElement;
  const movesCardEl = main.querySelector(".study-card--moves") as HTMLElement;
  const actionsEl = movesCardEl.querySelector(".study-actions") as HTMLElement;
  const offPrepBarEl = document.getElementById("off-prep-bar") as HTMLElement;
  const lichessAnalysisLink = document.getElementById("open-lichess-analysis") as HTMLAnchorElement;
  const navPrevLineBtn = document.getElementById("nav-prev-line") as HTMLButtonElement;
  const gaugeEl = document.getElementById("eval-gauge") as HTMLElement;
  const materialTopEl = document.getElementById("material-top") as HTMLElement;
  const materialBottomEl = document.getElementById("material-bottom") as HTMLElement;
  const gaugeBlackEl = document.getElementById("eval-gauge-black") as HTMLElement;
  const navBackBtn = document.getElementById("nav-back") as HTMLButtonElement;
  const navForwardBtn = document.getElementById("nav-forward") as HTMLButtonElement;
  const navNextLineBtn = document.getElementById("nav-next-line") as HTMLButtonElement;
  const studyLinksEl = document.getElementById("study-links") as HTMLElement;
  const studyMenuEl = document.getElementById("study-menu") as HTMLDetailsElement;
  const commentBtn = document.getElementById("comment-btn") as HTMLButtonElement;
  const commentEditorEl = document.getElementById("comment-editor") as HTMLElement;
  const tabButtons = {
    explorer: document.getElementById("tab-explorer") as HTMLButtonElement,
    engine: document.getElementById("tab-engine") as HTMLButtonElement,
  };
  const tabPanels = {
    explorer: document.getElementById("tool-explorer") as HTMLElement,
    engine: document.getElementById("tool-engine") as HTMLElement,
  };
  // The gear's settings and the bulb's suggested moves take the tools'
  // place in their card while shown.
  const windowPanels = {
    settings: document.getElementById("tool-settings") as HTMLElement,
    suggest: document.getElementById("tool-suggest") as HTMLElement,
  };
  const windowTabs = {
    settings: document.getElementById("tab-settings") as HTMLButtonElement,
    suggest: document.getElementById("tab-suggest") as HTMLButtonElement,
  };
  let shownWindow: "settings" | "suggest" | null = null;

  const tree: StudyTree = existing?.tree ?? createEmptyTree();
  let studyId = existing?.id ?? null;
  let savedName = existing?.name ?? "";
  let saveTimer: number | null = null;
  let saveInProgress = false;
  let saveAgain = false;
  let deleting = false;
  let editVersion = 0;
  let savedVersion = 0;
  let navigating = false;
  let currentId = tree.rootId;
  // null means "no override — calculations start at the tree's real root",
  // the default. See doc/starting-point.md.
  let startNodeId: number | null = existing?.startNodeId ?? null;
  let board: Api;
  let explorerRequestId = 0;
  let engine: Engine | null = null;
  let engineAnalysisId = 0;
  let boardOrientation = currentSide();
  let boardOrientationManuallySet = false;
  // The Explorer and Stockfish can each be on or off; only those on run.
  const shownTools: Set<Tool> = getSavedTools();
  // The comment box opens for a position that has a comment, or when asked.
  let commentRequested = false;

  // Remembers, per node, which child was last navigated into from it — so
  // arrow-key "forward"/"end of line" continue along whichever branch you're
  // currently viewing (e.g. a variation you clicked into) rather than always
  // jumping back to the tree's main line, matching Lichess's own behavior.
  const lastChild: Record<number, number> = {};

  function currentSide(): "white" | "black" {
    return colorSelect ? (colorSelect.value as "white" | "black") : (existing?.side ?? "white");
  }

  function updateCommentEditor(): void {
    const node = tree.nodes[currentId];
    commentInputEl.value = node.comment ?? "";
    const open = commentRequested || Boolean(node.comment?.trim());
    commentEditorEl.hidden = !open;
    commentBtn.setAttribute("aria-expanded", String(open));
    commentBtn.classList.toggle("btn--active", open);
  }

  function setSaveStatus(message: string, failed = false): void {
    for (const el of [saveStatusEl, focusSaveStatusEl]) {
      el.textContent = message;
      el.classList.toggle("study-save-status--error", failed);
    }
  }

  /** A blocked-navigation attempt (clicking a nav link with no name set yet —
   * see the click interceptor below) is otherwise only visible via the small,
   * neutral-colored status line, easy to miss entirely. This draws the eye
   * straight to the field that actually needs filling in. */
  function flagMissingName(): void {
    setSaveStatus("Enter a name before leaving this page.", true);
    nameInput.classList.remove("study-name-input--attention");
    // Force a reflow so re-triggering the animation on a second blocked
    // click (while the class never actually left, e.g. two rapid clicks)
    // restarts it instead of being a no-op.
    void nameInput.offsetWidth;
    nameInput.classList.add("study-name-input--attention");
    nameInput.focus();
  }

  function scheduleAutoSave(delay = 250): void {
    if (deleting) return;
    editVersion++;
    // Moves, the starting point and the Explorer settings change which
    // lines' data is already in this browser.
    figures.schedule();
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    if (!nameInput.value.trim()) {
      setSaveStatus(
        studyId === null
          ? "Enter a name to start auto-saving."
          : "A name is required; other edits will save with the current name.",
      );
      if (studyId === null) return;
    }
    if (nameInput.value.trim()) {
      nameInput.classList.remove("study-name-input--attention");
      setSaveStatus("Unsaved changes");
    }
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      void persistStudy();
    }, delay);
  }

  async function persistStudy(): Promise<void> {
    if (deleting) return;
    if (saveInProgress) {
      saveAgain = true;
      return;
    }
    // Once the study exists, its name changes only when a rename is
    // committed (see finishRename), not with every keystroke in the field.
    const name = (studyId === null ? nameInput.value.trim() : titleEl.textContent?.trim()) || savedName;
    if (!name) {
      setSaveStatus("Enter a name to start auto-saving.");
      return;
    }

    saveInProgress = true;
    saveAgain = false;
    const savingVersion = editVersion;
    const creating = studyId === null;
    setSaveStatus("Saving…");
    try {
      const saved = await saveStudy(studyId, name, tree, settings, currentSide(), startNodeId);
      if (!saved) throw new Error("Save failed");

      studyId = saved.id;
      savedName = saved.name;
      savedVersion = savingVersion;
      if (creating) {
        const url = new URL(window.location.href);
        url.searchParams.set("id", String(saved.id));
        url.searchParams.delete("side");
        window.history.replaceState(null, "", url);
        if (colorSelect) {
          colorSelect.value = saved.side;
          if (!boardOrientationManuallySet) {
            boardOrientation = saved.side;
            board.set({ orientation: boardOrientation });
            syncOrientation();
          }
          colorSelect.replaceWith(sidePawn(saved.side));
          const sideLabelEl = document.getElementById("study-side-label") as HTMLElement;
          sideLabelEl.textContent = sideLabel(saved.side);
          sideLabelEl.hidden = false;
        }
        studyLinksEl.hidden = false;
        updateFromHereLinks();
        titleEl.textContent = saved.name;
        if (document.activeElement !== nameInput) showTitle();
        (document.getElementById("study-stats-link") as HTMLAnchorElement).href = `/stat.html?id=${saved.id}`;
        (document.getElementById("study-practice-link") as HTMLAnchorElement).href = `/practice-session.html?id=${saved.id}`;
        (document.getElementById("study-games-link") as HTMLAnchorElement).href = `/games.html?id=${saved.id}`;
        sharedInput.checked = saved.shared ?? true;
      }
      if (!deleting) {
        if (!nameInput.value.trim()) {
          setSaveStatus("Saved with the current name; enter a name to rename this study.");
        } else {
          setSaveStatus(editVersion === savingVersion && !saveAgain ? "Saved" : "Saving…");
        }
      }
    } catch {
      if (!deleting) setSaveStatus("Could not save. Your edits are still here; change something or reconnect to retry.", true);
    } finally {
      saveInProgress = false;
      if (saveAgain) {
        saveAgain = false;
        if (!deleting) {
          if (saveTimer !== null) window.clearTimeout(saveTimer);
          saveTimer = null;
          void persistStudy();
        }
      }
    }
  }

  async function deleteStudy(): Promise<void> {
    if (studyId === null || !window.confirm(`Delete "${savedName}"? This cannot be undone.`)) return;
    deleting = true;
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = null;
    saveAgain = false;
    deleteStudyBtn.disabled = true;
    setSaveStatus("Deleting study…");

    while (saveInProgress) await new Promise((resolve) => window.setTimeout(resolve, 20));

    try {
      const res = await api(`/api/studies/${studyId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      window.location.href = "/";
    } catch {
      deleting = false;
      deleteStudyBtn.disabled = false;
      setSaveStatus("Could not delete the study. Please try again.", true);
      scheduleAutoSave(0);
    }
  }

  // Keeps "only one reply for the studied side at any position" (the
  // opponent can still branch freely). Returns the SAN of the move already
  // recorded there if `san` would break that, or null if the move is fine
  // (a fresh position, the opponent's move, or replaying the existing move).
  function conflictingMove(nodeId: number, san: string, moveColor: "w" | "b"): string | null {
    const isStudiedSide = (moveColor === "w") === (currentSide() === "white");
    if (!isStudiedSide) return null;
    const node = tree.nodes[nodeId];
    if (node.children.length === 0) return null;
    if (node.children.some((childId) => tree.nodes[childId].san === san)) return null;
    return tree.nodes[node.children[0]].san;
  }

  // Out of prep: a move of yours other than the one the study has there
  // leaves the prep. The line goes on from that position, in place of the
  // move list, and none of it goes into the study unless it replaces the
  // prep. `from` is where it left (currentId stays there), `ply` how many of
  // its moves are on the board.
  let offPrep: { from: number; line: string[]; ply: number } | null = null;

  // The position after the out-of-prep line's first `ply` moves.
  function offPrepPosition(ply: number): Chess {
    const chess = positionAt(tree, offPrep!.from);
    for (const san of offPrep!.line.slice(0, ply)) chess.move(san);
    return chess;
  }

  // The position on the board: in the study, or out of prep.
  function currentChess(): Chess {
    return offPrep ? offPrepPosition(offPrep.ply) : positionAt(tree, currentId);
  }

  function playMove(move: Move): void {
    playMoveSound(move);
    // Out of prep, the line goes on (or changes from the move shown); from
    // where it left, a move is played as in the study again.
    if (offPrep && (offPrep.ply > 0 || offPrep.line[0] === move.san)) {
      if (offPrep.line[offPrep.ply] !== move.san) offPrep.line = [...offPrep.line.slice(0, offPrep.ply), move.san];
      offPrep.ply += 1;
      showOffPrep();
      return;
    }
    offPrep = null;
    if (conflictingMove(currentId, move.san, move.color)) {
      offPrep = { from: currentId, line: [move.san], ply: 1 };
      showOffPrep();
      return;
    }
    goTo(addMove(tree, currentId, move.san));
    scheduleAutoSave();
  }

  function playSan(san: string): void {
    const move = currentChess().move(san);
    if (move) playMove(move);
  }

  function onMove(orig: Key, dest: Key): void {
    const move = currentChess().move({ from: orig, to: dest, promotion: "q" });
    if (move) playMove(move);
  }

  async function updateExplorer(fen: string): Promise<void> {
    if (!shownTools.has("explorer")) return;
    const requestId = ++explorerRequestId;
    renderExplorerLoading(explorerPanelEl);
    try {
      const data = await fetchExplorerData(fen, settings, currentSide(), { priority: "interactive" });
      if (requestId !== explorerRequestId) return;
      figures.explorerFetched(fen);
      const chess = currentChess();
      renderExplorer(
        explorerPanelEl,
        data,
        playSan,
        {
          inTree: new Set(offPrep ? [] : tree.nodes[currentId].children.map((id) => tree.nodes[id].san as string)),
          yourTurn: (chess.turn() === "w") === (currentSide() === "white"),
        },
        explorerSummary(settings),
      );
    } catch (err) {
      if (requestId === explorerRequestId) renderExplorerError(explorerPanelEl, errorMessage(err));
    }
  }

  function playUci(uci: string): void {
    const move = currentChess().move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4, 5) || undefined });
    if (move) playMove(move);
  }

  // Lichess's evaluation gauge, beside the board while Stockfish is on:
  // White's share fills from White's side of the board, so it flips with it.
  function setGauge(whiteShare: number): void {
    gaugeBlackEl.style.height = `${(1 - whiteShare) * 100}%`;
    gaugeEl.setAttribute("aria-label", `Evaluation: White ${Math.round(whiteShare * 100)}%`);
  }

  // The material balance above and below the board, as during a Lichess
  // game: the row nearest each side's pieces shows what that side is up.
  function renderMaterial(): void {
    const balance = materialBalance(currentChess());
    const bottom = boardOrientation === "white" ? "w" : "b";
    const top = bottom === "w" ? "b" : "w";
    materialTopEl.innerHTML = materialHtml(balance[top]);
    materialBottomEl.innerHTML = materialHtml(balance[bottom]);
  }

  // What depends on which side is at the bottom: the gauge and the material rows.
  function syncOrientation(): void {
    gaugeEl.classList.toggle("eval-gauge--flipped", boardOrientation === "black");
    renderMaterial();
    setLichessOrientation(lichessAnalysisLink, boardOrientation);
  }

  // Stockfish's top lines for the last position analysed, reused when only
  // the Explorer side changes (turned on or off, other settings).
  let topLines: { fen: string; depth: number; analysis: EngineAnalysis } | null = null;
  // The position the arrows and chips on show are for.
  let shownFen: string | null = null;

  async function updateEngine(chess: Chess): Promise<void> {
    const analysisId = ++engineAnalysisId;
    if (!shownTools.has("engine")) return;
    const stale = () => analysisId !== engineAnalysisId || !shownTools.has("engine");

    if (chess.isGameOver()) {
      board.set({ drawable: { autoShapes: [] } });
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
      board.set({ drawable: { autoShapes: [] } });
      enginePanelEl.innerHTML = "";
    }
    const sideToMoveIsWhite = chess.turn() === "w";
    // Fetched alongside the analysis; deduplicated with the Explorer panel's
    // own request and served from the browser cache when it can be.
    const explorerRequest = shownTools.has("explorer")
      ? fetchExplorerData(fen, settings, currentSide(), { priority: "interactive" }).catch(() => null)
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
    board.set({ drawable: { autoShapes: shapes } });
    shownFen = fen;
    engineStatusEl.textContent = `depth ${depth}`;
    engineStatusEl.classList.remove("engine-eval--busy");
    engineStatusEl.title = "Stockfish's search depth, in this browser";
    enginePanelEl.innerHTML = chipsHtml;

    enginePanelEl.querySelectorAll<HTMLButtonElement>("[data-move]").forEach((btn) => {
      btn.addEventListener("click", () => playUci(btn.dataset.move as string));
    });
  }

  // The expected score, live, in the move list (editor/figures.ts).
  const figures = createLiveFigures({
    tree,
    settings,
    side: currentSide,
    startNodeId: () => startNodeId,
    render: () => renderTreeView(),
    statusEl: liveScoreEl,
  });

  // Transpositions where your moves disagree, worked out again only after
  // an edit (or a change of side).
  let mismatchCache: { key: string; mismatches: Map<number, string> } | null = null;
  function mismatches(): Map<number, string> {
    const key = `${editVersion}:${currentSide()}`;
    if (mismatchCache?.key !== key) mismatchCache = { key, mismatches: transpositionMismatches(tree, currentSide()) };
    return mismatchCache.mismatches;
  }

  function renderTreeView(): void {
    if (offPrep) return renderOffPrepLine();
    // Folded, the folds on the way to the current move are open too.
    const open = new Set(openFolds);
    for (const node of pathTo(tree, currentId)) open.add(node.id);
    const shown = figures.view();
    treeViewEl.innerHTML = renderTree(tree, currentId, currentSide(), startNodeId, {
      unfetched: shown.unfetched,
      moveStats: shown.moveStats,
      startStat: shown.startStat,
      calculate: shown.calculate,
      mismatches: mismatches(),
      startFlag: true,
      folding: foldBranches ? { open, others: shown.others } : undefined,
    });
    treeViewEl.querySelector<HTMLButtonElement>("[data-clear-start]")?.addEventListener("click", () => setStartPoint(null));
    treeViewEl.querySelectorAll<HTMLButtonElement>("[data-calculate]").forEach((button) => {
      button.addEventListener("click", (event) => {
        // In a fold's head: calculate rather than toggle the fold.
        event.preventDefault();
        event.stopPropagation();
        void figures.calculate(Number(button.dataset.calculate));
      });
    });
    treeViewEl.querySelectorAll<HTMLElement>("[data-node-id]").forEach((el) => {
      el.addEventListener("click", (event) => {
        // A move in a fold's head goes to the move rather than toggling the fold.
        if (el.closest("summary")) event.preventDefault();
        goToClicked(Number(el.dataset.nodeId));
      });
    });
    treeViewEl.querySelectorAll<HTMLDetailsElement>("details[data-fold-id]").forEach((fold) => {
      fold.addEventListener("toggle", () => {
        const id = Number(fold.dataset.foldId);
        if (fold.open) openFolds.add(id);
        else openFolds.delete(id);
      });
    });

    const activeMove = treeViewEl.querySelector<HTMLElement>(".tree-move--current");
    if (activeMove) {
      const viewRect = treeViewEl.getBoundingClientRect();
      const moveRect = activeMove.getBoundingClientRect();
      if (moveRect.top < viewRect.top || moveRect.bottom > viewRect.bottom) {
        treeViewEl.scrollTop += moveRect.top - viewRect.top - 12;
      }
    }
  }

  // Out of prep, the move list is the line from the start: the study's moves
  // up to where it left (clicking one goes back to the prep), then its own.
  function renderOffPrepLine(): void {
    const { from, line, ply } = offPrep!;
    const prep = pathTo(tree, from).slice(1);
    const number = (i: number, first: boolean) =>
      i % 2 === 0 ? `<span class="tree-move-number">${i / 2 + 1}.</span> ` : first ? `<span class="tree-move-number">${(i + 1) / 2}...</span> ` : "";
    const prepHtml = prep.map(
      (node, i) =>
        `${number(i, i === 0)}<span class="tree-move${ply === 0 && node.id === from ? " tree-move--current" : ""}" data-node-id="${node.id}">${escapeHtml(node.san as string)}</span>`,
    );
    const lineHtml = line.map(
      (san, k) =>
        `${number(prep.length + k, prep.length + k === 0)}<span class="tree-move tree-move--off-prep${k + 1 === ply ? " tree-move--current" : ""}" data-off-ply="${k + 1}">${escapeHtml(san)}</span>`,
    );
    treeViewEl.innerHTML = `<p class="off-prep-line">${[...prepHtml, ...lineHtml].join(" ")}</p>`;
    treeViewEl.querySelectorAll<HTMLElement>("[data-node-id]").forEach((el) => {
      el.addEventListener("click", () => goToClicked(Number(el.dataset.nodeId)));
    });
    treeViewEl.querySelectorAll<HTMLElement>("[data-off-ply]").forEach((el) => {
      el.addEventListener("click", () => {
        const ply = Number(el.dataset.offPly);
        const forward = ply === offPrep!.ply + 1;
        offPrep!.ply = ply;
        showOffPrep();
        if (forward) offPrepMoveSound();
      });
    });
    treeViewEl.querySelector(".tree-move--current")?.scrollIntoView({ block: "nearest" });
  }

  // The move list's toolbar, or the out-of-prep one in its place.
  function applyOffPrepUI(): void {
    movesCardEl.classList.toggle("study-card--off-prep", offPrep !== null);
    actionsEl.hidden = offPrep !== null;
    offPrepBarEl.hidden = offPrep === null;
    if (offPrep) closeKeyboardHelp();
  }

  function showOffPrep(): void {
    const { line, ply } = offPrep!;
    const chess = offPrepPosition(ply);
    let lastMove = lastMoveAt(tree, offPrep!.from);
    if (ply > 0) {
      const move = offPrepPosition(ply - 1).move(line[ply - 1]);
      lastMove = [move.from as Key, move.to as Key];
    }
    board.set({
      fen: chess.fen(),
      turnColor: toColor(chess),
      check: chess.isCheck(),
      lastMove,
      movable: { color: toColor(chess), dests: computeDests(chess) },
    });
    renderMaterial();
    applyOffPrepUI();
    renderTreeView();
    navBackBtn.disabled = false;
    navForwardBtn.disabled = ply === line.length;
    // Out of prep, ↑ and ↓ don't change lines either.
    navPrevLineBtn.disabled = navNextLineBtn.disabled = true;
    void updateExplorer(chess.fen());
    void updateEngine(chess);
  }

  function backToPrep(): void {
    if (offPrep) goTo(offPrep.from);
  }

  // The line goes into the study in place of the move you had where it
  // left, and of everything after that move.
  function replacePrep(): void {
    if (!offPrep) return;
    const { from, line, ply } = offPrep;
    const replaced = tree.nodes[from].children.filter((id) => tree.nodes[id].san !== line[0]);
    const size = (id: number): number => 1 + tree.nodes[id].children.reduce((n, child) => n + size(child), 0);
    const after = replaced.reduce((n, id) => n + size(id) - 1, 0);
    const old = replaced.map((id) => tree.nodes[id].san).join(", ");
    const what = `${numbered(sanPathTo(tree, from).length, old)}${after ? ` and the ${after} move${after === 1 ? "" : "s"} after it` : ""}`;
    if (!window.confirm(`Are you sure? This replaces ${what} with this line.`)) return;
    for (const id of replaced) deleteSubtree(tree, id);
    forgetDeleted();
    let nodeId = from;
    const ids = [from];
    for (const san of line) ids.push((nodeId = addMove(tree, nodeId, san)));
    goTo(ids[ply]);
    scheduleAutoSave();
  }

  // Keeps the name-row badge and the "Set/Clear starting point" button's
  // label in sync with `startNodeId` and wherever you're currently viewing —
  // called after navigation and after toggling the starting point itself.
  function updateStartPointUI(): void {
    const badge = document.getElementById("study-start-badge") as HTMLElement;
    const description = describeStartPoint(tree, startNodeId);
    badge.hidden = description === null;
    badge.textContent = description ?? "";

    // The flag; crossed out when this move is the starting point, to clear it.
    const btn = document.getElementById("start-point-btn") as HTMLButtonElement;
    const clears = currentId === startNodeId && startNodeId !== null;
    const label = clears ? "Clear the starting point" : "Set as starting point";
    btn.classList.toggle("study-start-btn--clear", clears);
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.disabled = currentId === tree.rootId && startNodeId === null;
    updateFromHereLinks();
  }

  // "Practice from here" and "Bullet from here": the variation after the
  // move you're on, once the study is saved and from its starting point on
  // (what's before it isn't practised). Links, so that unsaved edits are
  // saved before leaving (see the click handler below).
  function updateFromHereLinks(): void {
    const start = startNodeId !== null && startNodeId in tree.nodes ? startNodeId : tree.rootId;
    const why =
      studyId === null
        ? "Save the study first"
        : pathTo(tree, currentId).some((node) => node.id === start)
          ? null
          : "Before the starting point: go to the starting point or a move after it";
    for (const [id, mode, label] of [
      ["practice-from-here", "", "Practice from here: only the variation after this move"],
      ["bullet-from-here", "&mode=bullet", "Bullet from here: only the variation after this move (not counted in the Bullet score)"],
    ] as const) {
      const link = document.getElementById(id) as HTMLAnchorElement;
      // (&back=study: its End and Done lead back here.)
      if (why === null) link.href = `/practice-session.html?id=${studyId}${mode}&from=${currentId}&back=study`;
      else link.removeAttribute("href");
      link.classList.toggle("is-disabled", why !== null);
      link.setAttribute("aria-disabled", String(why !== null));
      link.title = why ?? label;
    }
  }

  function goTo(nodeId: number): void {
    offPrep = null;
    applyOffPrepUI();

    // Record the path taken so arrow-key navigation can follow it later.
    const path = pathTo(tree, nodeId);
    for (let i = 0; i < path.length - 1; i++) {
      lastChild[path[i].id] = path[i + 1].id;
    }

    if (nodeId !== currentId) commentRequested = false;
    const previousId = currentId;
    currentId = nodeId;
    const chess = positionAt(tree, currentId);
    updateCommentEditor();
    const line = sanPathTo(tree, currentId);
    let lineEnd = currentId;
    let next = lastChild[lineEnd] ?? tree.nodes[lineEnd].children[0];
    while (next !== undefined) {
      line.push(tree.nodes[next].san as string);
      lineEnd = next;
      next = lastChild[lineEnd] ?? tree.nodes[lineEnd].children[0];
    }
    // The whole line, so it can be stepped through on Lichess, opened at the
    // current move.
    lichessAnalysisLink.href = lichessAnalysisUrl(line, sanPathTo(tree, currentId).length, boardOrientation);
    board.set({
      fen: chess.fen(),
      turnColor: toColor(chess),
      check: chess.isCheck(),
      lastMove: lastMoveAt(tree, currentId),
      movable: { color: toColor(chess), dests: computeDests(chess) },
    });
    renderMaterial();

    // Auto-fold: only the folds on the way to the new move stay open.
    if (autoFold && nodeId !== previousId) openFolds.clear();
    renderTreeView();
    deleteBtn.disabled = currentId === tree.rootId;
    navBackBtn.disabled = currentId === tree.rootId;
    navForwardBtn.disabled = tree.nodes[currentId].children.length === 0;
    navPrevLineBtn.disabled = siblingVariation(tree, currentId, -1) === undefined;
    navNextLineBtn.disabled = siblingVariation(tree, currentId, 1) === undefined;
    updateStartPointUI();
    void updateExplorer(chess.fen());
    void updateEngine(chess);
  }

  function stepBack(): void {
    if (offPrep && offPrep.ply > 0) {
      offPrep.ply -= 1;
      return showOffPrep();
    }
    const parentId = tree.nodes[currentId].parentId;
    if (parentId !== null) goTo(parentId);
  }

  // Sounds as on Lichess's study and analysis boards: a move played, and a
  // step one move on (→, the button, or the next move clicked) are heard;
  // going back or jumping further is silent.
  function stepForward(): void {
    if (offPrep) {
      if (offPrep.ply < offPrep.line.length) {
        offPrep.ply += 1;
        showOffPrep();
        offPrepMoveSound();
      }
      return;
    }
    const node = tree.nodes[currentId];
    const next = lastChild[currentId] ?? node.children[0];
    if (next !== undefined) {
      goTo(next);
      playTreeMoveSound(tree, next);
    }
  }

  /** A move clicked in the list: heard if it's the next one (stepForward). */
  function goToClicked(nodeId: number): void {
    const forward = !offPrep && tree.nodes[nodeId]?.parentId === currentId;
    goTo(nodeId);
    if (forward) playTreeMoveSound(tree, nodeId);
  }

  /** The sound of the move out of prep that leads to the position shown. */
  function offPrepMoveSound(): void {
    if (!offPrep || offPrep.ply === 0) return;
    const move = offPrepPosition(offPrep.ply - 1).move(offPrep.line[offPrep.ply - 1]);
    if (move) playMoveSound(move);
  }

  function goToLineEnd(): void {
    if (offPrep) {
      offPrep.ply = offPrep.line.length;
      return showOffPrep();
    }
    let nodeId = currentId;
    let next = lastChild[nodeId] ?? tree.nodes[nodeId].children[0];
    while (next !== undefined) {
      nodeId = next;
      next = lastChild[nodeId] ?? tree.nodes[nodeId].children[0];
    }
    if (nodeId !== currentId) goTo(nodeId);
  }

  // Resolves to the starting point when one is set (falling back to the
  // real root if it's somehow gone — same degrade-gracefully rule the
  // backend's stats calculations use, see doc/starting-point.md) — used both to
  // open the editor and for "Go to start" / Up, so that action means
  // "back to where prep begins" rather than always the very first move.
  function goToStart(): void {
    goTo(startNodeId !== null && startNodeId in tree.nodes ? startNodeId : tree.rootId);
  }

  function applyToolsUI(): void {
    for (const name of ["explorer", "engine"] as const) {
      tabButtons[name].setAttribute("aria-pressed", String(shownTools.has(name)));
      tabButtons[name].title = toolToggleTitle(name, shownTools.has(name));
      tabPanels[name].hidden = shownWindow !== null || !shownTools.has(name);
    }
    for (const name of ["settings", "suggest"] as const) {
      windowPanels[name].hidden = shownWindow !== name;
      windowTabs[name].setAttribute("aria-pressed", String(shownWindow === name));
    }
    gaugeEl.hidden = !shownTools.has("engine");
    engineDepthEl.hidden = !shownTools.has("engine");
    // The tools card takes only the room its open tools need; the tree has the rest.
    const toolsCard = document.querySelector(".study-card--tools");
    toolsCard?.classList.toggle("study-card--tools-both", shownTools.size === 2);
    toolsCard?.classList.toggle("study-card--tools-explorer", shownWindow !== null || shownTools.has("explorer"));
    toolsCard?.classList.toggle("study-card--tools-none", shownWindow === null && shownTools.size === 0);
  }

  // The Explorer panel, and Stockfish's arrow widths, which follow the
  // Explorer's frequencies (Stockfish's own top lines are reused).
  function refreshExplorerViews(): void {
    const chess = currentChess();
    void updateExplorer(chess.fen());
    if (shownTools.has("engine")) void updateEngine(chess);
  }

  function toggleTool(tool: Tool): void {
    // From the settings or the suggestions, a tool's tab goes back to the
    // tools, with it on.
    if (shownWindow !== null) {
      shownWindow = null;
      if (shownTools.has(tool)) return applyToolsUI();
      shownTools.add(tool);
    } else if (shownTools.has(tool)) shownTools.delete(tool);
    else shownTools.add(tool);
    saveTools(shownTools);
    applyToolsUI();
    const on = shownTools.has(tool);
    if (tool === "engine") {
      if (on) {
        void updateEngine(currentChess());
      } else {
        // Stockfish stops when turned off: it is the expensive one.
        engineAnalysisId++;
        board.set({ drawable: { autoShapes: [] } });
        engineStatusEl.textContent = "";
        enginePanelEl.innerHTML = "";
        setGauge(0.5);
        engine?.terminate();
        engine = null;
      }
    } else {
      if (!on) {
        explorerRequestId++; // drop a response still on its way
        explorerPanelEl.innerHTML = "";
      }
      refreshExplorerViews();
    }
  }

  function setEngineDepth(depth: number): void {
    engineDepth = Math.min(ENGINE_DEPTH_MAX, Math.max(ENGINE_DEPTH_MIN, depth));
    depthDownBtn.disabled = engineDepth <= ENGINE_DEPTH_MIN;
    depthUpBtn.disabled = engineDepth >= ENGINE_DEPTH_MAX;
    depthDownBtn.title = `Depth ${Math.max(ENGINE_DEPTH_MIN, engineDepth - ENGINE_DEPTH_STEP)}`;
    depthUpBtn.title = `Depth ${Math.min(ENGINE_DEPTH_MAX, engineDepth + ENGINE_DEPTH_STEP)}`;
    saveEngineDepth(engineDepth);
  }

  depthDownBtn.addEventListener("click", () => {
    setEngineDepth(engineDepth - ENGINE_DEPTH_STEP);
    void updateEngine(currentChess());
  });
  depthUpBtn.addEventListener("click", () => {
    setEngineDepth(engineDepth + ENGINE_DEPTH_STEP);
    void updateEngine(currentChess());
  });
  setEngineDepth(engineDepth);

  tabButtons.explorer.addEventListener("click", () => toggleTool("explorer"));
  tabButtons.engine.addEventListener("click", () => toggleTool("engine"));

  // The gear swaps the card's tools for the Explorer settings, and back;
  // the bulb likewise for the suggested moves.
  for (const name of ["settings", "suggest"] as const) {
    windowTabs[name].addEventListener("click", () => {
      shownWindow = shownWindow === name ? null : name;
      if (name === "suggest") updateSuggestValued();
      applyToolsUI();
    });
  }

  bindExplorerSettingsForm(
    document.getElementById("explorer-settings-form") as HTMLElement,
    settings,
    Boolean(explorerDefaults?.lirepAvailable),
    () => {
      refreshExplorerViews();
      scheduleAutoSave();
    },
  );

  // The study's end-of-prep value: saved with its settings, and the
  // figures follow it. With Stockfish, alone or as Hybrid, its depth
  // shows too.
  const leafValueRadios = document.getElementById("leaf-value-radios") as HTMLElement;
  const depthGroup = document.getElementById("figures-depth-group") as HTMLElement;
  const depthRadios = document.getElementById("figures-depth") as HTMLElement;
  const showDepth = () => {
    depthGroup.hidden = (settings.leafValue ?? "explorer") === "explorer";
    const radio = depthRadios.querySelector<HTMLInputElement>(`input[value="${figures.depth()}"]`);
    if (radio) radio.checked = true;
  };
  showDepth();
  leafValueRadios.addEventListener("change", (e) => {
    settings.leafValue = (e.target as HTMLInputElement).value as LeafValue;
    showDepth();
    scheduleAutoSave();
    void figures.check();
  });
  depthRadios.addEventListener("change", (e) => {
    const value = (e.target as HTMLInputElement).value;
    settings.depth = Number(value);
    try {
      localStorage.setItem(EVAL_DEPTH_STORAGE_KEY, value);
    } catch {
      // The study keeps it; this is only the default for new studies.
    }
    scheduleAutoSave();
    void figures.check();
  });

  // The bulb's suggested moves (see suggest.ts). They are worked out on a
  // copy of the study, which holds the earlier suggestions not added yet,
  // and go into the study only when added.
  const suggestValuedEl = document.getElementById("suggest-valued") as HTMLElement;
  const suggestStatusEl = document.getElementById("suggest-status") as HTMLElement;
  const suggestListEl = document.getElementById("suggest-list") as HTMLOListElement;
  const suggestOneBtn = document.getElementById("suggest-one-btn") as HTMLButtonElement;
  const suggestRunBtn = document.getElementById("suggest-run-btn") as HTMLButtonElement;
  const suggestStopBtn = document.getElementById("suggest-stop-btn") as HTMLButtonElement;
  const suggestAddAllBtn = document.getElementById("suggest-add-all-btn") as HTMLButtonElement;
  const suggestClearBtn = document.getElementById("suggest-clear-btn") as HTMLButtonElement;
  const suggestNumber = (id: string) => Number((document.getElementById(id) as HTMLInputElement).value);
  let suggestions: Suggestion[] = [];
  let suggestRunning = false;
  let suggestStop = false;

  function updateSuggestValued(): void {
    const leaf = settings.leafValue ?? "explorer";
    suggestValuedEl.textContent = leaf === "explorer" ? LEAF_VALUE_LABELS[leaf] : `${LEAF_VALUE_LABELS[leaf]}, depth ${figures.depth()}`;
  }

  /** Adds `line` (SAN from the initial position) to `target`, move by move;
   * the id of its last move, or null if one of your moves conflicts with
   * another you already have there. */
  function addLine(target: StudyTree, line: string[]): number | null {
    let nodeId = target.rootId;
    const chess = new Chess();
    for (const san of line) {
      const yours = (chess.turn() === "w") === (currentSide() === "white");
      const children = target.nodes[nodeId].children;
      const existing = children.find((id) => target.nodes[id].san === san);
      if (existing === undefined && yours && children.length) return null;
      nodeId = existing ?? addMove(target, nodeId, san);
      chess.move(san);
    }
    return nodeId;
  }

  /** The node at the end of `line` in the study, if it's there. */
  function nodeOfLine(line: string[]): number | undefined {
    let nodeId = tree.rootId;
    for (const san of line) {
      const next = tree.nodes[nodeId].children.find((id) => tree.nodes[id].san === san);
      if (next === undefined) return undefined;
      nodeId = next;
    }
    return nodeId;
  }

  // A move with its number, from its ply (0: White's first move).
  const numbered = (ply: number, san: string) => `${Math.floor(ply / 2) + 1}.${ply % 2 ? ".." : ""} ${san}`;

  function renderSuggestions(): void {
    const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
    suggestListEl.innerHTML = suggestions
      .map((s, i) => {
        const added = nodeOfLine(s.line) !== undefined;
        // "after 2... d5: 3. d3": the reply, then your move, numbered.
        const reply = s.line.length > 1 ? `after ${numbered(s.line.length - 2, s.reply)}: ` : "";
        const own = numbered(s.line.length - 1, s.move);
        return `<li class="suggest-row${added ? " suggest-row--added" : ""}">
          <button class="suggest-row__line" type="button" data-index="${i}" title="${escapeHtml(formatMoves(s.line))}">${escapeHtml(reply)}<strong>${escapeHtml(own)}</strong></button>
          <span class="suggest-row__score" title="The expected score with this move and the ones above">${pct(s.score)} (+${(s.gain * 100).toFixed(2)})</span>
          ${added ? `<span class="suggest-row__score">added</span>` : `<button class="btn btn-secondary btn-small" type="button" data-add="${i}" title="Add this line to the study, with the moves above it leads through">Add</button>`}
        </li>`;
      })
      .join("");
    const pending = suggestions.some((s) => nodeOfLine(s.line) === undefined);
    suggestAddAllBtn.hidden = suggestRunning || !pending;
    suggestClearBtn.hidden = suggestRunning || !suggestions.length;
    suggestOneBtn.disabled = suggestRunBtn.disabled = suggestRunning;
    suggestStopBtn.hidden = !suggestRunning;
  }

  async function suggest(oneOnly: boolean): Promise<void> {
    if (suggestRunning) return;
    const side = currentSide();
    const scope = (document.querySelector('input[name="suggest-scope"]:checked') as HTMLInputElement).value;
    const goal = (document.querySelector('input[name="suggest-goal"]:checked') as HTMLInputElement).value;
    // The score is always the whole study's; "here" only restricts where
    // moves are added.
    const start = figures.start();
    const within = scope === "here" ? currentId : null;
    const leaf = settings.leafValue ?? "explorer";
    const depth = figures.depth();
    const level = (document.getElementById("suggest-level") as HTMLSelectElement).value;
    const maxLoss = level === "custom" ? (document.getElementById("suggest-max-loss") as HTMLInputElement).value : level;
    let engine: Engine | null = null;
    const status = (text: string) => (suggestStatusEl.textContent = text);
    const suggester = new Suggester(tree, {
      side,
      startNodeId: start,
      within,
      leafValue: leaf,
      candidates: Math.max(1, suggestNumber("suggest-candidates") || 6),
      minGames: Math.max(1, suggestNumber("suggest-min-games") || 1),
      minReach: Math.max(0, suggestNumber("suggest-min-reach") || 0) / 100,
      maxLoss: maxLoss ? Number(maxLoss) : null,
      explorer: (fen) =>
        fetchExplorerData(fen, settings, side, {
          priority: "background",
          onRateLimited: (resumeAt) =>
            status(`Lichess asked to wait; resuming at ${new Date(resumeAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}…`),
        }),
      evaluate: async (fen) => {
        const evaluations = await figures.evaluationCache();
        const saved = await evaluations.get(fen, depth);
        if (saved !== undefined) return saved;
        engine ??= new Engine();
        const cp = await evaluatePosition(engine, new Chess(fen), depth);
        if (cp !== null) await evaluations.set(fen, depth, cp);
        return cp;
      },
      onStatus: status,
    });
    // The earlier suggestions not added yet stay in the copy, so the next
    // ones build on them.
    for (const s of suggestions) if (nodeOfLine(s.line) === undefined) addLine(suggester.tree, s.line);
    suggestRunning = true;
    suggestStop = false;
    renderSuggestions();
    const target = suggestNumber("suggest-target") / 100;
    const limit = oneOnly ? 1 : goal === "moves" ? Math.max(1, suggestNumber("suggest-moves") || 1) : 200;
    let added = 0;
    let message = "";
    try {
      let score = (await suggester.total()).score;
      if (!oneOnly && goal === "target" && score >= target) {
        message = `The expected score is already ${(score * 100).toFixed(2)}%.`;
      }
      while (!message && added < limit && !suggestStop) {
        const next = await suggester.next(() => suggestStop);
        if (!next) {
          if (!suggestStop) message = "No move raises the expected score any more (within the limits under Advanced).";
          break;
        }
        suggestions.push(next);
        added += 1;
        score = next.score;
        renderSuggestions();
        if (!oneOnly && goal === "target" && score >= target) message = `Reached ${(score * 100).toFixed(2)}%.`;
      }
      status(message || (suggestStop ? "Stopped." : `${added} move${added === 1 ? "" : "s"} suggested: expected score ${(score * 100).toFixed(2)}%.`));
    } catch (err) {
      status(errorMessage(err) ?? "Couldn't read the Explorer data.");
    } finally {
      (engine as Engine | null)?.terminate();
      suggestRunning = false;
      renderSuggestions();
    }
  }

  function addSuggestion(index: number): boolean {
    const nodeId = addLine(tree, suggestions[index].line);
    if (nodeId === null) {
      suggestStatusEl.textContent = "That line passes through a position where you already have another move.";
      return false;
    }
    return true;
  }

  const suggestLevel = document.getElementById("suggest-level") as HTMLSelectElement;
  suggestLevel.addEventListener("change", () => {
    (document.getElementById("suggest-max-loss-field") as HTMLElement).hidden = suggestLevel.value !== "custom";
  });
  suggestOneBtn.addEventListener("click", () => void suggest(true));
  suggestRunBtn.addEventListener("click", () => void suggest(false));
  suggestStopBtn.addEventListener("click", () => {
    suggestStop = true;
    suggestStatusEl.textContent = "Stopping…";
  });
  suggestClearBtn.addEventListener("click", () => {
    suggestions = [];
    suggestStatusEl.textContent = "";
    renderSuggestions();
  });
  suggestAddAllBtn.addEventListener("click", () => {
    let last: number | undefined;
    suggestions.forEach((s, i) => {
      if (nodeOfLine(s.line) === undefined && addSuggestion(i)) last = nodeOfLine(s.line);
    });
    if (last !== undefined) {
      goTo(last);
      scheduleAutoSave();
    }
    renderSuggestions();
  });
  suggestListEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const add = target.closest<HTMLElement>("[data-add]");
    if (add) {
      const index = Number(add.dataset.add);
      if (addSuggestion(index)) {
        goTo(nodeOfLine(suggestions[index].line)!);
        scheduleAutoSave();
      }
      renderSuggestions();
      return;
    }
    const row = target.closest<HTMLElement>("[data-index]");
    if (!row) return;
    const line = suggestions[Number(row.dataset.index)].line;
    const nodeId = nodeOfLine(line);
    if (nodeId !== undefined) return goTo(nodeId);
    // Not in the study: shown on the board until you move on, with no
    // moves possible there.
    const chess = new Chess();
    let lastMove: Key[] = [];
    for (const san of line) {
      const move = chess.move(san);
      lastMove = [move.from as Key, move.to as Key];
    }
    board.set({ fen: chess.fen(), turnColor: toColor(chess), check: chess.isCheck(), lastMove, movable: { color: undefined, dests: new Map() } });
  });

  board = createBoard(boardEl, onMove, boardOrientation);
  board.set({ drawable: { brushes: { ...board.state.drawable.brushes, ...QUALITY_BRUSHES } } });
  syncOrientation();
  applyToolsUI();
  flipBoardBtn.title = `Flip board — f (${boardOrientation === "white" ? "White" : "Black"} at bottom)`;
  goToStart();
  void figures.check();

  function flipBoard(): void {
    boardOrientation = boardOrientation === "white" ? "black" : "white";
    boardOrientationManuallySet = true;
    board.set({ orientation: boardOrientation });
    syncOrientation();
    flipBoardBtn.title = `Flip board — f (${boardOrientation === "white" ? "White" : "Black"} at bottom)`;
  }

  // After moves are deleted from the study: what pointed at them goes.
  function forgetDeleted(): void {
    for (const [id, childId] of Object.entries(lastChild)) {
      if (!tree.nodes[Number(id)]?.children.includes(childId)) delete lastChild[Number(id)];
    }
    // The starting point may have lived inside the subtree just removed —
    // rather than pointing at a node that no longer exists, fall back to the
    // default (the real root). See doc/starting-point.md.
    if (startNodeId !== null && !(startNodeId in tree.nodes)) startNodeId = null;
  }

  function deleteCurrentMove(): void {
    // Out of prep: the move shown and those after it leave the line.
    if (offPrep) {
      if (offPrep.ply === 0) return;
      offPrep.line = offPrep.line.slice(0, offPrep.ply - 1);
      offPrep.ply -= 1;
      return offPrep.line.length ? showOffPrep() : backToPrep();
    }
    if (currentId === tree.rootId) return;
    const parentId = tree.nodes[currentId].parentId as number;
    deleteSubtree(tree, currentId);
    forgetDeleted();
    goTo(parentId);
    scheduleAutoSave();
  }

  flipBoardBtn.addEventListener("click", flipBoard);

  navPrevLineBtn.addEventListener("click", () => switchVariation(-1));
  navBackBtn.addEventListener("click", stepBack);
  navForwardBtn.addEventListener("click", stepForward);
  navNextLineBtn.addEventListener("click", () => switchVariation(1));

  commentBtn.addEventListener("click", () => {
    const open = commentEditorEl.hidden;
    if (!open && tree.nodes[currentId].comment?.trim()) {
      commentInputEl.focus(); // a comment is there: the box stays open
      return;
    }
    commentRequested = open;
    updateCommentEditor();
    if (open) commentInputEl.focus();
  });

  // The "⋯" menu closes on any click outside it, like a native menu.
  document.addEventListener("click", (event) => {
    if (studyMenuEl.open && event.target instanceof Node && !studyMenuEl.contains(event.target)) studyMenuEl.open = false;
  });

  deleteBtn.addEventListener("click", deleteCurrentMove);
  document.getElementById("back-to-prep-btn")!.addEventListener("click", backToPrep);
  document.getElementById("replace-prep-btn")!.addEventListener("click", replacePrep);

  function setStartPoint(nodeId: number | null): void {
    startNodeId = nodeId;
    renderTreeView();
    updateStartPointUI();
    scheduleAutoSave(0);
  }

  document.getElementById("start-point-btn")?.addEventListener("click", () => {
    setStartPoint(currentId === startNodeId ? null : currentId);
  });

  deleteStudyBtn.addEventListener("click", () => void deleteStudy());
  document.getElementById("export-study-btn")!.addEventListener("click", async () => {
    studyMenuEl.open = false;
    let games: { section: string; pgn: string; comment: string }[] = [];
    try {
      const res = await api(`/api/studies/${studyId}/games`);
      if (!res.ok) throw new Error(String(res.status));
      games = (await res.json()).games;
    } catch {
      setSaveStatus("Could not export: the study's games could not be loaded.", true);
      return;
    }
    downloadStudyFile({ name: savedName, side: currentSide(), tree, startNodeId, explorerSettings: settings, games });
  });
  sharedInput.addEventListener("change", async () => {
    if (studyId === null) return;
    const wanted = sharedInput.checked;
    sharedInput.disabled = true;
    try {
      const res = await sendJson(`/api/studies/${studyId}/shared`, "PUT", { shared: wanted });
      if (!res.ok) throw new Error("share failed");
      setSaveStatus(
        wanted ? "Shared with the community" : "No longer shared",
      );
    } catch {
      sharedInput.checked = !wanted;
      setSaveStatus("Could not change sharing. Please try again.", true);
    } finally {
      sharedInput.disabled = false;
    }
  });

  function closeKeyboardHelp(restoreFocus = false): void {
    keyboardHelpPanel.hidden = true;
    keyboardHelpButton.setAttribute("aria-expanded", "false");
    keyboardHelpButton.setAttribute("aria-label", "Show keyboard shortcuts");
    if (restoreFocus) keyboardHelpButton.focus();
  }

  function toggleKeyboardHelp(): void {
    if (!keyboardHelpPanel.hidden) {
      closeKeyboardHelp(true);
      return;
    }
    keyboardHelpPanel.hidden = !keyboardHelpPanel.hidden;
    keyboardHelpButton.setAttribute("aria-expanded", String(!keyboardHelpPanel.hidden));
    keyboardHelpButton.setAttribute("aria-label", keyboardHelpPanel.hidden ? "Show keyboard shortcuts" : "Hide keyboard shortcuts");
    if (!keyboardHelpPanel.hidden) keyboardHelpPanel.focus();
  }

  keyboardHelpButton.addEventListener("click", toggleKeyboardHelp);

  document.addEventListener("click", (event) => {
    if (
      !keyboardHelpPanel.hidden &&
      event.target instanceof Node &&
      !keyboardHelpPanel.contains(event.target) &&
      event.target !== keyboardHelpButton
    ) {
      closeKeyboardHelp();
    }
  });

  colorSelect?.addEventListener("change", () => {
    renderTreeView();
    if (!boardOrientationManuallySet) {
      boardOrientation = currentSide();
      board.set({ orientation: boardOrientation });
      syncOrientation();
    }
    scheduleAutoSave();
  });

  // A new study saves as its name is typed (that creates it); afterwards the
  // name is a title with a pencil, and renaming saves on Enter or on leaving
  // the field. Esc cancels.
  function showTitle(): void {
    nameInput.hidden = true;
    titleEl.hidden = false;
    renameBtn.hidden = false;
  }

  function startRename(): void {
    if (studyId === null) return;
    nameInput.value = titleEl.textContent ?? "";
    titleEl.hidden = true;
    renameBtn.hidden = true;
    nameInput.hidden = false;
    nameInput.focus();
    nameInput.select();
  }

  function finishRename(commit: boolean): void {
    if (studyId === null || nameInput.hidden) return;
    const name = nameInput.value.trim();
    if (commit && name && name !== titleEl.textContent) {
      titleEl.textContent = name;
      scheduleAutoSave(0);
    }
    showTitle();
  }

  titleEl.addEventListener("click", startRename);
  renameBtn.addEventListener("click", startRename);
  nameInput.addEventListener("input", () => {
    if (studyId === null) scheduleAutoSave(500);
  });
  nameInput.addEventListener("keydown", (event) => {
    if (studyId === null) return;
    if (event.key === "Enter") {
      event.preventDefault();
      finishRename(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishRename(false);
    }
  });
  nameInput.addEventListener("blur", () => finishRename(true));
  document.getElementById("study-start-badge")?.addEventListener("click", goToStart);
  window.addEventListener("online", () => scheduleAutoSave(0));

  commentInputEl.addEventListener("input", () => {
    const node = tree.nodes[currentId];
    if (commentInputEl.value.trim()) node.comment = commentInputEl.value;
    else delete node.comment;

    const selectedMove = treeViewEl.querySelector<HTMLElement>(`[data-node-id="${currentId}"]`);
    const marker = selectedMove?.querySelector<HTMLElement>(".tree-move-comment-marker");
    if (marker) {
      marker.hidden = !node.comment;
      marker.title = node.comment ? "Has a comment" : "";
    }
    scheduleAutoSave(500);
  });

  // Enter finishes the comment (Shift+Enter for a new line); with nothing
  // written, the box closes.
  commentInputEl.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    commentInputEl.blur();
    if (!commentInputEl.value.trim()) {
      commentRequested = false;
      updateCommentEditor();
    }
  });
  commentInputEl.addEventListener("blur", () => scheduleAutoSave(0));

  window.addEventListener("beforeunload", (event) => {
    if (deleting || (editVersion === savedVersion && !saveInProgress)) return;
    event.preventDefault();
    event.returnValue = "";
  });

  document.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.target === "_blank" || link.hasAttribute("download") || (editVersion === savedVersion && !saveInProgress)) return;
    event.preventDefault();
    if (navigating || deleting) return;
    navigating = true;
    try {
      while (editVersion !== savedVersion || saveInProgress) {
        if (saveTimer !== null) window.clearTimeout(saveTimer);
        saveTimer = null;
        if (saveInProgress) {
          await new Promise((resolve) => window.setTimeout(resolve, 20));
          continue;
        }
        const previousVersion = savedVersion;
        await persistStudy();
        if (savedVersion === previousVersion && !saveInProgress) {
          if (!nameInput.value.trim()) flagMissingName();
          return;
        }
      }
      window.location.href = link.href;
    } finally {
      navigating = false;
    }
  }, true);

  // The previous (-1) or next (1) variation; nothing at either end.
  function switchVariation(step: -1 | 1): void {
    if (offPrep) return;
    const target = siblingVariation(tree, currentId, step);
    if (target !== undefined) goTo(target);
  }

  // Lichess-style keyboard navigation: Left/Right step through the line
  // you're currently viewing, Up/Down go to the previous/next variation,
  // Shift+Up jumps to the start, Shift+Down to the end, Delete/Backspace removes
  // the selected move (same as lichess's own study editor), c opens the
  // comment box, f flips the board.
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape" && !keyboardHelpPanel.hidden) {
      e.preventDefault();
      closeKeyboardHelp(true);
      return;
    }
    if (e.key === "Escape" && offPrep && !(e.target as HTMLElement).closest("input, select, textarea")) {
      e.preventDefault();
      backToPrep();
      return;
    }
    const target = e.target as HTMLElement;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
    if (focusMode.handleKey(e)) return;

    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        stepBack();
        break;
      case "ArrowRight":
        e.preventDefault();
        stepForward();
        break;
      case "ArrowUp":
        e.preventDefault();
        if (e.shiftKey) goToStart();
        else switchVariation(-1);
        break;
      case "ArrowDown":
        e.preventDefault();
        if (e.shiftKey) goToLineEnd();
        else switchVariation(1);
        break;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        deleteCurrentMove();
        break;
      case "c":
      case "C":
        // Opens the comment box (or goes back to it) without typing the c.
        e.preventDefault();
        if (offPrep) break;
        commentRequested = true;
        updateCommentEditor();
        commentInputEl.focus();
        break;
      case "f":
      case "F":
        e.preventDefault();
        flipBoard();
        break;
      case "?":
        e.preventDefault();
        toggleKeyboardHelp();
        break;
    }
  });

}

async function init(): Promise<void> {
  const me = await fetchMe();
  renderAuthArea(me);

  const main = document.getElementById("study-main");
  if (!main) return;

  if (!me.authenticated) {
    renderSignedOut(main, "create or edit studies");
    return;
  }

  const studyId = studyIdFromUrl();
  const [existing, , explorerDefaults] = await Promise.all([
    studyId ? fetchStudy<Study>(studyId) : Promise.resolve(null),
    applyBoardTheme(),
    fetchExplorerDefaults(),
  ]);
  if (studyId && !existing) {
    main.innerHTML = `<div class="empty-state"><p>Study not found.</p></div>`;
    return;
  }
  if (existing?.broken) {
    main.innerHTML = `<div class="empty-state"><h1>${escapeHtml(existing.name)}</h1>${brokenStudyHtml(existing.broken)}<a class="btn btn-secondary" href="/">Back to studies</a></div>`;
    return;
  }

  renderEditor(main, existing, explorerDefaults, getNewStudySide());
}

init();
