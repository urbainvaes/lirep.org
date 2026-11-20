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

export interface BackgroundPicture {
  value: string;
  label: string;
  theme: "Chess" | "Space" | "Desert" | "Mountains" | "Sea";
  credit: string;
  source: string;
}

export const PICTURES: BackgroundPicture[] = [
  { value: "vintage-pieces", label: "Vintage pieces", theme: "Chess", credit: "Lou Levit, CC0", source: "https://commons.wikimedia.org/wiki/File:Vintage_chess_pieces_(Unsplash).jpg" },
  { value: "gold-silver", label: "Gold and silver", theme: "Chess", credit: "The People's Internet, CC0", source: "https://commons.wikimedia.org/wiki/File:Gold-Silver_Chess_Set.jpg" },
  { value: "carina", label: "Cosmic Cliffs", theme: "Space", credit: "NASA, ESA, CSA, STScI", source: "https://images.nasa.gov/details/carina_nebula" },
  { value: "andromeda", label: "Andromeda", theme: "Space", credit: "NASA/JPL-Caltech", source: "https://images.nasa.gov/details/PIA04921" },
  { value: "earthset", label: "Earthset", theme: "Space", credit: "NASA", source: "https://images.nasa.gov/details/art002e021278" },
  { value: "aurora", label: "Aurora", theme: "Space", credit: "NASA", source: "https://images.nasa.gov/details/iss072e159172" },
  { value: "dunes", label: "Death Valley", theme: "Desert", credit: "Lisa Ann Yount, CC0", source: "https://commons.wikimedia.org/wiki/File:Death_Valley_dunes_(23802298723).jpg" },
  { value: "sand-sea", label: "Great Sand Sea", theme: "Desert", credit: "NASA", source: "https://commons.wikimedia.org/wiki/File:ISS-31_Linear_dunes_in_the_Great_Sand_Sea_in_southwest_Egypt.jpg" },
  { value: "tetons", label: "Grand Teton", theme: "Mountains", credit: "The People's Internet, CC0", source: "https://commons.wikimedia.org/wiki/File:Grand_Teton_National_Park_Mountains.jpg" },
  { value: "rainier", label: "Mount Rainier", theme: "Mountains", credit: "Caleb Riston, CC0", source: "https://commons.wikimedia.org/wiki/File:Rainier20200906.jpg" },
  { value: "rialto-sunset", label: "Rialto sunset", theme: "Sea", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Orange_sunset_sea_stack_rialto_beach_d_archuleta_2015_(23130458035).jpg" },
  { value: "rialto-waves", label: "Rialto waves", theme: "Sea", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Waves_breaking_tides_sea_stack_ocean_rialto_beach_d_archuleta_march_06_2015_(17287769136).jpg" },
  { value: "horizon", label: "Horizon", theme: "Sea", credit: "Colin Maynard, CC0", source: "https://commons.wikimedia.org/wiki/File:Ocean_view_towards_the_pale_yellow_horizon_(Unsplash).jpg" },
];

export const THEMES = ["Chess", "Space", "Desert", "Mountains", "Sea"] as const;

// Must match the inline script in every page's <head>, and the backend's
// PreferencesIn: an address that can go into url("…") as is.
const KEY = "lirep-background";
const URL_PATTERN = /^https:\/\/[^\s"'()\\<>]+$/;

/** "none", a picture's value, or an https:// address. */
export function isBackground(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value === "none" || PICTURES.some((p) => p.value === value) || (value.length <= 500 && URL_PATTERN.test(value)))
  );
}

export function isOwnPicture(value: string): boolean {
  return value.startsWith("https://");
}

export function background(): string {
  try {
    const kept = localStorage.getItem(KEY);
    return isBackground(kept) ? kept : "none";
  } catch {
    return "none";
  }
}

function imageUrl(value: string): string | null {
  if (value === "none") return null;
  return isOwnPicture(value) ? value : `/backgrounds/${value}.webp`;
}

function apply(value: string): void {
  const root = document.documentElement;
  const url = imageUrl(value);
  if (url === null) {
    delete root.dataset.background;
    root.style.removeProperty("--bg-image");
  } else {
    root.dataset.background = "";
    root.style.setProperty("--bg-image", `url("${url}")`);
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
  apply(value);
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

apply(background());
