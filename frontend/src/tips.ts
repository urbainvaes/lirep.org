// Tips: a "?" in the header, after the theme toggle, shows or hides them on
// every page (the home page's "Getting started", the study editor's guide to
// its buttons). On until switched off; remembered in this browser, and on
// again when a new account signs in. While on, <html> has the class
// "tips-on", which shows the elements with the class "tips" (style.css), and
// the button is filled in. A tip can also be hidden alone, for this page view
// only ("Hide this tip now"): it is back the next time the page opens.
//
// A tip is given by Rookie, the mascot: a rook with glasses and a bow tie,
// drawn in a few moods (tools/mascot.py writes them to public/mascot).

const STORAGE_KEY = "tips";

// The tips on this page, by id, and those hidden for now.
const tips = new Map<string, HTMLElement>();
const hiddenNow = new Set<string>();

function syncTips(): void {
  for (const [id, el] of tips) el.hidden = hiddenNow.has(id);
}

/** A tip shown or hidden moves what is under it, a board for one, without
 * the window changing size or scrolling: chessground would go on reading
 * clicks and drags where the board was. A resize event makes it look
 * again. */
function boardsMoved(): void {
  window.dispatchEvent(new Event("resize"));
}

/** Rookie's moods: one drawing each (tools/mascot.py). */
export type TipMood = "happy" | "talking" | "thinking" | "wink" | "surprised" | "cheer";

/** The rook that gives a tip, first in its card, in the mood that suits
 * it. Decoration: the tip reads the same without it. */
export function tipMascotHtml(mood: TipMood): string {
  return `<img class="tip-mascot" src="/mascot/${mood}.svg" alt="" title="Rookie" width="96" height="108" />`;
}

/** A tip's foot: what tips are, then "Hide all tips" and, large, "Hide
 * this tip now" (bindTip makes them work). */
export function tipFooterHtml(): string {
  return `<div class="tip-footer">
      <p class="tip-footer__note">Rookie gives tips like this one while the <span class="tip-footer__key">?</span> at the top of the page is on. <em>Hide this tip now</em> hides it until you come back to the page; <em>Hide all tips</em> switches the <span class="tip-footer__key">?</span> off.</p>
      <span class="tip-footer__actions">
        <button class="btn btn-secondary" type="button" data-tips-off title="Hide every tip (the ? at the top shows them again)">Hide all tips</button>
        <button class="btn btn-primary tip-footer__hide" type="button" data-tip-hide title="Hide this tip until you come back to this page; tips stay on">Hide this tip now</button>
      </span>
    </div>`;
}

// With a background picture, a page's veil starts under its tip card, which
// stands above it (chrome.css): where the card ends, from the top of the
// page's column, is kept on the column as --tip-end, whenever the card's
// size changes (the window's width, its fonts) or it is hidden or shown.
const tipEnds = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const card = entry.target as HTMLElement;
    const column = card.closest<HTMLElement>(".site-main");
    if (!column || !card.isConnected) continue;
    // (Hidden: no box.)
    if (card.offsetParent === null) column.style.removeProperty("--tip-end");
    else column.style.setProperty("--tip-end", `${Math.round(card.getBoundingClientRect().bottom - column.getBoundingClientRect().top)}px`);
  }
});

/** Makes `el` the tip `id` (drawn again, it stays hidden if hidden now),
 * and binds its buttons. */
export function bindTip(el: HTMLElement, id: string): void {
  const before = tips.get(id);
  if (before) tipEnds.unobserve(before);
  tips.set(id, el);
  el.hidden = hiddenNow.has(id);
  if (el.classList.contains("tips-card")) tipEnds.observe(el);
  el.querySelector("[data-tip-hide]")?.addEventListener("click", () => {
    hiddenNow.add(id);
    el.hidden = true;
    boardsMoved();
  });
  el.querySelector("[data-tips-off]")?.addEventListener("click", () => setTips(false));
}

function saved(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Whether this browser just signed in to a new account: the sign-in
 * leaves a cookie (auth.py's NEW_ACCOUNT_COOKIE), read once here. */
function newAccount(): boolean {
  const cookie = "lirep-new-account";
  if (!document.cookie.split("; ").some((pair) => pair.startsWith(`${cookie}=`))) return false;
  document.cookie = `${cookie}=; path=/; max-age=0`;
  return true;
}

let on = saved();
// A new account starts with tips on, even where they were switched off.
if (newAccount() && !on) setTips(true);
// At once, before the page is drawn: no tips flashing in or out.
document.documentElement.classList.toggle("tips-on", on);

/** Shows or hides tips (remembered), as the header's button does. */
export function setTips(next: boolean): void {
  on = next;
  // Switched on: every tip again, those hidden for now too.
  if (next) hiddenNow.clear();
  try {
    localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
  } catch {
    // For this page view only.
  }
  document.documentElement.classList.toggle("tips-on", next);
  syncButton();
  syncTips();
  boardsMoved();
  window.dispatchEvent(new CustomEvent("tips-change", { detail: next }));
}

function syncButton(): void {
  const button = document.getElementById("tips-toggle");
  if (!button) return;
  const label = on ? "Hide tips" : "Show tips";
  button.setAttribute("aria-pressed", String(on));
  button.setAttribute("aria-label", label);
  button.title = label;
}

function installToggle(): void {
  const header = document.querySelector(".site-header__inner");
  if (!header || document.getElementById("tips-toggle")) return;
  const button = document.createElement("button");
  button.id = "tips-toggle";
  button.type = "button";
  button.className = "tips-toggle";
  button.textContent = "?";
  button.addEventListener("click", () => setTips(!on));
  // After the theme toggle, before the account.
  header.insertBefore(button, header.querySelector(".site-auth"));
  syncButton();
}

// Another tab switching tips follows here too.
window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY) return;
  on = event.newValue !== "off";
  document.documentElement.classList.toggle("tips-on", on);
  syncButton();
  boardsMoved();
  window.dispatchEvent(new CustomEvent("tips-change", { detail: on }));
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", installToggle);
} else {
  installToggle();
}
