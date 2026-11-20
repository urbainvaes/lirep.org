// The page's background picture, chosen on the account page (Background)
// and saved with the account (/api/profile/preferences), like the colours
// (palette.ts); this browser keeps a copy, applied at once (also by an
// inline script in every page's <head>, so there is no flash), before the
// account's arrives with /api/me (syncBackground). Either one of the site's
// own pictures (public/backgrounds, see its CREDITS.md: all free of rights)
// or an https:// address of your own. Applied as <html data-background>
// with the picture in --bg-image; style.css shows it whole at the sides and
// behind the content column through a veil of the page's colour, so the
// text stays readable.

import { applyBackground, isBackground } from "./backgroundPictures";

export { isOwnPicture, PICTURES, THEMES } from "./backgroundPictures";

// Must match the inline script in every page's <head>.
const KEY = "lirep-background";

export function background(): string {
  try {
    const kept = localStorage.getItem(KEY);
    return isBackground(kept) ? kept : "none";
  } catch {
    return "none";
  }
}

// This browser's copy, applied.
function keep(value: string): void {
  try {
    if (value === "none") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
  applyBackground(value);
}

/** The account's preference, from /api/me: it replaces this browser's copy.
 * An account without one has none. */
export function syncBackground(account: { background?: string } | undefined): void {
  if (!account) return;
  const wanted = isBackground(account.background) ? account.background : "none";
  if (wanted !== background()) keep(wanted);
}

/** A choice on the account page: applied at once, and saved with the
 * account (false if that failed). */
export function setBackground(value: string): Promise<boolean> {
  if (!isBackground(value)) return Promise.resolve(false);
  keep(value);
  return fetch("/api/profile/preferences", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ background: value }),
  }).then((res) => res.ok, () => false);
}

applyBackground(background());
