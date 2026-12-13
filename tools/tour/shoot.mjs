// The tour's pictures (frontend/tour/index.html), taken from the site
// itself with the demo account: see run.sh, which starts what this needs.
//   node shoot.mjs            every picture
//   node shoot.mjs home tips  only these jobs

import { APP, APP_TREE, OUT, STUDY, bullet, editor, go, open, playPrepared, run, session, shot } from "./lib.mjs";

const { italian, queensGambit } = STUDY;
// The Italian Game's moves 3.Bc4, 4.c3 and 5.d3, in its move list.
const BC4 = 5, C3 = 43, D3 = 61;
// The pictures of the backgrounds: smaller, there are six.
const SMALL = { width: 1280, height: 800, scale: 1.5 };

await run({
  // The practice page first: the sessions below change its figures.
  async practice() {
    const page = await open();
    await go(page, "/practice.html", ".study-card", 2000);
    await shot(page, "practice");
  },
  async editor() {
    const page = await open();
    await editor(page, italian, BC4);
    await shot(page, "editor");
  },
  // The board alone, with its arrows.
  async arrows() {
    const page = await open();
    await editor(page, italian, C3);
    await shot(page, "arrows", page.locator(".study-card--board"));
  },
  async stat() {
    const page = await open({ height: 1500 });
    await go(page, `/stat.html?id=${italian}`, "#coverage-chart", 2500);
    await shot(page, "stat", page.locator(".stat-page"));
  },
  // The studies' cards, and two of them close up, for their badges.
  async home() {
    const page = await open({ shine: "vivid" });
    await go(page, "/", ".study-card", 2000);
    await shot(page, "home");
    const first = await page.locator(".study-card").nth(0).boundingBox();
    const second = await page.locator(".study-card").nth(1).boundingBox();
    await page.screenshot({
      path: `${OUT}/badges.png`,
      clip: { x: first.x - 1, y: first.y - 1, width: second.x + second.width - first.x + 2, height: 124 },
    });
    console.log("picture badges");
  },
  async browse() {
    const page = await open();
    await go(page, "/browse.html", ".study-card", 2500);
    await shot(page, "browse");
  },
  // Rookie's tips, as cards.
  async tips() {
    const page = await open({ tips: "on" });
    await go(page, "/", ".tips-card", 1500);
    await shot(page, "tip-home", page.locator(".tips-card").first());
    await go(page, "/practice.html", ".tips-card", 1500);
    await shot(page, "tip-practice", page.locator(".tips-card").first());
  },
  // Focus mode: the editor without and with it, at the same move; a
  // practice session and a Bullet run in it.
  async focus() {
    let page = await open({ background: "moraine-lake" });
    await editor(page, italian, C3);
    await shot(page, "focus-off");
    await page.keyboard.press("Space");
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.activeElement?.blur());
    await shot(page, "focus-on");
    page = await open({ theme: "dark", background: "milky-way-centre", palette: "blue" });
    await session(page, queensGambit, 3);
    await page.keyboard.press("Space");
    await page.waitForTimeout(700);
    await shot(page, "focus-practice");
    page = await open({ theme: "dark", background: "shanghai-night", palette: "blue" });
    await bullet(page, italian, 2, 500);
    await page.keyboard.press("Space");
    await page.waitForTimeout(1000);
    await shot(page, "focus-bullet");
  },
  // Six backgrounds, each with a palette and a theme, on six pages.
  async backgrounds() {
    let page = await open({ ...SMALL, theme: "dark", background: "carina", palette: "purple" });
    await editor(page, italian, D3, { fold: false });
    await shot(page, "bg-carina");
    page = await open({ ...SMALL, theme: "dark", background: "hong-kong-night", palette: "blue" });
    await session(page, queensGambit, 3);
    await shot(page, "bg-hong-kong");
    page = await open({ ...SMALL, background: "dunes", palette: "red", shine: "vivid" });
    await go(page, "/", ".study-card", 2000);
    await shot(page, "bg-dunes");
    page = await open({ ...SMALL, background: "fuji", palette: "teal" });
    await go(page, "/practice.html", ".study-card", 2000);
    await shot(page, "bg-fuji");
    page = await open({ ...SMALL, theme: "dark", background: "lighthouse", palette: "teal" });
    await bullet(page, italian, 2);
    await page.waitForTimeout(900);
    await shot(page, "bg-lighthouse");
    page = await open({ ...SMALL, background: "autumn-forest", palette: "green" });
    await go(page, "/browse.html", ".study-card", 2500);
    await shot(page, "bg-forest");
  },
  // The mobile app: its list of studies, and a practice session.
  async mobile() {
    const page = await open({ width: 390, height: 844, scale: 3 });
    const at = async (hash) => {
      await go(page, `${APP}/m/${hash}`, "#app > *", 500);
      // (A new address in the app is not a new page: load it afresh.)
      await page.reload();
      await page.waitForTimeout(2500);
    };
    await at("#/");
    await shot(page, "m-list");
    await at(`#/practice/${queensGambit}`);
    for (let i = 0; i < 3; i++) {
      await playPrepared(page, queensGambit, { treeModule: APP_TREE });
      await page.waitForTimeout(1100);
    }
    // The next position's pieces are there.
    for (let i = 0; i < 20 && (await page.locator("#board piece").count()) < 10; i++) await page.waitForTimeout(300);
    await page.waitForTimeout(800);
    await shot(page, "m-session");
  },
});
