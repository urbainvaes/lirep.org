// The Profile tab: who is signed in, the boards' look (the Lichess
// account's, or a board and pieces chosen for this phone: boardLook.ts),
// the badges' look (as on the website's profile page, saved with the
// account), and signing out. The rest of the profile (ratings, privacy,
// storage, deleting the account) stays on the website.
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";

import { badgeIcons, badgeShine, ICONS, setBadgePrefs, SHINES, type BadgeIcons, type BadgeShine } from "@web/badgePrefs";
import { BOARD_THEMES, boardThumbnailUrl, PIECE_SETS, pieceUrl } from "@web/board";
import { escapeHtml } from "@web/layout";
import { PIECES, pieceBadgeHtml, TIER_LABELS, TIERS } from "@web/scoreTiers";

import { me } from "./api";
import { boardLook, setBoardLook, type BoardLook } from "./boardLook";
import { shell } from "./lists";

/** A board's or a piece set's name, from its Lichess one: "blue-marble" is
 * "Blue marble", "wood4" "Wood 4". */
function lookName(value: string): string {
  if (value === "lichess") return "as on Lichess";
  const words = value.replace(/-/g, " ").replace(/(\D)(\d+)$/, "$1 $2");
  return words[0].toUpperCase() + words.slice(1);
}

/** One row of choices, scrolling sideways: "Lichess" (the account's) first,
 * then each board, or each set by its knight. */
function lookStrip(which: keyof BoardLook, values: string[], picture: (value: string) => string, current: string): string {
  const choice = (value: string, inside: string, extra = "") =>
    `<button class="look__choice${extra}" type="button" data-look="${which}" data-value="${value}" title="${escapeHtml(lookName(value))}"
      aria-label="${escapeHtml(lookName(value))}" aria-pressed="${value === current}">${inside}</button>`;
  return `<div class="look__strip" data-strip="${which}">
    ${choice("lichess", "Lichess", " look__choice--lichess")}
    ${values.map((value) => choice(value, `<img src="${picture(value)}" alt="" loading="lazy" />`, which === "pieces" ? " look__choice--piece" : "")).join("")}
  </div>`;
}

function boardSection(): string {
  const look = boardLook();
  return `<section class="stats__card profile__prefs">
    <h3>Board</h3>
    <p class="stats__note">Your Lichess board and pieces, or others, for this phone only.</p>
    <div class="look__preview"><div class="look__board" id="look-board"></div></div>
    <h4 class="profile__label">Board: <span class="look__name" data-name="board">${escapeHtml(lookName(look.board))}</span></h4>
    ${lookStrip("board", BOARD_THEMES, boardThumbnailUrl, look.board)}
    <h4 class="profile__label">Pieces: <span class="look__name" data-name="pieces">${escapeHtml(lookName(look.pieces))}</span></h4>
    ${lookStrip("pieces", PIECE_SETS, (set) => pieceUrl(set), look.pieces)}
  </section>`;
}

function choices<T extends string>(name: string, options: { value: T; label: string; title: string }[], current: T): string {
  return options
    .map((o) => `<button class="chip" type="button" data-pref="${name}" data-value="${o.value}" title="${escapeHtml(o.title)}" aria-pressed="${o.value === current}">${o.label}</button>`)
    .join("");
}

// Every tier with the king, then every piece in the top tier.
function preview(): string {
  const top = TIERS[0].tier;
  const tiers = [...TIERS.map((t) => t.tier), "none" as const]
    .map((tier) => `<span title="${TIER_LABELS[tier]}">${pieceBadgeHtml(tier, "", "king")}</span>`)
    .join("");
  const pieces = PIECES.map((p) => `<span title="${TIER_LABELS[top]} ${p.label}">${pieceBadgeHtml(top, "", p.piece)}</span>`).join("");
  return `<div class="profile__preview" aria-label="Preview of the badges">
    <div class="profile__badges">${tiers}</div>
    <div class="profile__badges">${pieces}</div>
  </div>`;
}

function appearance(): string {
  return `<section class="stats__card profile__prefs">
    <h3>Badges</h3>
    <p class="stats__note">Their shine is the expected score's tier, their piece the expected evaluation's.
      Saved with your account, on the website too.</p>
    <h4 class="profile__label">Shine</h4>
    <div class="profile__choices">${choices("shine", SHINES, badgeShine())}</div>
    <h4 class="profile__label">Icons</h4>
    <div class="profile__choices">${choices("icons", ICONS, badgeIcons())}</div>
    ${preview()}
    <p class="stats__warning" id="profile-status" role="status" hidden></p>
  </section>`;
}

/** Returns what to undo on leaving: the choices' listener. */
export async function renderProfile(app: HTMLElement, isCurrent = () => true): Promise<() => void> {
  // Who is signed in, as the app's start had it: no wait for the server.
  const account = await me(true);
  // Another screen was asked for meanwhile: nothing is drawn.
  if (!isCurrent()) return () => {};
  const name = account.displayName ?? "";
  // Drawn again after a badge choice: the list then stays where it was
  // scrolled to (it scrolls within itself: see .screen).
  let list: HTMLElement | null = null;
  const draw = () => {
    const scrolled = list?.scrollTop ?? 0;
    app.innerHTML = shell("profile", "Profile", "", `
      <div class="stats">
        <h2 class="stats__name">${escapeHtml(name)}</h2>
        ${boardSection()}
        ${appearance()}
        <a class="button" href="/profile.html">Full profile on website</a>
        <a class="button" href="/auth/logout?next=${encodeURIComponent("/m/")}">Log out</a>
      </div>
    `);
    list = app.querySelector<HTMLElement>(".list")!;
    list.scrollTop = scrolled;
  };
  // The preview: a small board, which takes the look as the others do.
  let previewBoard: Api | null = null;
  const mount = () => {
    previewBoard?.destroy();
    previewBoard = Chessground(app.querySelector<HTMLElement>("#look-board")!, { viewOnly: true, coordinates: false });
    // Each row opens on the choice made.
    app.querySelectorAll<HTMLElement>('.look__choice[aria-pressed="true"]').forEach((el) => {
      const strip = el.parentElement!;
      strip.scrollLeft = el.offsetLeft - strip.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
    });
  };
  draw();
  mount();
  const choose = async (e: Event) => {
    // A board or a piece set: shown at once, the row staying where it is.
    const lookButton = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-look]");
    if (lookButton) {
      const which = lookButton.dataset.look as keyof BoardLook;
      const value = lookButton.dataset.value!;
      setBoardLook({ [which]: value });
      lookButton.parentElement!.querySelectorAll("[data-look]").forEach((el) => el.setAttribute("aria-pressed", String(el === lookButton)));
      app.querySelector<HTMLElement>(`[data-name="${which}"]`)!.textContent = lookName(value);
      return;
    }
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-pref]");
    if (!button) return;
    const value = button.dataset.value!;
    const saved = setBadgePrefs(button.dataset.pref === "shine" ? { shine: value as BadgeShine } : { icons: value as BadgeIcons });
    draw();
    mount();
    const ok = await saved;
    const status = app.querySelector<HTMLElement>("#profile-status");
    if (status && !ok) {
      status.hidden = false;
      status.textContent = "Shown on this phone, but not saved with your account. Please try again.";
    }
  };
  app.addEventListener("click", choose);
  return () => {
    app.removeEventListener("click", choose);
    previewBoard?.destroy();
  };
}
