// A practice session on one study, as on the website (practice-session.ts,
// doc/practice.md): the server's queue says which of your moves to ask; the
// walk (practiceSteps.ts) plays the rest. A first answer is recorded (seeing
// the answer first counts as a miss); after a wrong one you may try again or
// see the answer. When a round is done, the next one loads while positions
// are due or new; after that, more is optional: offered, not started, in a
// popup over the board (the bar at the bottom stays as it is).

import type { Api } from "@lichess-org/chessground/api";
import type { Key } from "@lichess-org/chessground/types";

import { computeDests, createBoard, playMoveSound, toColor } from "@web/board";
import { escapeHtml } from "@web/layout";
import { buildSteps, PRACTICE_ANIMATION_MS, type Step } from "@web/practiceSteps";
import { lastMoveAt, lastMoveLabel, mainLines, positionAt, sanPathTo } from "@web/tree";

import { openAnalysis } from "./analysis";
import { ANALYSIS_ICON, FILTER_ICON, FLIP_ICON, PREVIOUS_ICON } from "./icons";
import { byShare, formatShare, knownLevel, lineShares, shareLevel, type Level } from "@web/lineShares";
import { practiceKnowledge, practiceQueue, recordAttempt, study as loadStudy } from "./api";
import { isAtOrAfter, studyStart, subtree, variationLabel } from "./variation";

const CORRECT_PAUSE_MS = 700;
const CELEBRATION_MS = 1800;
const ANSWER_PAUSE_MS = 1500;
const ROUND_PAUSE_MS = 1500;
const RESUME_MS = 300;

/** Renders the session (`from`: only the variation after that move, see
 * variation.ts; its answers count as usual); returns what to undo on
 * leaving it. */
export async function renderSession(app: HTMLElement, id: number, from: number | null = null): Promise<() => void> {
  const study = await loadStudy(id);
  const tree = study.tree;
  const variation = from !== null && isAtOrAfter(tree, from, studyStart(study)) ? from : null;
  const start = variation ?? studyStart(study);
  const within = variation === null ? undefined : subtree(tree, variation);
  const firstQueue = await practiceQueue(id, within);
  const back = variation === null ? "#/" : `#/study/${id}`;
  const label = variation === null ? "" : variationLabel(tree, variation);
  // The filter: the study's main lines, each practised alone, and the whole.
  const lines = mainLines(tree, studyStart(study));
  // Each with how often it's played and how well it's known (filled in as
  // the card opens).
  const lineLink = (href: string, text: string, current: boolean, line: number | "all") =>
    `<a class="lines__item${current ? " lines__item--current" : ""}" href="${href}" aria-current="${current}" data-line="${line}">
      <span class="lines__name">${escapeHtml(text)}</span>
      <span class="lines__figures"><span class="lines__share">${line === "all" ? "" : "…"}</span><span class="lines__known">…</span></span>
    </a>`;

  app.innerHTML = `
    <div class="session">
      <header class="bar">
        <a class="bar__back" href="${back}" aria-label="Back">‹</a>
        <h1 class="bar__title">${escapeHtml(study.name)}${label ? ` <small class="bar__note">${escapeHtml(label)}</small>` : ""}</h1>
        <span class="bar__aside${variation === null ? "" : " bar__aside--line"}" id="knowledge-box"
          title="${variation === null ? "Known" : "This line's knowledge only"}">${variation === null ? "" : `${FILTER_ICON}<small>line</small> `}<span id="knowledge"></span></span>
      </header>
      <div class="session__above">
        <div class="dots" id="dots" aria-label="This session's answers"></div>
        <div class="session__status">
          <span class="session__prompt" id="prompt" aria-live="polite"></span>
          <span class="session__progress" id="progress"></span>
          <span class="session__steps">
            <button class="session__step" type="button" id="back" aria-label="The previous answer" title="Previous answer" disabled>‹</button>
            <button class="session__step" type="button" id="forward" aria-label="The next answer, then the current position" title="Next" disabled>›</button>
          </span>
        </div>
      </div>
      <div class="session__board"><div id="board" class="board"></div></div>
      <div class="session__below">
        <p class="session__warning" id="warning" hidden>Not saved</p>
      </div>
      <div class="session__toolbar">
        <button class="icon-button" type="button" id="flip" aria-label="Flip the board" title="Flip the board">${FLIP_ICON}</button>
        <button class="icon-button" type="button" id="analysis" aria-label="Analysis" title="Analysis">${ANALYSIS_ICON}</button>
        <button class="icon-button" type="button" id="previous" aria-label="The previous question, in the analysis" title="Previous question" disabled>${PREVIOUS_ICON}</button>
        <button class="button" type="button" id="answer" title="Counts as a miss if you haven't answered" hidden>Show answer</button>
        <button class="icon-button session__filter" type="button" id="lines-btn" aria-label="Practise one line only" title="Practise one line only"
          aria-pressed="${variation !== null}" ${lines.length ? "" : "disabled"}>${FILTER_ICON}</button>
      </div>
      <div class="end" id="lines" hidden>
        <div class="end__card lines" role="dialog" aria-modal="true" aria-labelledby="lines-title">
          <p class="end__text" id="lines-title">Practise</p>
          ${lineLink(`#/practice/${id}`, "Whole study", variation === null, "all")}
          ${lines.map((n) => lineLink(`#/practice/${id}/from/${n}`, lastMoveLabel(sanPathTo(tree, n)), n === variation, n)).join("")}
          <div class="end__actions"><button class="button" type="button" id="lines-close">Cancel</button></div>
        </div>
      </div>
      <div class="end" id="end" hidden>
        <div class="end__card" role="dialog" aria-modal="true" aria-labelledby="end-text">
          <p class="end__text" id="end-text"></p>
          <div class="end__actions">
            <a class="button" href="${back}" id="done">Done</a>
            <button class="button button--primary" type="button" id="more">Practise more</button>
          </div>
        </div>
      </div>
      <div class="done" id="full" hidden>
        <div class="done__mark">100%</div>
        <div class="done__time">known</div>
      </div>
    </div>
  `;
  const el = (id: string) => document.getElementById(id) as HTMLElement;
  const promptEl = el("prompt");
  const progressEl = el("progress");
  const knowledgeEl = el("knowledge");
  const answerBtn = el("answer") as HTMLButtonElement;

  let steps: Step[] = buildSteps(tree, start, new Set(firstQueue.nodeIds));
  let optional = firstQueue.optional; // this round is review, nothing due
  let stepIndex = 0;
  let asked = 0;
  let total = steps.filter((step) => step.quiz).length;
  let answered = 0; // first answers this session
  let right = 0;
  let awaiting: number | null = null; // the node whose move is asked
  let graded = false; // its first answer is recorded: now only retries
  let timer: number | undefined;
  let left = false;

  const board: Api = createBoard(el("board"), onMove, study.side);
  board.set({ animation: { duration: PRACTICE_ANIMATION_MS } });

  function prompt(text: string, tone: "" | "good" | "bad" = ""): void {
    promptEl.textContent = text;
    promptEl.className = `session__prompt${tone ? ` session__prompt--${tone}` : ""}`;
  }

  // The end of what's to practise: a popup with Done, and Practise more
  // when there's optional review to offer.
  function end(text: string, more: boolean): void {
    prompt(text, "good");
    el("end-text").textContent = text;
    el("more").hidden = !more;
    el("done").classList.toggle("button--primary", !more);
    el("end").hidden = false;
  }

  // The study's knowledge, top right; reaching 100% for the first time in
  // the session is celebrated, briefly, while practice goes on.
  let celebrated: boolean | null = null; // null until first known
  async function showKnowledge(): Promise<void> {
    let k: number | null | undefined;
    try {
      k = await practiceKnowledge(id, within);
    } catch {
      return; // Just not shown.
    }
    if (left) return;
    const pct = k == null ? null : Math.round(k * 100);
    knowledgeEl.textContent = pct === null ? "" : `${pct}%`;
    if (celebrated === null) celebrated = pct === 100;
    else if (!celebrated && pct === 100) {
      celebrated = true;
      el("full").hidden = false;
      window.setTimeout(() => (el("full").hidden = true), CELEBRATION_MS);
    }
  }

  // A dot per first answer: red wrong; right, by the position's streak,
  // orange at 1, yellow at 2, green at the 3 that make it known (offline
  // too, as the server will have it). On one row, the oldest dropped when
  // it's full.
  function dot(correct: boolean, streak?: number): HTMLElement {
    const dots = el("dots");
    const d = document.createElement("span");
    d.className = `dots__dot dots__dot--${correct ? "good" : "bad"}${correct && streak ? ` dots__dot--streak${Math.min(streak, 3)}` : ""}`;
    dots.append(d);
    while (dots.scrollWidth > dots.clientWidth && dots.firstChild) dots.firstChild.remove();
    return d;
  }

  let shownNode = start; // the position on the board
  let previous: number | null = null; // the last question answered
  // The questions answered this session, each with its dot: ‹ › go back
  // through them, each on its position with its answer as an arrow and
  // its dot larger, and on again to the live position; the session waits
  // meanwhile.
  const answers: { nodeId: number; dot: HTMLElement | null }[] = [];
  let answerDot: HTMLElement | null = null; // the asked question's, once answered
  let viewing: number | null = null; // the answer shown, if not the live position
  let live = { nodeId: start, interactive: false };

  function show(): void {
    const answer = viewing === null ? null : answers[viewing];
    const nodeId = answer ? (tree.nodes[answer.nodeId].parentId as number) : live.nodeId;
    const interactive = !answer && live.interactive;
    shownNode = nodeId;
    const chess = positionAt(tree, nodeId);
    const [orig, dest] = answer ? lastMoveAt(tree, answer.nodeId) : [];
    board.set({
      fen: chess.fen(),
      turnColor: toColor(chess),
      check: chess.isCheck(),
      lastMove: lastMoveAt(tree, nodeId),
      movable: interactive ? { color: toColor(chess), dests: computeDests(chess) } : { color: undefined, dests: new Map() },
      drawable: { autoShapes: answer ? [{ orig, dest, brush: "blue" }] : [] },
    });
    answers.forEach((a, i) => a.dot?.classList.toggle("dots__dot--shown", i === viewing));
    (el("back") as HTMLButtonElement).disabled = (viewing ?? answers.length) === 0;
    (el("forward") as HTMLButtonElement).disabled = viewing === null;
    promptEl.parentElement!.classList.toggle("session__status--past", viewing !== null);
  }

  function setPosition(nodeId: number, interactive: boolean): void {
    live = { nodeId, interactive };
    viewing = null;
    show();
  }

  // An answer (null: the live position again, and the session goes on).
  function view(index: number | null): void {
    if (index === null) {
      viewing = null;
      show();
      if (pending) later(pending, RESUME_MS);
      return;
    }
    if (viewing === null) window.clearTimeout(timer); // the session waits
    viewing = index;
    board.selectSquare(null);
    show();
  }

  // The session's next step, waiting a moment (paused by the analysis,
  // and while an earlier position is shown).
  let pending: (() => void) | null = null;
  function later(fn: () => void, ms: number): void {
    window.clearTimeout(timer);
    pending = fn;
    if (viewing !== null) return;
    timer = window.setTimeout(() => {
      pending = null;
      fn();
    }, ms);
  }

  function ask(nodeId: number): void {
    awaiting = nodeId;
    graded = false;
    answerBtn.hidden = false;
    setPosition(tree.nodes[nodeId].parentId as number, true);
    progressEl.textContent = `${optional ? "review " : ""}${asked + 1} / ${total}`;
    prompt("Your move");
  }

  async function advance(): Promise<void> {
    while (stepIndex < steps.length && !steps[stepIndex].quiz) stepIndex++;
    if (stepIndex < steps.length) return ask(steps[stepIndex].nodeId);
    // The round is done: the next one, unless it would only be optional.
    const tally = answered ? ` · ${right} / ${answered} right` : "";
    prompt(`Round done${tally}`, "good");
    progressEl.textContent = "";
    let queue: { nodeIds: number[]; optional: boolean };
    try {
      queue = await practiceQueue(id, within);
    } catch {
      return prompt("Can't load the next round", "bad");
    }
    if (left) return;
    steps = buildSteps(tree, start, new Set(queue.nodeIds));
    optional = queue.optional;
    stepIndex = 0;
    asked = 0;
    total = steps.filter((step) => step.quiz).length;
    if (!total || optional) return end(`${total ? "Nothing due" : "Nothing left to practise"}${tally}`, total > 0);
    later(() => void advance(), ROUND_PAUSE_MS);
  }

  /** The asked move is played on the board, then the next step. */
  function finish(nodeId: number, text: string, tone: "" | "good" | "bad", pause: number): void {
    awaiting = null;
    previous = nodeId;
    (el("previous") as HTMLButtonElement).disabled = false;
    answers.push({ nodeId, dot: answerDot });
    answerDot = null;
    answerBtn.hidden = true;
    setPosition(nodeId, false);
    prompt(text, tone);
    stepIndex++;
    asked++;
    later(() => void advance(), pause);
  }

  // Records the position's first answer (a miss when the answer is shown
  // first); no second one meanwhile.
  async function record(nodeId: number, correct: boolean): Promise<void> {
    graded = true;
    answerBtn.hidden = true;
    board.set({ movable: { color: undefined, dests: new Map() } });
    const result = await recordAttempt(id, nodeId, correct);
    if (left) return;
    // Offline, it waits to be sent: no warning, only the bar's count.
    el("warning").hidden = result !== null;
    answerDot = dot(correct, result?.streak);
    answered++;
    if (correct) right++;
    void showKnowledge();
  }

  async function firstAnswer(nodeId: number, correct: boolean): Promise<void> {
    await record(nodeId, correct);
    if (left) return;
    if (correct) return finish(nodeId, "Correct", "good", CORRECT_PAUSE_MS);
    answerBtn.hidden = false;
    setPosition(tree.nodes[nodeId].parentId as number, true);
    prompt("Try again", "bad");
  }

  function onMove(orig: Key, dest: Key): void {
    if (awaiting === null) return;
    const nodeId = awaiting;
    const chess = positionAt(tree, tree.nodes[nodeId].parentId as number);
    const move = chess.move({ from: orig, to: dest, promotion: "q" });
    if (!move) return;
    playMoveSound(move);
    const correct = move.san === tree.nodes[nodeId].san;
    if (!graded) {
      void firstAnswer(nodeId, correct);
    } else if (correct) {
      // Only the first answer counts: this one was recorded as a miss.
      finish(nodeId, "Got it on retry", "", CORRECT_PAUSE_MS);
    } else {
      setPosition(tree.nodes[nodeId].parentId as number, true);
      prompt("Try again", "bad");
    }
  }

  el("flip").addEventListener("click", () =>
    board.set({ orientation: board.state.orientation === "white" ? "black" : "white" }),
  );
  el("full").addEventListener("click", () => (el("full").hidden = true));
  el("back").addEventListener("click", () => {
    const at = viewing ?? answers.length;
    if (at > 0) view(at - 1);
  });
  el("forward").addEventListener("click", () => {
    if (viewing !== null) view(viewing + 1 < answers.length ? viewing + 1 : null);
  });
  // The analysis, on the board's position, or on the previous question
  // (its position, the answer one step on): the session pauses meanwhile.
  el("analysis").addEventListener("click", () => analyse(sanPathTo(tree, shownNode)));
  let linesFilled = false;
  el("lines-btn").addEventListener("click", () => {
    el("lines").hidden = false;
    if (linesFilled) return;
    linesFilled = true;
    // Each figure in its level's colour (data-level: good, fair, poor).
    const set = (line: number | "all", part: string, text: string, level: Level | null) => {
      const c = el("lines").querySelector<HTMLElement>(`[data-line="${line}"] .lines__${part}`);
      if (!c) return;
      c.textContent = text;
      if (level) c.dataset.level = level;
    };
    void lineShares(tree, lines, study.explorerSettings, study.side).then((shares) => {
      for (const [n, share] of shares) set(n, "share", share === null ? "" : `${formatShare(share)} of games`, shareLevel(share));
      // The most played first, under the whole study (before Cancel).
      const actions = el("lines").querySelector(".end__actions");
      for (const n of byShare(lines, shares)) {
        const item = el("lines").querySelector(`[data-line="${n}"]`);
        if (item && actions) actions.before(item);
      }
    });
    for (const n of [null, ...lines]) {
      void practiceKnowledge(id, n === null ? undefined : subtree(tree, n)).then(
        (k) => set(n === null ? "all" : n, "known", k == null ? "" : `known ${Math.round(k * 100)}%`, knownLevel(k)),
        () => {},
      );
    }
  });
  el("lines-close").addEventListener("click", () => (el("lines").hidden = true));
  el("lines").addEventListener("click", (e) => {
    if (e.target === el("lines")) el("lines").hidden = true;
  });
  el("previous").addEventListener("click", () => {
    if (previous === null) return;
    const line = sanPathTo(tree, previous);
    analyse(line, line.length - 1);
  });
  let replaced = false; // Replace prep or Add to prep, from the analysis
  function analyse(line: string[], at?: number): void {
    const resume = pending;
    window.clearTimeout(timer);
    pending = null;
    openAnalysis({
      line,
      at,
      orientation: board.state.orientation,
      side: study.side,
      explorerSettings: study.explorerSettings,
      tree,
      studyId: id,
      prepNote: "The practice session starts again when you close the analysis.",
      onPrepChanged: () => (replaced = true),
      onClose: () => {
        // The study's moves changed under the session: it starts again
        // (the router renders this screen afresh).
        if (replaced && !left) window.dispatchEvent(new HashChangeEvent("hashchange"));
        else if (resume && !left) later(resume, 300);
      },
    });
  }
  answerBtn.addEventListener("click", async () => {
    if (awaiting === null) return;
    const nodeId = awaiting;
    // Before any answer: recorded as a miss, as a wrong move would be.
    if (!graded) await record(nodeId, false);
    if (left || awaiting !== nodeId) return;
    finish(nodeId, tree.nodes[nodeId].san as string, "bad", ANSWER_PAUSE_MS);
  });
  el("more").addEventListener("click", () => {
    el("end").hidden = true;
    void advance();
  });

  void showKnowledge();
  if (!total) {
    setPosition(start, false);
    end("Nothing to practise", false);
  } else {
    void advance();
  }

  return () => {
    left = true;
    window.clearTimeout(timer);
    board.destroy();
  };
}
