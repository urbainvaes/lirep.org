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

// The figures' icons: people for how often a line is played, a
// mortarboard for how well it's known.
const SHARE_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;
const KNOWN_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`;

/** A figure's place, with its icon and, until known, "…". */
export function figureHtml(kind: "share" | "known"): string {
  return `${kind === "share" ? SHARE_ICON : KNOWN_ICON}<span>…</span>`;
}

/** Fills a figure: its icon, the percentage ("—" unknown), and its tone,
 * from 0 (red) to 1 (green), on a continuum, as --tone (the CSS's
 * .line-figure colours it). A share reads on a square root, full from 40%
 * of the games; a knowledge as it is. */
export function setFigure(el: HTMLElement, kind: "share" | "known", value: number | null): void {
  const text = value === null ? "—" : kind === "share" ? formatShare(value) : `${Math.round(value * 100)}%`;
  el.innerHTML = `${kind === "share" ? SHARE_ICON : KNOWN_ICON}<span>${text}</span>`;
  const tone = value === null ? null : kind === "share" ? Math.min(1, Math.sqrt(value / 0.4)) : Math.max(0, Math.min(1, value));
  el.classList.toggle("line-figure--toned", tone !== null);
  if (tone === null) el.style.removeProperty("--tone");
  else el.style.setProperty("--tone", tone.toFixed(3));
}

/** The lines from the most played to the least, for the filter's menu
 * only (the study's own order stays as it is); those without a figure
 * last, in the study's order. */
export function byShare(lines: number[], shares: Map<number, number | null>): number[] {
  const share = (id: number) => shares.get(id) ?? -1;
  return [...lines].sort((a, b) => share(b) - share(a));
}
