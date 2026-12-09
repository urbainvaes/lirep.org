// A practice session's state, without its page (see doc/practice.md §5):
// which position is asked, what a first answer and a retry do, how a round
// ends and the next one starts. The website's session (practice-session.ts)
// and the mobile app's (mobile/src/session.ts) each show it their own way,
// with their own prompts and pauses; Bullet has the same split
// (bulletRun.ts).

import { buildSteps, type Step } from "./practiceSteps";
import type { StudyTree } from "./tree";

/** A round's positions, as the server's queue gives them; optional when
 * nothing is due or new, only review. */
export interface PracticeQueue {
  nodeIds: number[];
  optional: boolean;
}

export interface PracticeRunDeps<Saved> {
  /** The next round's positions. */
  loadQueue: () => Promise<PracticeQueue>;
  /** Saves a position's first answer: what the server says of it, or null
   * if it couldn't be saved. */
  record: (nodeId: number, correct: boolean) => Promise<Saved | null>;
}

export class PracticeRun<Saved> {
  /** This round is only optional review. */
  optional = false;
  /** The positions this round asks, and how many of them are done. */
  total = 0;
  asked = 0;
  /** The first answers of the session, and the right ones among them. */
  answered = 0;
  right = 0;
  /** The position whose move is asked, if one is. */
  awaiting: number | null = null;
  /** Its first answer is recorded: only that one counts, what follows are
   * retries. */
  graded = false;

  private steps: Step[] = [];
  private stepIndex = 0;

  /** `start`: where the walk starts (the study's starting point, or a
   * line's first move); `first`: the first round's positions. */
  constructor(
    private readonly tree: StudyTree,
    private readonly start: number,
    first: PracticeQueue,
    private readonly deps: PracticeRunDeps<Saved>,
  ) {
    this.setRound(first);
  }

  private setRound(queue: PracticeQueue): void {
    this.steps = buildSteps(this.tree, this.start, new Set(queue.nodeIds));
    this.optional = queue.optional;
    this.total = this.steps.filter((step) => step.quiz).length;
    this.stepIndex = 0;
    this.asked = 0;
  }

  /** The next position to ask in this round, which becomes the awaited
   * one; null when the round is done. */
  next(): number | null {
    while (this.stepIndex < this.steps.length && !this.steps[this.stepIndex].quiz) this.stepIndex++;
    if (this.stepIndex >= this.steps.length) return null;
    this.awaiting = this.steps[this.stepIndex].nodeId;
    this.graded = false;
    return this.awaiting;
  }

  /** Loads the next round. "started": positions are due or new, `next`
   * goes on; "optional": only review is left, to offer rather than start
   * (`next` starts it); "empty": nothing to ask at all. Rejects if the
   * queue can't be loaded. */
  async nextRound(): Promise<"started" | "optional" | "empty"> {
    this.setRound(await this.deps.loadQueue());
    return !this.total ? "empty" : this.optional ? "optional" : "started";
  }

  /** The awaited position's move. */
  expected(nodeId: number): string {
    return this.tree.nodes[nodeId].san as string;
  }

  /** Records the awaited position's first answer (a miss when its answer
   * is shown before any move): from then on, moves there are retries. */
  recordFirst(nodeId: number, correct: boolean): Promise<Saved | null> {
    this.graded = true;
    this.answered++;
    if (correct) this.right++;
    return this.deps.record(nodeId, correct);
  }

  /** The awaited position is done: answered right (at once or on a
   * retry), or its answer shown. */
  complete(): void {
    this.awaiting = null;
    this.graded = false;
    this.stepIndex++;
    this.asked++;
  }
}
