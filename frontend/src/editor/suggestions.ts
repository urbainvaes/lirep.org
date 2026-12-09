// The editor's suggested moves, under the bulb (see ../suggest.ts). They are
// worked out on a copy of the study, which holds the earlier suggestions
// not added yet, and go into the study only when added.

import type { Key } from "@lichess-org/chessground/types";
import { Chess } from "chess.js";

import { formatMoves } from "../board";
import { Engine } from "../engine";
import { evaluatePosition } from "../evalCache";
import { LEAF_VALUE_LABELS, type ExplorerSettings } from "../explorer";
import { errorMessage, fetchExplorerData } from "../explorerClient";
import { escapeHtml } from "../layout";
import { Suggester, type Suggestion } from "../suggest";
import { addMove, numberedMove, type StudyTree } from "../tree";
import type { LiveFigures } from "./figures";

export interface SuggestionsDeps {
  /** The study's tree and its settings, as the editor changes them. */
  tree: StudyTree;
  settings: ExplorerSettings;
  side: () => "white" | "black";
  /** The move the editor is on. */
  currentId: () => number;
  figures: Pick<LiveFigures, "start" | "depth" | "evaluationCache">;
  goTo: (nodeId: number) => void;
  /** Moves were added to the study: it is to save. */
  edited: () => void;
  /** Shows a position that isn't in the study, with no move possible there. */
  preview: (chess: Chess, lastMove: Key[]) => void;
}

/** Makes the panel work; returns what the editor calls when the settings
 * change how lines' ends are valued. */
export function setupSuggestions(deps: SuggestionsDeps): { updateValued: () => void } {
  const { tree, settings } = deps;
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
    suggestValuedEl.textContent = leaf === "explorer" ? LEAF_VALUE_LABELS[leaf] : `${LEAF_VALUE_LABELS[leaf]}, depth ${deps.figures.depth()}`;
  }

  /** Adds `line` (SAN from the initial position) to `target`, move by move;
   * the id of its last move, or null if one of your moves conflicts with
   * another you already have there. */
  function addLine(target: StudyTree, line: string[]): number | null {
    let nodeId = target.rootId;
    const chess = new Chess();
    for (const san of line) {
      const yours = (chess.turn() === "w") === (deps.side() === "white");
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

  function renderSuggestions(): void {
    const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
    suggestListEl.innerHTML = suggestions
      .map((s, i) => {
        const added = nodeOfLine(s.line) !== undefined;
        // "after 2... d5: 3. d3": the reply, then your move, numbered.
        const reply = s.line.length > 1 ? `after ${numberedMove(s.line.length - 2, s.reply)}: ` : "";
        const own = numberedMove(s.line.length - 1, s.move);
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
    const side = deps.side();
    const scope = (document.querySelector('input[name="suggest-scope"]:checked') as HTMLInputElement).value;
    const goal = (document.querySelector('input[name="suggest-goal"]:checked') as HTMLInputElement).value;
    // The score is always the whole study's; "here" only restricts where
    // moves are added.
    const start = deps.figures.start();
    const within = scope === "here" ? deps.currentId() : null;
    const leaf = settings.leafValue ?? "explorer";
    const depth = deps.figures.depth();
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
        const evaluations = await deps.figures.evaluationCache();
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
      deps.goTo(last);
      deps.edited();
    }
    renderSuggestions();
  });
  suggestListEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const add = target.closest<HTMLElement>("[data-add]");
    if (add) {
      const index = Number(add.dataset.add);
      if (addSuggestion(index)) {
        deps.goTo(nodeOfLine(suggestions[index].line)!);
        deps.edited();
      }
      renderSuggestions();
      return;
    }
    const row = target.closest<HTMLElement>("[data-index]");
    if (!row) return;
    const line = suggestions[Number(row.dataset.index)].line;
    const nodeId = nodeOfLine(line);
    if (nodeId !== undefined) return deps.goTo(nodeId);
    // Not in the study: shown on the board until you move on, with no
    // moves possible there.
    const chess = new Chess();
    let lastMove: Key[] = [];
    for (const san of line) {
      const move = chess.move(san);
      lastMove = [move.from as Key, move.to as Key];
    }
    deps.preview(chess, lastMove);
  });

  return { updateValued: updateSuggestValued };
}
