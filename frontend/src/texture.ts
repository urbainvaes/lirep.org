import { sendJson } from "./api";
// A texture on the site's header and on the background picture's veil,
// chosen on the account page (Background) and saved with the account
// (/api/profile/preferences), like the colours (palette.ts) and the picture
// (background.ts); this browser keeps a copy, applied at once (also by an
// inline script in every page's <head>, so there is no flash), before the
// account's arrives with /api/me (syncTexture). Applied as
// <html data-texture="…">, absent for none; styles/textures.css draws each.

/** The textures offered. Must match styles/textures.css, and the backend's
 * PreferencesIn. */
export const TEXTURES = [
  { value: "none", label: "None" },
  { value: "grain", label: "Grain" },
  { value: "paper", label: "Paper" },
  { value: "linen", label: "Linen" },
  { value: "chequer", label: "Chequer" },
  { value: "hatching", label: "Hatching" },
  { value: "dots", label: "Dots" },
  { value: "wood", label: "Wood" },
  { value: "snow", label: "Snow" },
] as const;

export type Texture = (typeof TEXTURES)[number]["value"];

// Must match the inline script in every page's <head>.
const KEY = "lirep-texture";
const DEFAULT: Texture = "none";

function known(value: unknown): Texture | null {
  return TEXTURES.find((t) => t.value === value)?.value ?? null;
}

export function texture(): Texture {
  try {
    return known(localStorage.getItem(KEY)) ?? DEFAULT;
  } catch {
    return known(document.documentElement.dataset.texture) ?? DEFAULT;
  }
}

function apply(value: Texture): void {
  const root = document.documentElement;
  if (value === DEFAULT) delete root.dataset.texture;
  else root.dataset.texture = value;
}

// This browser's copy, applied.
function keep(value: Texture): void {
  try {
    if (value === DEFAULT) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
  apply(value);
}

/** The account's preference, from /api/me: it replaces this browser's copy.
 * An account without one has none. */
export function syncTexture(account: { texture?: string } | undefined): void {
  if (!account) return;
  const wanted = known(account.texture) ?? DEFAULT;
  if (wanted !== texture()) keep(wanted);
}

/** A choice on the account page: applied at once, and saved with the
 * account (false if that failed). */
export function setTexture(value: Texture): Promise<boolean> {
  keep(value);
  return sendJson("/api/profile/preferences", "PUT", { texture: value }).then((res) => res.ok, () => false);
}

apply(texture());
