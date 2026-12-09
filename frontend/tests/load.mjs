// Loads one of the website's modules (src/NAME.ts) for a test: bundled
// with esbuild, which Vite already brings, into a temporary file, then
// imported. The modules under test are the ones without a page: `layout`,
// which they reach for escapeHtml and which touches the page as soon as it
// is loaded, is replaced by tests/stubs/layout.ts.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const stub = fileURLToPath(new URL("./stubs/layout.ts", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "lirep-web-tests-"));
let count = 0;

/** The module's exports, from a fresh copy (its state isn't shared with
 * the other loads). */
export async function load(name) {
  const outfile = join(out, `${name.replace(/\W/g, "_")}-${count++}.mjs`);
  await build({
    entryPoints: [join(src, `${name}.ts`)],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    logLevel: "silent",
    plugins: [
      {
        name: "stub-layout",
        setup(b) {
          b.onResolve({ filter: /^\.\.?\/layout$/ }, () => ({ path: stub }));
        },
      },
    ],
  });
  return import(pathToFileURL(outfile).href);
}

/** A tree from lines of moves, each from the initial position: the first
 * is the main line, the others branch where they leave what is there. Node
 * ids follow the order the moves are added in, from 1. */
export async function treeOf(...lines) {
  const { addMove, createEmptyTree } = await load("tree");
  const tree = createEmptyTree();
  for (const line of lines) {
    let nodeId = tree.rootId;
    for (const san of line.split(" ")) {
      nodeId = tree.nodes[nodeId].children.find((id) => tree.nodes[id].san === san) ?? addMove(tree, nodeId, san);
    }
  }
  return tree;
}
