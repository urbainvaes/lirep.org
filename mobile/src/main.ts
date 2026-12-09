// Lirep's mobile app (see mobile/README.md): the studies and practice, for a
// phone, at /m/. Screens by the address's #fragment:
//   #/            the studies
//   #/study/ID    a study, read-only: its moves, along the prep
//   #/stats/ID    a study's saved stats
//   #/practice    practice: what's due, study by study
//   #/practice/ID a practice session on one study
//                 (#/practice/ID/from/NODE: only the variation after NODE;
//                 /study at the end, with or without /from/NODE: started
//                 from the study's analysis, the session leads back there)
//   #/bullet/ID   Bullet on one study (…/from/NODE likewise)
//   #/community   the leaderboards (#/community/eval: by evaluation)
//   #/profile     the account: the badges' look, signing out

import "@web/theme";
import { syncBadgePrefs } from "@web/badgePrefs";
// The badges as on the website (before the app's own styles, which adjust them).
import "@web/styles/badges.css";
import "./style.css";

import { applyBoardTheme } from "@web/board";

import { SignedOut, keepForOffline, me, prefetch, signInUrl } from "./api";
import { flush, onWaiting, setUser } from "./outbox";
import { renderBullet } from "./bullet";
import { renderCommunity, renderPracticeList, renderStudies } from "./lists";
import { renderProfile } from "./profile";
import { renderSession } from "./session";
import { renderStats } from "./stats";
import { renderStudyView } from "./studyView";

const app = document.getElementById("app") as HTMLElement;
// What the current screen leaves behind (a board, timers), undone before
// the next one.
let leave: (() => void) | null = null;
// Each navigation's number: a screen whose data arrives after another was
// asked for is the older one, and must neither draw itself over the newer
// nor leave its own clean-up in `leave`.
let navigation = 0;

function signedOut(): void {
  app.innerHTML = `
    <main class="welcome">
      <span class="welcome__logo" aria-hidden="true"></span>
      <h1>Lirep</h1>
      <p>Your opening repertoire, on the go.</p>
      <a class="button button--primary" href="${signInUrl()}">Sign in with Lichess</a>
    </main>
  `;
}

async function route(): Promise<void> {
  leave?.();
  leave = null;
  const mine = ++navigation;
  const isCurrent = () => mine === navigation;
  const hash = location.hash || "#/";
  const session = hash.match(/^#\/practice\/(\d+)(?:\/from\/(\d+))?(\/study)?$/);
  const bullet = hash.match(/^#\/bullet\/(\d+)(?:\/from\/(\d+))?$/);
  const stats = hash.match(/^#\/stats\/(\d+)$/);
  const view = hash.match(/^#\/study\/(\d+)$/);
  try {
    let undo: (() => void) | null = null;
    if (session) undo = await renderSession(app, Number(session[1]), session[2] ? Number(session[2]) : null, Boolean(session[3]), isCurrent);
    else if (bullet) undo = await renderBullet(app, Number(bullet[1]), bullet[2] ? Number(bullet[2]) : null, isCurrent);
    else if (view) undo = await renderStudyView(app, Number(view[1]), isCurrent);
    else if (stats) await renderStats(app, Number(stats[1]), isCurrent);
    else if (hash.startsWith("#/studies")) await renderStudies(app, isCurrent);
    else if (hash.startsWith("#/profile")) undo = await renderProfile(app, isCurrent);
    else if (hash.startsWith("#/community")) await renderCommunity(app, hash === "#/community/eval" ? "eval" : "score", isCurrent);
    // Practice is the home screen (#/; #/practice too, as it used to be).
    else await renderPracticeList(app, isCurrent);
    // Overtaken while it loaded: what it set up, if anything, is undone.
    if (isCurrent()) leave = undo;
    else undo?.();
  } catch (err) {
    if (!isCurrent()) return;
    if (err instanceof SignedOut) return signedOut();
    app.innerHTML = `
      <main class="welcome">
        <p>${
          navigator.onLine
            ? "Lirep can't be reached right now."
            : "You're offline, and this page isn't kept on this phone yet: open the app online once to keep it."
        }</p>
        <button class="button" type="button" id="retry">Try again</button>
      </main>
    `;
    document.getElementById("retry")?.addEventListener("click", () => void route());
  }
}

// Offline, or answers waiting to be sent: a small note above the bottom bar.
function showNetwork(): void {
  const note = document.createElement("div");
  note.className = "net";
  note.setAttribute("role", "status");
  document.body.append(note);
  let waiting = 0;
  let stored = true;
  const show = () => {
    // (Not stored: the phone's storage is full or blocked; see outbox.ts.)
    const toSend = waiting ? `${waiting} to send${stored ? "" : " (not stored: keep the app open)"}` : "";
    const parts = [navigator.onLine ? "" : "Offline", toSend].filter(Boolean);
    note.textContent = parts.join(" · ");
    note.hidden = !parts.length;
  };
  onWaiting((count, kept) => {
    waiting = count;
    stored = kept;
    show();
  });
  window.addEventListener("online", show);
  window.addEventListener("offline", show);
}

async function start(): Promise<void> {
  // The service worker keeps the app for offline use (public/sw.js); not
  // while developing, where it would serve stale files.
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    void navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" }).catch(() => {});
  }
  showNetwork();
  // Every screen's board: the theme kept from last time at once, then the
  // current one.
  void applyBoardTheme();
  try {
    const account = await me();
    // What waited offline goes out, once it is known whose session this is
    // (another account's stays for its owner: outbox.ts).
    setUser(account.authenticated ? (account.username ?? null) : null);
    if (!account.authenticated) return signedOut();
    void flush();
    syncBadgePrefs(account.preferences);
  } catch {
    // Offline: the route shows the error and a retry.
  }
  window.addEventListener("hashchange", () => void route());
  await route();
  prefetch();
  void keepForOffline();
}

void start();
