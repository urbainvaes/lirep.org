// The site's colours, chosen on the account page (Colours) and saved with
// the account (/api/profile/preferences), like the badges' look
// (badgePrefs.ts); this browser keeps a copy, applied at once (also by an
// inline script in every page's <head>, so there is no flash), before the
// account's arrives with /api/me (syncPalette). Each palette tints the
// backgrounds and the text, in the light and the dark theme alike.
// Applied as <html data-palette="…">, absent for the default (blue);
// style.css has each palette's colours.

export type Palette = "blue" | "grey" | "green" | "red" | "teal" | "purple";

/** Each palette's name, and the colours its swatch shows: the panel's and
 * the text's, in the dark theme then the light. */
export const PALETTES: { value: Palette; label: string; dark: [string, string]; light: [string, string] }[] = [
  { value: "blue", label: "Blue", dark: ["#1f242c", "#b8c0cc"], light: ["#f8fafc", "#434b57"] },
  { value: "grey", label: "Grey", dark: ["#262421", "#bababa"], light: ["#ffffff", "#4d4d4d"] },
  { value: "green", label: "Green", dark: ["#1f2621", "#b9c4bb"], light: ["#f9fbf8", "#444d46"] },
  { value: "teal", label: "Teal", dark: ["#1c2627", "#b5c5c6"], light: ["#f7fbfb", "#404d4e"] },
  { value: "red", label: "Red", dark: ["#281f20", "#cbbcbd"], light: ["#fcf8f8", "#554446"] },
  { value: "purple", label: "Purple", dark: ["#241f2b", "#c1bacb"], light: ["#faf8fc", "#4a4356"] },
];

// Must match the inline script in every page's <head>.
const KEY = "lirep-palette";
const DEFAULT: Palette = "blue";

// The browser's bar (<meta name="theme-color">): the header's colour, in
// the light theme then the dark.
const THEME_COLORS: Record<Palette, [string, string]> = {
  blue: ["#dce2ea", "#262c35"],
  grey: ["#e4e1dd", "#2e2a24"],
  green: ["#dce4dc", "#262e28"],
  teal: ["#d8e4e4", "#232e30"],
  red: ["#e8dbdb", "#312527"],
  purple: ["#e1dbea", "#2b2534"],
};

function known(value: unknown): Palette | null {
  return PALETTES.find((p) => p.value === value)?.value ?? null;
}

export function palette(): Palette {
  try {
    return known(localStorage.getItem(KEY)) ?? DEFAULT;
  } catch {
    return known(document.documentElement.dataset.palette) ?? DEFAULT;
  }
}

function apply(value: Palette): void {
  const root = document.documentElement;
  if (value === DEFAULT) delete root.dataset.palette;
  else root.dataset.palette = value;
  const [light, dark] = THEME_COLORS[value];
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = meta.media.includes("light") ? light : dark;
  }
}

// This browser's copy, applied.
function keep(value: Palette): void {
  try {
    if (value === DEFAULT) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
  apply(value);
}

/** The account's preference, from /api/me: it replaces this browser's copy.
 * An account without one has the default. */
export function syncPalette(account: { palette?: string } | undefined): void {
  if (!account) return;
  const wanted = known(account.palette) ?? DEFAULT;
  if (wanted !== palette()) keep(wanted);
}

/** A choice on the account page: applied at once, and saved with the
 * account (false if that failed). */
export function setPalette(value: Palette): Promise<boolean> {
  keep(value);
  return fetch("/api/profile/preferences", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ palette: value }),
  }).then((res) => res.ok, () => false);
}

apply(palette());
