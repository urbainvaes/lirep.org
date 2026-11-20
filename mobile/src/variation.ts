// Practice and Bullet from a variation (the study screen's "from here"
// buttons, as the website's editor has): only the moves after one of the
// study's, which must be its starting point or a move after it.

import { lastMoveLabel, pathTo, type StudyTree } from "@web/tree";

/** The study's starting point: its own, else the tree's root. */
export function studyStart(study: { tree: StudyTree; startNodeId: number | null }): number {
  return study.startNodeId !== null && study.startNodeId in study.tree.nodes ? study.startNodeId : study.tree.rootId;
}

/** Whether `nodeId` is `start` or a move after it. */
export function isAtOrAfter(tree: StudyTree, nodeId: number, start: number): boolean {
  return nodeId in tree.nodes && pathTo(tree, nodeId).some((node) => node.id === start);
}

/** Every node after `from`, itself included. */
export function subtree(tree: StudyTree, from: number): Set<number> {
  const ids = new Set<number>();
  const visit = (id: number) => {
    ids.add(id);
    for (const child of tree.nodes[id].children) visit(child);
  };
  visit(from);
  return ids;
}

/** A variation's name in a title: its last move, "1...c5". */
export function variationLabel(tree: StudyTree, from: number): string {
  const sans = pathTo(tree, from).map((node) => node.san).filter((san): san is string => san !== null);
  return sans.length ? `after ${lastMoveLabel(sans)}` : "";
}
