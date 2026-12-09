// The expected score, live, in the editor's move list (experimental).
//
// The Stats page's walk runs on the Explorer data this browser already
// holds, with Explorer results where lines end (whatever the Stats page's
// setting).
// Each of the opponent's replies at a branching shows how likely it is to
// be reached and what it is worth, so that they can be compared, and so do
// the replies the tree doesn't have, together; the total goes next to the
// starting position. A figure that lacks Explorer data shows Calculate
// instead, which loads just the positions it needs, in the background.
//
// Separately, a ring marks each move after which the expected score needs
// a position whose Explorer data this browser hasn't loaded yet: every
// position where the opponent is to move (how often each reply is
// played), and the one before each line's last move (that move's
// results). Opening such a move with the Explorer panel on loads it.
// Checked in the browser's Explorer cache only, never fetched for this.

import { Chess } from "chess.js";

import { Engine } from "../engine";
import { evaluatePosition, openEvaluationCache, studyDepth, type EvaluationCache } from "../evalCache";
import { calculateExpectedScore } from "../expectedScore";
import { LEAF_VALUE_LABELS, type ExplorerSettings } from "../explorer";
import { cachedExplorerData, errorMessage, fetchExplorerData, hasExplorerData } from "../explorerClient";
import { fetchMe } from "../layout";
import { pathTo, positionAt, sanPathTo, type StudyTree } from "../tree";

export interface LiveFiguresDeps {
  /** The study's tree and its settings, as the editor changes them. */
  tree: StudyTree;
  settings: ExplorerSettings;
  side: () => "white" | "black";
  startNodeId: () => number | null;
  /** Draws the move list again: the figures changed. */
  render: () => void;
  /** Where it says that the Explorer data couldn't be read. */
  statusEl: HTMLElement;
}

export type Figures = { probability: number; score: number };
type Missing = { fen: string; nodeId: number };

export type LiveFigures = ReturnType<typeof createLiveFigures>;

export function createLiveFigures(deps: LiveFiguresDeps) {
  const { tree, settings } = deps;
  let unfetched: ReadonlyMap<number, string> = new Map(); // node id -> position after it
  let missing: readonly Missing[] = [];
  let missingEvaluations: readonly Missing[] = [];

  // The figures' and suggestions' Stockfish values: from this browser's
  // evaluation cache, the Stats page's, at the study's depth, set in the
  // settings and saved with the study.
  const figuresDepth = () => studyDepth(settings);
  let evaluationCachePromise: Promise<EvaluationCache> | null = null;
  const evaluationCache = () =>
    (evaluationCachePromise ??= fetchMe().then((me) => openEvaluationCache(me.username ?? "")));
  let moveStats: ReadonlyMap<number, Figures> = new Map();
  let otherReplies: ReadonlyMap<number, Figures> = new Map();
  let startStat: { text: string; title: string } | undefined;
  let calcButtons: ReadonlySet<number> = new Set(); // replies, or the start, lacking figures
  const calcBusy = new Map<number, string>(); // what a running Calculate says instead
  let liveRun = 0;
  let unfetchedTimer: number | null = null;

  const effectiveStart = () => {
    const startNodeId = deps.startNodeId();
    return startNodeId !== null && startNodeId in tree.nodes ? startNodeId : tree.rootId;
  };

  // After edits, a moment after the last one: they change what's needed.
  function scheduleUnfetchedCheck(): void {
    if (unfetchedTimer !== null) window.clearTimeout(unfetchedTimer);
    unfetchedTimer = window.setTimeout(() => {
      unfetchedTimer = null;
      void checkUnfetched();
    }, 300);
  }

  // The panel just loaded this position: every move leading to it has its
  // data now, and the walk goes again if it lacked it.
  function explorerFetched(fen: string): void {
    const kept = new Map([...unfetched].filter(([, needed]) => needed !== fen));
    if (kept.size !== unfetched.size) {
      unfetched = kept;
      deps.render();
    }
    if (missing.some((m) => m.fen === fen)) void checkUnfetched();
  }

  // The positions the expected score's walk reads, by the move leading to
  // each (the starting point's own position has no move to mark if it's the
  // initial one).
  function neededPositions(): Map<number, string> {
    const side = deps.side();
    const start = effectiveStart();
    const needed = new Map<number, string>();
    const after = (chess: Chess, nodeId: number) => {
      const next = new Chess(chess.fen());
      next.move(tree.nodes[nodeId].san as string);
      return next;
    };
    // With Stockfish values, lines' ends need no Explorer results: only the
    // positions where the opponent is to move do.
    const explorerEnds = (settings.leafValue ?? "explorer") !== "stockfish";
    const walk = (nodeId: number, chess: Chess): void => {
      if (chess.isGameOver()) return;
      const children = tree.nodes[nodeId].children;
      if ((chess.turn() === "w") === (side === "white")) {
        const own = children[0];
        // Nothing prepared from the starting point: its own results.
        if (own === undefined) {
          if (nodeId === start && explorerEnds) needed.set(nodeId, chess.fen());
          return;
        }
        const next = after(chess, own);
        // The line goes on after your move if an opponent's reply in the
        // tree is answered; otherwise it ends with it, valued here.
        if (!next.isGameOver() && tree.nodes[own].children.some((reply) => tree.nodes[reply].children.length > 0)) {
          walk(own, next);
        } else if (!next.isGameOver() && explorerEnds) {
          needed.set(nodeId, chess.fen());
        }
        return;
      }
      needed.set(nodeId, chess.fen());
      for (const reply of children) walk(reply, after(chess, reply));
    };
    walk(start, positionAt(tree, start));
    needed.delete(tree.rootId);
    return needed;
  }

  // The opponent's replies at branchings from the starting point on: where
  // the figures go.
  function branchReplies(start: number, side: "white" | "black"): number[] {
    const replies: number[] = [];
    const visit = (nodeId: number, ply: number): void => {
      const children = tree.nodes[nodeId].children;
      // After an even number of moves, White is to move: these are the
      // opponent's moves when the study is for Black.
      const opponentReplies = (ply % 2 === 0) === (side === "black");
      for (const childId of children) {
        if (opponentReplies && children.length > 1) replies.push(childId);
        visit(childId, ply + 1);
      }
    };
    visit(start, sanPathTo(tree, start).length);
    return replies;
  }

  async function checkUnfetched(): Promise<void> {
    const run = ++liveRun;
    const side = deps.side();
    if (Object.keys(tree.nodes).length <= 1) {
      missing = [];
      unfetched = new Map();
      moveStats = new Map();
      otherReplies = new Map();
      startStat = undefined;
      calcButtons = new Set();
      deps.statusEl.hidden = true;
      deps.render();
      return;
    }
    const needed = [...neededPositions()];
    const loaded = await Promise.all(needed.map(([, fen]) => hasExplorerData(fen, settings, side)));
    if (run !== liveRun) return;
    const start = effectiveStart();
    const stats = new Map<number, Figures>();
    const others = new Map<number, Figures>(); // score summed as points until the end
    let unprepared = 0;
    let unpreparedPoints = 0;
    let result;
    const leaf = settings.leafValue ?? "explorer";
    const depth = figuresDepth();
    try {
      const evaluations = leaf === "explorer" ? null : await evaluationCache();
      result = await calculateExpectedScore(
        tree,
        start,
        side,
        (fen) => cachedExplorerData(fen, settings, side),
        leaf,
        evaluations ? (fen) => evaluations.get(fen, depth) : undefined,
        (position) => {
          if (position.san !== null) {
            unprepared += position.probability;
            unpreparedPoints += position.probability * position.score;
            const sum = others.get(position.nodeId) ?? { probability: 0, score: 0 };
            others.set(position.nodeId, { probability: sum.probability + position.probability, score: sum.score + position.probability * position.score });
            return;
          }
          if (position.complete) stats.set(position.nodeId, { probability: position.probability, score: position.score });
        },
      );
    } catch {
      // The 2016 sample's Explorer is asked from the backend, and can fail.
      if (run !== liveRun) return;
      deps.statusEl.hidden = false;
      deps.statusEl.textContent = "Expected score: the Explorer data couldn't be read.";
      return;
    }
    if (run !== liveRun) return;
    deps.statusEl.hidden = true;
    missing = result.missingPositions;
    missingEvaluations = result.missingEvaluations;
    unfetched = new Map(needed.filter((_, i) => !loaded[i]));
    for (const [id, sum] of others) others.set(id, { probability: sum.probability, score: sum.score / sum.probability });
    const replies = branchReplies(start, side);
    // A reply the walk didn't reach with nothing missing on its way or after
    // it isn't played in the Explorer's games (or the position before it
    // has none): 0%, with no score, and nothing for Calculate to load.
    const lacking = [...missing, ...missingEvaluations].map((m) => m.nodeId).filter((id) => id in tree.nodes);
    const lacksData = (reply: number) => {
      const above = new Set(pathTo(tree, reply).map((node) => node.id));
      return lacking.some((id) => above.has(id) || pathTo(tree, id).some((node) => node.id === reply));
    };
    const unplayed = { probability: 0, score: NaN };
    moveStats = new Map(
      replies.filter((id) => stats.has(id) || !lacksData(id)).map((id) => [id, stats.get(id) ?? unplayed]),
    );
    otherReplies = others;
    const buttons = new Set(replies.filter((id) => !moveStats.has(id)));
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    const valuedWith = leaf === "explorer" ? "Explorer results" : `${LEAF_VALUE_LABELS[leaf]} (Stockfish depth ${depth})`;
    if (missing.length || missingEvaluations.length) {
      buttons.add(start);
      startStat = {
        text: "Expected score:",
        title: `Load the Opening Explorer data${leaf === "explorer" ? "" : " and the Stockfish evaluations"} the whole study needs`,
      };
    } else {
      startStat = {
        text: `Expected score: ${pct(result.score)}`,
        title: `Calculated live; lines' ends valued with ${valuedWith}. Replies you haven't prepared: ${pct(unprepared)} of games${
          unprepared ? `, scoring ${pct(unpreparedPoints / unprepared)}` : ""
        }.`,
      };
    }
    calcButtons = buttons;
    deps.render();
  }

  // Calculate for `target` (a reply at a branching, or the starting point
  // for the whole study): load the missing positions on its way from the
  // starting point and in what follows it, walk again, and repeat for those
  // found missing further on, until its figures are complete.
  async function calculateFigures(target: number): Promise<void> {
    if (calcBusy.has(target)) return;
    const side = deps.side();
    const whole = target === effectiveStart();
    const above = new Set(pathTo(tree, target).map((node) => node.id));
    const concerns = (nodeId: number) =>
      whole || above.has(nodeId) || (nodeId in tree.nodes && pathTo(tree, nodeId).some((node) => node.id === target));
    let loaded = 0;
    const say = (text: string) => {
      calcBusy.set(target, text);
      deps.render();
    };
    say("Calculating…");
    let engine: Engine | null = null;
    const tried = new Set<string>(); // evaluations Stockfish couldn't give stay missing
    try {
      for (let round = 0; round < 100; round++) {
        const needed = [...new Set(missing.filter((m) => concerns(m.nodeId)).map((m) => m.fen))];
        const toEvaluate = [...new Set(missingEvaluations.filter((m) => concerns(m.nodeId) && !tried.has(m.fen)).map((m) => m.fen))];
        if (!needed.length && !toEvaluate.length) break;
        if (toEvaluate.length) {
          const evaluations = await evaluationCache();
          const depth = figuresDepth();
          engine ??= new Engine();
          for (const fen of toEvaluate) {
            tried.add(fen);
            const cp = await evaluatePosition(engine, new Chess(fen), depth);
            if (cp !== null) await evaluations.set(fen, depth, cp);
            loaded += 1;
            say(`Calculating… ${loaded} position${loaded === 1 ? "" : "s"} done`);
          }
        }
        for (const fen of needed) {
          await fetchExplorerData(fen, settings, side, {
            priority: "background",
            onRateLimited: (resumeAt) =>
              say(`Lichess asked to wait; resuming at ${new Date(resumeAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}…`),
          });
          loaded += 1;
          say(`Calculating… ${loaded} position${loaded === 1 ? "" : "s"} done`);
        }
        await checkUnfetched();
      }
      calcBusy.delete(target);
    } catch (err) {
      calcBusy.set(target, errorMessage(err) ?? "Couldn't load the Explorer data.");
      deps.render();
      window.setTimeout(() => {
        calcBusy.delete(target);
        deps.render();
      }, 6000);
      return;
    } finally {
      (engine as Engine | null)?.terminate();
    }
    deps.render();
  }

  return {
    /** What the move list shows of them (renderTree's options). */
    view: () => ({
      unfetched: new Set(unfetched.keys()),
      moveStats,
      startStat,
      calculate: { buttons: calcButtons, busy: calcBusy },
      others: otherReplies,
    }),
    /** Works them out again a moment after an edit. */
    schedule: scheduleUnfetchedCheck,
    /** Works them out again now. */
    check: checkUnfetched,
    explorerFetched,
    calculate: calculateFigures,
    /** The Stockfish depth of the lines' ends, and this browser's evaluations. */
    depth: figuresDepth,
    evaluationCache,
    /** The move the calculations start from. */
    start: effectiveStart,
  };
}
