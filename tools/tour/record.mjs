// The tour's recordings (frontend/tour/index.html): the page's frames as
// Chromium sends them (its screencast: one whenever the page changes, with
// its time), put together by ffmpeg into an MP4 and its first frame. See
// run.sh, which starts what this needs.
//   node record.mjs          every recording
//   node record.mjs bullet   only these jobs

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

import { APP, APP_TREE, OUT, STUDY, go, open, playPrepared, run, selectMove } from "./lib.mjs";

const { italian, queensGambit, ruyLopez } = STUDY;
// A recording is as large as its window: the screencast is in CSS pixels.
const WINDOW = { width: 1280, height: 800, scale: 1 };

/** Records the page while `play` runs, as OUT/name.mp4 (and
 * name-poster.png, its first frame). */
async function record(page, name, play) {
  const frames = `${OUT}/frames-${name}`;
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const client = await page.context().newCDPSession(page);
  const shown = [];
  client.on("Page.screencastFrame", (frame) => {
    const file = `${frames}/${String(shown.length).padStart(5, "0")}.jpg`;
    writeFileSync(file, Buffer.from(frame.data, "base64"));
    shown.push({ file, at: frame.metadata.timestamp });
    client.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  });
  await client.send("Page.startScreencast", { format: "jpeg", quality: 93, everyNthFrame: 1 });
  await play();
  await client.send("Page.stopScreencast");
  await page.waitForTimeout(200);
  // Each frame for as long as it was on the screen.
  const list = shown
    .map((frame, i) => {
      const seconds = i + 1 < shown.length ? Math.max(0.01, shown[i + 1].at - frame.at) : 0.8;
      return `file '${frame.file}'\nduration ${seconds.toFixed(3)}\n`;
    })
    .join("");
  writeFileSync(`${frames}/list.txt`, `${list}file '${shown[shown.length - 1].file}'\n`);
  const video = `${OUT}/${name}.mp4`;
  const quiet = ["-y", "-loglevel", "error"];
  execFileSync("ffmpeg", [
    ...quiet, "-f", "concat", "-safe", "0", "-i", `${frames}/list.txt`,
    "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", video,
  ]);
  execFileSync("ffmpeg", [...quiet, "-i", video, "-frames:v", "1", `${OUT}/${name}-poster.png`]);
  rmSync(frames, { recursive: true, force: true });
  console.log("recording", name, `(${shown.length} frames)`);
}

await run({
  // A practice session: the questions answered one after another.
  async practice() {
    const page = await open(WINDOW);
    await go(page, `/practice-session.html?id=${queensGambit}`, "#board cg-board", 1500);
    await record(page, "practice", async () => {
      for (let i = 0; i < 7; i++) {
        await page.waitForTimeout(900);
        await playPrepared(page, queensGambit);
      }
      await page.waitForTimeout(1500);
    });
  },
  // Focus mode switched on in the middle of a practice session, then off.
  async focus() {
    const page = await open({ ...WINDOW, background: "fuji", palette: "teal" });
    await go(page, `/practice-session.html?id=${queensGambit}`, "#board cg-board", 1500);
    await record(page, "focus", async () => {
      await page.waitForTimeout(900);
      await playPrepared(page, queensGambit);
      await page.waitForTimeout(1300);
      await page.keyboard.press("Space");
      for (let i = 0; i < 4; i++) {
        await page.waitForTimeout(1100);
        await playPrepared(page, queensGambit);
      }
      await page.waitForTimeout(1500);
      await page.keyboard.press("Space");
      await page.waitForTimeout(1600);
    });
  },
  // The editor, from move to move: the arrows and the Explorer follow.
  // (Only moves of White's, after which the Explorer's data is there: see
  // lib.mjs's editor.)
  async arrows() {
    const page = await open(WINDOW);
    await go(page, `/study.html?id=${italian}`, "#board cg-board", 1500);
    await selectMove(page, 5);
    await page.click("#tab-explorer");
    await page.waitForTimeout(300);
    await page.click("#tab-engine");
    await page.waitForTimeout(6000);
    await record(page, "arrows", async () => {
      await page.waitForTimeout(1800);
      for (const nodeId of [43, 61, 81, 83, 5]) {
        await selectMove(page, nodeId);
        await page.waitForTimeout(2600);
      }
    });
  },
  // A Bullet run to the end of a line, and its confetti.
  async bullet() {
    const page = await open(WINDOW);
    await go(page, `/practice-session.html?id=${ruyLopez}&mode=bullet`, "#board cg-board", 1500);
    await record(page, "bullet", async () => {
      await page.waitForTimeout(700);
      await page.keyboard.press("Enter");
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(650);
        if (await page.locator("#bullet-done").isVisible()) break;
        if (!(await playPrepared(page, ruyLopez, { wait: 3000 }))) break;
      }
      await page.waitForTimeout(3600);
    });
  },
  // The mobile app: a Bullet run on a phone.
  async mobile() {
    const page = await open({ width: 390, height: 844, scale: 1 });
    await go(page, `${APP}/m/#/bullet/${italian}`, "#start", 500);
    await page.reload();
    await page.waitForSelector("#start");
    await page.waitForTimeout(2000);
    await record(page, "mobile", async () => {
      await page.waitForTimeout(600);
      await page.click("#start");
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(650);
        if (await page.locator("#done").isVisible()) break;
        if (!(await playPrepared(page, italian, { wait: 3000, treeModule: APP_TREE }))) break;
      }
      await page.waitForTimeout(2200);
    });
  },
});
