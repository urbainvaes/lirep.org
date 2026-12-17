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


import { applyBoardLook } from "./boardLook";
import { NotKept, SignedOut, keepForOffline, loadFailure, me, prefetch, signInUrl } from "./api";
import { expire, onRenewed } from "./kept";
import { net, offlineMode, onOfflineMode, setOfflineMode } from "./network";
import { flush, hold, onWaiting, setUser } from "./outbox";
import { renderBullet } from "./bullet";
import { netDot, renderCommunity, renderPracticeList, renderStudies } from "./lists";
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
// The list on the screen, if it shows one of the tabs' lists: how to draw
// it again (see redrawList).
let list: ((into: HTMLElement, isCurrent: () => boolean) => Promise<void>) | null = null;
// Whether the screen is one of the tabs', a list's or the Profile's.
let onTab = false;

/** The list a tab's address shows: Studies, Community, or Practice, the
 * home screen (#/; #/practice too, as it used to be). */
function listOf(hash: string): (into: HTMLElement, isCurrent: () => boolean) => Promise<void> {
  if (hash.startsWith("#/studies")) return renderStudies;
  if (hash.startsWith("#/community")) return (into, isCurrent) => renderCommunity(into, hash === "#/community/eval" ? "eval" : "score", isCurrent);
  return renderPracticeList;
}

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
  list = null;
  onTab = false;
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
    else if (hash.startsWith("#/profile")) {
      undo = await renderProfile(app, isCurrent);
      if (isCurrent()) onTab = true;
    } else {
      const draw = listOf(hash);
      await draw(app, isCurrent);
      if (isCurrent()) [list, onTab] = [draw, true];
    }
    // Overtaken while it loaded: what it set up, if anything, is undone.
    if (isCurrent()) leave = undo;
    else undo?.();
  } catch (err) {
    if (!isCurrent()) return;
    if (err instanceof SignedOut) return signedOut();
    // In offline mode, what isn't kept on the phone: the way out is to
    // turn the mode off (this screen has no dot).
    const held = err instanceof NotKept;
    app.innerHTML = `
      <main class="welcome">
        <p>${
          held
            ? "Offline mode is on, and this page isn't kept on this phone yet."
            : navigator.onLine
              ? loadFailure(err)
              : "You're offline, and this page isn't kept on this phone yet: open the app online once to keep it."
        }</p>
        <button class="button" type="button" id="retry">${held ? "Turn offline mode off" : "Try again"}</button>
      </main>
    `;
    document.getElementById("retry")?.addEventListener("click", () => {
      if (held) setOfflineMode(false);
      void route();
    });
  }
}

// A tab is drawn at once from what the app holds, which may be over a
// minute old (kept.ts): when the server's answer has come, its list is
// drawn again. Apart first: a list that comes out the same is left alone
// (replacing it would lose a tap under way), and one that changed stays
// where it was scrolled to.
async function redrawList(): Promise<void> {
  const draw = list;
  if (!draw) return;
  const mine = navigation;
  const isCurrent = () => mine === navigation && list === draw;
  const apart = document.createElement("div");
  try {
    await draw(apart, isCurrent);
  } catch {
    return; // the screen stays as it is
  }
  if (!isCurrent() || !apart.innerHTML || apart.innerHTML === app.innerHTML) return;
  const scrolled = app.querySelector(".list")?.scrollTop ?? 0;
  app.replaceChildren(...apart.childNodes);
  const now = app.querySelector(".list");
  if (now) now.scrollTop = scrolled;
}

onRenewed((_url, failure) => {
  // Signed out meanwhile: a tab is asked for again, and says so (another
  // screen finds out by itself).
  if (failure instanceof SignedOut) {
    if (onTab) void route();
  } else if (!failure) void redrawList();
});

// Offline mode (network.ts): a tap on the dot at the top right of a tab's
// screen turns it on and off. On, nothing is sent (the outbox holds it) and
// the screens are read off the phone (api.ts). Off again, what waited goes
// out, then the list on the screen is asked of the server again, and what
// isn't kept on the phone yet is fetched.
hold(offlineMode());
app.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest(".bar__net")) setOfflineMode(!offlineMode());
});
onOfflineMode(() => {
  hold(offlineMode());
  if (offlineMode()) return;
  void flush().then(() => {
    expire();
    void redrawList();
    void keepForOffline();
  });
});

// Offline, or answers waiting to be sent: a small note above the bottom
// bar. And the dot at the top right, which says the same.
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
    const parts = [{ online: "", offline: "Offline", held: "Offline mode" }[net()], toSend].filter(Boolean);
    note.textContent = parts.join(" · ");
    note.hidden = !parts.length;
    document.querySelectorAll(".bar__net").forEach((dot) => (dot.outerHTML = netDot()));
  };
  onWaiting((count, kept) => {
    waiting = count;
    stored = kept;
    show();
  });
  window.addEventListener("online", show);
  window.addEventListener("offline", show);
  onOfflineMode(show);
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
  void applyBoardLook();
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
