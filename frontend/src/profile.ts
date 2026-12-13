import { api, sendJson, checked, failure } from "./api";
import { badgeIcons, badgeShine, ICONS, setBadgePrefs, SHINES, type BadgeIcons, type BadgeShine } from "./badgePrefs";
import {
  background,
  backgroundPosition,
  backgroundTransparency,
  DAY_AND_NIGHT,
  DAY_PHASES,
  dayPhase,
  isOwnPicture,
  PICTURES,
  POSITIONS,
  setBackgroundTransparency,
  TRANSPARENCIES,
  type BackgroundTransparency,
  setBackground,
  setBackgroundPosition,
  THEMES,
  type BackgroundPosition,
} from "./background";
import { setTexture, texture, TEXTURES, type Texture } from "./texture";
import { palette, PALETTES, setPalette, type Palette } from "./palette";
import { escapeHtml, fetchMe, renderAuthArea, renderSignedOut } from "./layout";
import { ratingGridHtml, type Ratings } from "./ratings";
import { PIECES, pieceBadgeHtml, TIER_LABELS, TIERS, tierThreshold } from "./scoreTiers";

interface ProfileResponse {
  username: string;
  title?: string | null;
  userNumber: number;
  maxUsers: number;
  anonymous: boolean;
  serverCache: { allowed: boolean; enabled: boolean };
  ratings: Ratings;
}

function renderProfile(main: HTMLElement, profile: ProfileResponse): void {
  const titlePrefix = profile.title ? `${escapeHtml(profile.title)} ` : "";

  main.innerHTML = `
    <div class="profile-header">
      <h1>${titlePrefix}${escapeHtml(profile.username)}</h1>
      <p class="profile-subtitle">Lirep user #${profile.userNumber}${profile.maxUsers ? `/${profile.maxUsers}` : ""}
        ${profile.maxUsers ? `<span class="beta-tag" title="This beta is limited to ${profile.maxUsers} users">beta limit</span>` : ""}</p>
    </div>

    <div class="profile-ratings">${ratingGridHtml(profile.ratings)}</div>

    <section class="profile-section">
      <div class="profile-section__heading">
        <div>
          <h2>Colours</h2>
          <p class="profile-subtitle">The website's backgrounds and text, in the light and the dark theme, on all your devices.</p>
        </div>
      </div>
      <fieldset class="palette-choices" aria-label="Colours">
        ${PALETTES.map(
          (p) => `<label class="palette-choice">
            <input type="radio" name="palette" value="${p.value}" ${p.value === palette() ? "checked" : ""} />
            <span class="palette-choice__dot" style="background:${p.color}" aria-hidden="true"></span>
            <span class="palette-choice__name">${p.label}${p.value === "green" ? ' <span class="palette-choice__default">default</span>' : ""}</span>
          </label>`,
        ).join("")}
      </fieldset>
      <span id="profile-palette-status" class="profile-subtitle" role="status"></span>
    </section>

    <section class="profile-section">
      <div class="profile-section__heading">
        <div>
          <h2>Background</h2>
          <p class="profile-subtitle">A picture around the website's pages, on all your devices.</p>
        </div>
      </div>
      <fieldset class="background-position" id="background-position">
        <legend>The picture fills the window. When it is taller than the window, show its</legend>
        ${POSITIONS.map(
          (p) => `<label><input type="radio" name="background-position" value="${p.value}" ${p.value === backgroundPosition() ? "checked" : ""} /> ${p.label.toLowerCase()}</label>`,
        ).join("")}
      </fieldset>
      <fieldset class="background-position" id="background-transparency">
        <legend>Over the picture, the pages' content has</legend>
        ${TRANSPARENCIES.map(
          (t) => `<label><input type="radio" name="background-transparency" value="${t.value}" ${t.value === backgroundTransparency() ? "checked" : ""} /> ${t.label.toLowerCase()}</label>`,
        ).join("")}
      </fieldset>
      <fieldset class="background-position" id="texture">
        <legend>The header, and the veil over the picture, have the texture</legend>
        ${TEXTURES.map(
          (t) => `<label><input type="radio" name="texture" value="${t.value}" ${t.value === texture() ? "checked" : ""} /> ${t.label.toLowerCase()}</label>`,
        ).join("")}
      </fieldset>
      ${backgroundChoicesHtml()}
      <p class="profile-subtitle background-credits" id="background-credit">${backgroundCreditHtml(background())}</p>
      <span id="profile-background-status" class="profile-subtitle" role="status"></span>
    </section>

    <section class="profile-section">
      <div class="profile-section__heading">
        <div>
          <h2>Badges</h2>
          <p class="profile-subtitle">How the studies' badges look, here and in the mobile app, on all your devices:
            their shine is the expected score's tier, their piece the expected evaluation's.</p>
        </div>
      </div>
      <div class="profile-prefs">
        <fieldset class="profile-pref">
          <legend>Shine</legend>
          ${SHINES.map((s) => `<label title="${escapeHtml(s.title)}"><input type="radio" name="badge-shine" value="${s.value}" ${s.value === badgeShine() ? "checked" : ""} /> ${s.label}</label>`).join("")}
        </fieldset>
        <fieldset class="profile-pref">
          <legend>Icons</legend>
          ${ICONS.map((i) => `<label title="${escapeHtml(i.title)}"><input type="radio" name="badge-icons" value="${i.value}" ${i.value === badgeIcons() ? "checked" : ""} /> ${i.label}</label>`).join("")}
        </fieldset>
      </div>
      ${badgeMatrix()}
      <span id="profile-prefs-status" class="profile-subtitle" role="status"></span>
    </section>

    <section class="profile-section">
      <div class="profile-section__heading">
        <div>
          <h2>Privacy</h2>
          <p class="profile-subtitle">Your shared studies stay on the Community page and can still be browsed and imported;
            only your name is hidden. Your public profile is hidden too.</p>
        </div>
      </div>
      <label class="study-share profile-anonymous">
        <input type="checkbox" id="profile-anonymous" ${profile.anonymous ? "checked" : ""} />
        Appear as anonymous in the community
      </label>
      <span id="profile-anonymous-status" class="profile-subtitle" role="status"></span>
    </section>

    <section class="profile-section">
      <div class="profile-section__heading">
        <div>
          <h2>Storage</h2>
          <p class="profile-subtitle">Opening Explorer answers and Stockfish evaluations are kept in this browser, so they
            aren't asked or calculated twice. With server storage, they are also kept on the server, shared with the other
            accounts that have it: they follow you across devices and survive clearing the browser.</p>
        </div>
      </div>
      <label class="study-share profile-anonymous${profile.serverCache.allowed ? "" : " profile-option--unavailable"}">
        <input type="checkbox" id="profile-server-cache" ${profile.serverCache.enabled ? "checked" : ""} ${profile.serverCache.allowed ? "" : "disabled"} />
        Keep Stockfish and Explorer data on the server
      </label>
      ${
        profile.serverCache.allowed
          ? ""
          : `<p class="profile-subtitle">Server storage is available on request: email <a href="mailto:contact@lirep.org">contact@lirep.org</a>.</p>`
      }
      <p id="profile-cache-size" class="profile-subtitle"></p>
      <span id="profile-server-cache-status" class="profile-subtitle" role="status"></span>
    </section>

    <section class="profile-section profile-delete">
      <div class="profile-section__heading">
        <h2>Account</h2>
      </div>
      <a class="btn btn-secondary" href="/auth/logout">Log out</a>
      <button id="delete-account-btn" class="btn btn-danger" type="button">Delete account</button>
      <span id="delete-account-status" class="profile-subtitle" role="status"></span>
    </section>
  `;
}

function bindDeleteAccount(username: string): void {
  const button = document.getElementById("delete-account-btn") as HTMLButtonElement | null;
  const status = document.getElementById("delete-account-status");
  if (!button || !status) return;
  button.addEventListener("click", async () => {
    const typed = window.prompt(
      `This permanently deletes your Lirep account: your studies, their games, your practice history and your forum posts. ` +
        `It cannot be undone; export any study you want to keep first.\n\nType your username (${username}) to confirm:`,
    );
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== username.toLowerCase()) {
      status.textContent = "The username didn't match; nothing was deleted.";
      return;
    }
    button.disabled = true;
    status.textContent = "Deleting…";
    try {
      const res = await sendJson("/api/account", "DELETE", { confirm: typed });
      checked(res);
      window.location.href = "/";
    } catch (err) {
      button.disabled = false;
      status.textContent = failure("Could not delete the account.", err);
    }
  });
}

function bindServerCacheToggle(): void {
  const input = document.getElementById("profile-server-cache") as HTMLInputElement | null;
  const status = document.getElementById("profile-server-cache-status");
  if (!input || !status || input.disabled) return;
  input.addEventListener("change", async () => {
    const wanted = input.checked;
    input.disabled = true;
    try {
      const res = await sendJson("/api/profile/server-cache", "PUT", { enabled: wanted });
      checked(res);
      status.textContent = wanted
        ? "Your Stockfish and Explorer data is now also kept on the server."
        : "Your Stockfish and Explorer data is now kept in this browser only.";
    } catch (err) {
      input.checked = !wanted;
      status.textContent = failure("Could not change this setting.", err);
    } finally {
      input.disabled = false;
    }
  });
}

// The server cache's total size, shared by the accounts with server storage.
async function showCacheSize(): Promise<void> {
  const el = document.getElementById("profile-cache-size");
  if (!el) return;
  try {
    const res = await api("/api/cache/size");
    if (!res.ok) return;
    const size = (await res.json()) as { bytes: number; explorerEntries: number; evaluations: number };
    const mb = size.bytes / 1e6;
    el.textContent =
      `Server cache: ${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB in all ` +
      `(${size.explorerEntries.toLocaleString()} Explorer answers, ${size.evaluations.toLocaleString()} Stockfish evaluations).`;
  } catch {
    // The size is only informative.
  }
}

// Every badge, as the choices make them look: a row per tier of the expected
// score (White's and Black's thresholds), a column per piece of the expected
// evaluation (for the studied side). Built from scoreTiers.ts.
function badgeMatrix(): string {
  const pct = (white: number, side: "white" | "black") => `${tierThreshold(white, side)}%`;
  const lowest = TIERS[TIERS.length - 1].white;
  const tierRange = (i: number) =>
    i < TIERS.length ? `${pct(TIERS[i].white, "white")} / ${pct(TIERS[i].white, "black")} or more` : `under ${pct(lowest, "white")} / ${pct(lowest, "black")}`;
  const pieceRange = (i: number) =>
    i < PIECES.length - 1 ? `+${PIECES[i].from.toFixed(2)} or more` : `under +${PIECES[i - 1].from.toFixed(2)}`;
  const tiers = [...TIERS.map((t) => t.tier), "none" as const];
  const head = PIECES.map((p, i) => `<th scope="col">${p.label}<span class="badge-matrix__range">${pieceRange(i)}</span></th>`).join("");
  const rows = tiers
    .map(
      (tier, i) => `<tr>
        <th scope="row">${TIER_LABELS[tier]}<span class="badge-matrix__range">${tierRange(i)}</span></th>
        ${PIECES.map((p) => `<td title="${TIER_LABELS[tier]} ${p.label}">${pieceBadgeHtml(tier, "", p.piece)}</td>`).join("")}
      </tr>`,
    )
    .join("");
  return `<div class="badge-matrix" aria-label="Preview of every badge">
    <table>
      <thead><tr><th scope="col" class="badge-matrix__corner">Expected score <span class="badge-matrix__range">White / Black</span>
        <span class="badge-matrix__corner-sep">×</span> evaluation <span class="badge-matrix__range">for your side</span></th>${head}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

// The badges' look: applied at once, the preview included.
function bindBadgePrefs(): void {
  const status = document.getElementById("profile-prefs-status");
  document.querySelector(".profile-prefs")?.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const saved =
      input.name === "badge-shine" ? setBadgePrefs({ shine: input.value as BadgeShine })
      : input.name === "badge-icons" ? setBadgePrefs({ icons: input.value as BadgeIcons })
      : null;
    if (saved && status) status.textContent = (await saved) ? "" : "Shown in this browser, but not saved with your account. Please try again.";
  });
}

// The chosen picture's author and source (all are free of rights).
function backgroundCreditHtml(value: string): string {
  if (value === DAY_AND_NIGHT) {
    return `Delicate Arch, Arches National Park: by the National Park Service, free of rights — ${DAY_PHASES.map(
      (p) => `<a href="${p.source}" target="_blank" rel="noopener noreferrer">${p.label.toLowerCase()}</a>`,
    ).join(", ")}`;
  }
  const picture = PICTURES.find((p) => p.value === value);
  if (!picture) return "";
  return `${escapeHtml(picture.label)}: ${escapeHtml(picture.credit)}, free of rights —
    <a href="${picture.source}" target="_blank" rel="noopener noreferrer">source</a>`;
}

// The background is chosen in two steps: a category (no picture, one of
// the site's themes, or a picture of your own), then, under the categories,
// one of that category's pictures. Day and night, the Delicate Arch by the
// hour, is with the Desert's.
type BackgroundCategory = "none" | (typeof THEMES)[number] | "own";

const CATEGORIES: { value: BackgroundCategory; label: string }[] = [
  { value: "none", label: "None" },
  ...THEMES.map((theme) => ({ value: theme, label: theme })),
  { value: "own", label: "Your own" },
];
const DAY_AND_NIGHT_THEME: BackgroundCategory = "Desert";

function categoryOf(value: string): BackgroundCategory {
  if (value === "none") return "none";
  if (value === DAY_AND_NIGHT) return DAY_AND_NIGHT_THEME;
  return PICTURES.find((p) => p.value === value)?.theme ?? "own";
}

/** A category's pictures (for "none", the one choice of no picture; for
 * "own", the field for its address). */
function backgroundListHtml(category: BackgroundCategory): string {
  const current = background();
  const card = (value: string, label: string, thumb: string | null) => `
    <label class="background-choice">
      <input type="radio" name="background" value="${escapeHtml(value)}" ${value === current ? "checked" : ""} />
      <span class="background-choice__thumb" aria-hidden="true"${thumb ? ` style="background-image:url('${thumb}')"` : ""}></span>
      <span class="background-choice__name">${escapeHtml(label)}</span>
    </label>`;
  if (category === "none") return `<div class="background-choices__row">${card("none", "No picture", null)}</div>`;
  if (category === "own") {
    return `
      ${isOwnPicture(current) ? `<div class="background-choices__row">${card(current, "Your own", current)}</div>` : ""}
      <form id="background-own" class="background-own">
        <label for="background-own-url">The picture's address</label>
        <input id="background-own-url" type="url" inputmode="url" placeholder="https://…" maxlength="500"
          value="${isOwnPicture(current) ? escapeHtml(current) : ""}" />
        <button class="btn btn-secondary" type="submit">Use it</button>
      </form>`;
  }
  return `<div class="background-choices__row">
      ${category === DAY_AND_NIGHT_THEME ? card(DAY_AND_NIGHT, "Day and night", `/backgrounds/arch-${dayPhase()}-thumb.webp`) : ""}
      ${PICTURES.filter((p) => p.theme === category).map((p) => card(p.value, p.label, `/backgrounds/${p.value}-thumb.webp`)).join("")}
    </div>`;
}

// The categories, the one of the picture in use open, and its pictures.
function backgroundChoicesHtml(): string {
  const open = categoryOf(background());
  return `
    <div class="background-choices" id="background-choices">
      <fieldset class="background-categories" aria-label="Background: category">
        ${CATEGORIES.map(
          (c) => `<label class="background-category${c.value === open ? " background-category--in-use" : ""}">
            <input type="radio" name="background-category" value="${c.value}" ${c.value === open ? "checked" : ""} />${c.label}
          </label>`,
        ).join("")}
      </fieldset>
      <fieldset class="background-list" id="background-list" aria-label="Background: picture">${backgroundListHtml(open)}</fieldset>
    </div>`;
}

// The background: applied at once, to this page too.
function bindBackground(): void {
  const status = document.getElementById("profile-background-status");
  const report = (saved: boolean) => {
    if (status) status.textContent = saved ? "" : "Shown in this browser, but not saved with your account. Please try again.";
  };
  const choices = document.getElementById("background-choices");
  const list = document.getElementById("background-list") as HTMLElement;
  const credit = document.getElementById("background-credit") as HTMLElement;
  // The picture in use changed: its credit, and which category it is in.
  const chosen = async (value: string) => {
    const saved = setBackground(value);
    credit.innerHTML = backgroundCreditHtml(value);
    for (const input of choices?.querySelectorAll<HTMLInputElement>('input[name="background-category"]') ?? []) {
      input.parentElement?.classList.toggle("background-category--in-use", input.value === categoryOf(value));
    }
    report(await saved);
  };
  choices?.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.name === "background") {
      void chosen(input.value);
    } else if (input.name === "background-category") {
      // A category only opens its pictures: nothing is chosen yet.
      list.innerHTML = backgroundListHtml(input.value as BackgroundCategory);
      if (status) status.textContent = "";
    }
  });
  choices?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = (document.getElementById("background-own-url") as HTMLInputElement).value.trim();
    if (!/^https:\/\/[^\s"'()\\<>]+$/.test(url) || url.length > 500) {
      if (status) status.textContent = "Give the picture's address, starting with https://.";
      return;
    }
    await chosen(url);
    list.innerHTML = backgroundListHtml("own");
  });
  document.getElementById("background-position")?.addEventListener("change", async (e) => {
    report(await setBackgroundPosition((e.target as HTMLInputElement).value as BackgroundPosition));
  });
  document.getElementById("background-transparency")?.addEventListener("change", async (e) => {
    report(await setBackgroundTransparency((e.target as HTMLInputElement).value as BackgroundTransparency));
  });
  document.getElementById("texture")?.addEventListener("change", async (e) => {
    report(await setTexture((e.target as HTMLInputElement).value as Texture));
  });
}

// The site's colours: applied at once, all over the page.
function bindPalette(): void {
  const status = document.getElementById("profile-palette-status");
  document.querySelector(".palette-choices")?.addEventListener("change", async (e) => {
    const saved = await setPalette((e.target as HTMLInputElement).value as Palette);
    if (status) status.textContent = saved ? "" : "Shown in this browser, but not saved with your account. Please try again.";
  });
}

function bindAnonymousToggle(): void {
  const input = document.getElementById("profile-anonymous") as HTMLInputElement | null;
  const status = document.getElementById("profile-anonymous-status");
  if (!input || !status) return;
  input.addEventListener("change", async () => {
    const wanted = input.checked;
    input.disabled = true;
    try {
      const res = await sendJson("/api/profile/anonymous", "PUT", { anonymous: wanted });
      checked(res);
      status.textContent = wanted ? "You now appear as anonymous." : "Your name is shown again.";
    } catch (err) {
      input.checked = !wanted;
      status.textContent = failure("Could not change this setting.", err);
    } finally {
      input.disabled = false;
    }
  });
}

async function init(): Promise<void> {
  const me = await fetchMe();
  renderAuthArea(me);

  const main = document.getElementById("profile-main");
  if (!main) return;

  if (!me.authenticated) {
    renderSignedOut(main, "see your profile");
    return;
  }

  try {
    const profileRes = await api("/api/profile");
    if (!profileRes.ok) {
      renderSignedOut(main, "see your profile");
      return;
    }
    const profile: ProfileResponse = await profileRes.json();
    renderProfile(main, profile);
    bindPalette();
    bindBackground();
    bindBadgePrefs();
    bindAnonymousToggle();
    bindServerCacheToggle();
    void showCacheSize();
    bindDeleteAccount(profile.username);
  } catch {
    renderSignedOut(main, "see your profile");
  }
}

init();
