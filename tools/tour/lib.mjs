// What the tour's pictures and recordings share (shoot.mjs, record.mjs): a
// browser signed in as the demo account, with the look asked for, and the
// means to play a study's prepared moves on the page's board.

import { chromium } from "../../frontend/node_modules/playwright-core/index.mjs";

const env = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: run tools/tour/run.sh`);
  return value;
};
/** The website's dev server, the mobile app's, and where the pictures go. */
export const SITE = env("TOUR_SITE");
export const APP = env("TOUR_APP");
export const OUT = env("TOUR_OUT");
const COOKIE = env("TOUR_COOKIE");

// The demo account's studies, by the order demo.py makes them in.
export const STUDY = { queensGambit: 1, italian: 3, ruyLopez: 4 };

// The mobile app's copy of the website's tree module, as its dev server
// names it (prepared() reads the study's tree with it).
export const APP_TREE = `/m/@fs${new URL("../../frontend/src/tree.ts", import.meta.url).pathname}`;

let browser;

/** A page in a browser of its own, signed in, with this look. The window
 * is smaller than the screen: one as large would look like full screen, and
 * the site would enter focus mode by itself. */
export async function open({
  width = 1440, height = 900, scale = 2,
  theme = "light", background = "tetons", palette = "green", shine = "subtle", tips = "off",
} = {}) {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
  const context = await browser.newContext({
    viewport: { width, height },
    screen: { width: 2560, height: 1600 },
    deviceScaleFactor: scale,
    colorScheme: theme,
  });
  await context.addCookies([{ name: "session", value: COOKIE, domain: new URL(SITE).hostname, path: "/" }]);
  // The account's choices, which the pages apply once /api/me answers; and
  // the browser's copy of them, applied before that.
  for (let i = 0; i < 20; i++) {
    const saved = await context.request
      .put(`${SITE}/api/profile/preferences`, { data: { background, palette, badgeShine: shine, backgroundPosition: "center" } })
      .catch(() => null);
    if (saved?.ok()) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await context.addInitScript((kept) => {
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
  }, { theme, tips, "lirep-background": background, "lirep-palette": palette, "lirep-badge-shine": shine });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("page error:", error.message));
  return page;
}

/** Opens `url` (the website's, or an address) and waits for `selector`;
 * again if a server was restarting. */
export async function go(page, url, selector, settle = 1200) {
  for (let i = 0; i < 8; i++) {
    try {
      await page.goto(url.startsWith("http") ? url : SITE + url, { timeout: 15000 });
      await page.waitForSelector(selector, { timeout: 8000 });
      await page.waitForTimeout(settle);
      return;
    } catch {
      await page.waitForTimeout(700);
    }
  }
  throw new Error(`${url} never showed ${selector}`);
}

/** A picture of the page (or of `locator`), as OUT/name.png. */
export async function shot(page, name, locator = null) {
  await (locator ?? page).screenshot({ path: `${OUT}/${name}.png` });
  console.log("picture", name);
}

async function square(page, name, orientation) {
  const board = await page.locator("#board cg-board").boundingBox();
  const size = board.width / 8;
  let file = name.charCodeAt(0) - 97;
  let rank = Number(name[1]) - 1;
  if (orientation === "black") [file, rank] = [7 - file, 7 - rank];
  return [board.x + (file + 0.5) * size, board.y + (7 - rank + 0.5) * size];
}

/** The prepared move in the position on the page's board, or null when it
 * isn't yours to move: the position is read from the pieces on the page
 * and looked for in the study's tree. */
async function prepared(page, studyId, treeModule) {
  return page.evaluate(async ([id, treeModule]) => {
    const { positionAt } = await import(treeModule);
    window.tourStudies ??= {};
    window.tourStudies[id] ??= await (await fetch(`/api/studies/${id}`)).json();
    const study = window.tourStudies[id];
    const tree = study.tree;
    const board = document.querySelector("#board cg-board");
    const size = board.getBoundingClientRect().width / 8;
    const white = !board.closest(".cg-wrap").classList.contains("orientation-black");
    const letters = { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" };
    const grid = {};
    for (const piece of board.querySelectorAll("piece")) {
      if (piece.classList.contains("ghost") || piece.classList.contains("fading")) continue;
      const at = /translate\(([-\d.]+)px(?:,\s*([-\d.]+)px)?\)/.exec(piece.style.transform);
      if (!at) return null;
      const x = Math.round(Number(at[1]) / size);
      const y = Math.round(Number(at[2] ?? 0) / size);
      const letter = letters[[...piece.classList].find((name) => letters[name])];
      grid[`${white ? x : 7 - x},${white ? 7 - y : y}`] = piece.classList.contains("white") ? letter.toUpperCase() : letter;
    }
    const rows = [];
    for (let rank = 7; rank >= 0; rank--) {
      let row = "";
      let empty = 0;
      for (let file = 0; file < 8; file++) {
        const piece = grid[`${file},${rank}`];
        if (piece) {
          row += (empty || "") + piece;
          empty = 0;
        } else empty++;
      }
      rows.push(row + (empty || ""));
    }
    const placement = rows.join("/");
    for (const node of Object.values(tree.nodes)) {
      if (!node.children.length) continue;
      const chess = positionAt(tree, node.id);
      if ((chess.turn() === "w") !== (study.side === "white")) continue;
      if (chess.fen().split(" ")[0] !== placement) continue;
      const move = chess.move(tree.nodes[node.children[0]].san);
      return { from: move.from, to: move.to, san: move.san, orientation: white ? "white" : "black" };
    }
    return null;
  }, [studyId, treeModule]);
}

/** Plays the prepared move once it is yours to play; false if none came. */
export async function playPrepared(page, studyId, { wait = 4000, treeModule = "/src/tree.ts" } = {}) {
  const until = Date.now() + wait;
  let last = null;
  while (Date.now() < until) {
    const move = await prepared(page, studyId, treeModule);
    // The same answer twice in a row: the pieces have stopped moving.
    if (move && last && move.from === last.from && move.to === last.to) {
      const [x1, y1] = await square(page, move.from, move.orientation);
      const [x2, y2] = await square(page, move.to, move.orientation);
      await page.mouse.click(x1, y1);
      await page.waitForTimeout(120);
      await page.mouse.click(x2, y2);
      return move.san;
    }
    last = move;
    await page.waitForTimeout(180);
  }
  return false;
}

// --- The pages the pictures and the recordings are of ---------------------

/** The editor on a study, at the move `nodeId`, the Explorer and Stockfish
 * on, once Stockfish's arrows are there. Only a position where the opponent
 * is to move has the Explorer's data here (and so arrows of several
 * widths): the backend holds what the study's stats used, and can't ask
 * Lichess for more without a real account. */
export async function editor(page, studyId, nodeId, { fold = true } = {}) {
  await go(page, `/study.html?id=${studyId}`, "#board cg-board", 1500);
  if (!fold) {
    await page.click("text=Fold branches");
    await page.waitForTimeout(300);
  }
  await selectMove(page, nodeId);
  await page.waitForTimeout(400);
  await page.click("#tab-explorer");
  await page.waitForTimeout(300);
  await page.click("#tab-engine");
  await page.waitForTimeout(9000);
}

/** Clicks a move in the editor's move list. */
export function selectMove(page, nodeId) {
  return page.evaluate(
    (id) => [...document.querySelectorAll(".tree-move")].find((move) => move.dataset.nodeId === String(id))?.click(),
    nodeId,
  );
}

/** A practice session on a study, `answers` positions answered right. */
export async function session(page, studyId, answers) {
  await go(page, `/practice-session.html?id=${studyId}`, "#board cg-board", 1500);
  for (let i = 0; i < answers; i++) {
    await playPrepared(page, studyId);
    await page.waitForTimeout(900);
  }
  await page.waitForTimeout(600);
}

/** A Bullet run on a study, started, `moves` moves played; false if it
 * ended before that. */
export async function bullet(page, studyId, moves, pause = 700) {
  await go(page, `/practice-session.html?id=${studyId}&mode=bullet`, "#board cg-board", 1500);
  await page.keyboard.press("Enter");
  for (let i = 0; i < moves; i++) {
    await page.waitForTimeout(pause);
    if (!(await playPrepared(page, studyId, { wait: 3000 })) || (await page.locator("#bullet-done").isVisible())) return false;
  }
  return true;
}

/** Runs the jobs named on the command line (all of them without names). */
export async function run(jobs) {
  const only = process.argv.slice(2);
  let failed = false;
  for (const [name, job] of Object.entries(jobs)) {
    if (only.length && !only.includes(name)) continue;
    try {
      await job();
    } catch (error) {
      failed = true;
      console.log(`FAILED: ${name}: ${String(error.message).split("\n")[0]}`);
    }
  }
  await browser?.close();
  if (failed) process.exitCode = 1;
}
