// How often each of a study's main lines is played (tree.ts's mainLines):
// its move's share of the games at the position where the lines part, in
// the Opening Explorer, with the study's settings. Shared by the website's
// practice filter (practice-session.ts) and the app's (session.ts).

import type { ExplorerSettings } from "./explorer";
import { cachedExplorerData } from "./explorerClient";
import { positionAt, type StudyTree } from "./tree";

/** Each line's share (0..1) by its node id; null where the Explorer data
 * isn't at hand (not in this browser yet, no settings, or no games). Read
 * from what this browser already holds, never waiting on Lichess. */
export async function lineShares(
  tree: StudyTree,
  lines: number[],
  settings: ExplorerSettings | null | undefined,
  side: "white" | "black",
): Promise<Map<number, number | null>> {
  const shares = new Map<number, number | null>(lines.map((id) => [id, null]));
  const parent = lines.length ? tree.nodes[lines[0]].parentId : null;
  if (!settings || parent === null) return shares;
  const data = await cachedExplorerData(positionAt(tree, parent).fen(), settings, side).catch(() => undefined);
  if (!data) return shares;
  const games = (m: { white: number; draws: number; black: number }) => m.white + m.draws + m.black;
  const total = games(data.totals);
  if (!total) return shares;
  for (const id of lines) {
    const move = data.moves.find((m) => m.san === tree.nodes[id].san);
    shares.set(id, move ? games(move) / total : 0);
  }
  return shares;
}

/** A share as shown: "38%", "<1%", or "—" unknown. */
export function formatShare(share: number | null): string {
  if (share === null) return "—";
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

/** How a figure reads, for its colour: a share of the games (popular from
 * a fifth, rare under one in twenty), or a knowledge (good from 70%, weak
 * under 40%). null: no figure. */
export type Level = "good" | "fair" | "poor";
export function shareLevel(share: number | null | undefined): Level | null {
  if (share == null) return null;
  return share >= 0.2 ? "good" : share >= 0.05 ? "fair" : "poor";
}
export function knownLevel(known: number | null | undefined): Level | null {
  if (known == null) return null;
  return known >= 0.7 ? "good" : known >= 0.4 ? "fair" : "poor";
}

/** The lines from the most played to the least, for the filter's menu
 * only (the study's own order stays as it is); those without a figure
 * last, in the study's order. */
export function byShare(lines: number[], shares: Map<number, number | null>): number[] {
  const share = (id: number) => shares.get(id) ?? -1;
  return [...lines].sort((a, b) => share(b) - share(a));
}
