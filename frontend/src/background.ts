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

export const THEMES = ["Space", "Desert", "Mountains", "Forest", "Sea"] as const;

export interface BackgroundPicture {
  value: string;
  label: string;
  theme: (typeof THEMES)[number];
  credit: string;
  source: string;
}

export const PICTURES: BackgroundPicture[] = [
  { value: "carina", label: "Cosmic Cliffs", theme: "Space", credit: "NASA, ESA, CSA, STScI", source: "https://images.nasa.gov/details/carina_nebula" },
  { value: "andromeda", label: "Andromeda", theme: "Space", credit: "NASA/JPL-Caltech", source: "https://images.nasa.gov/details/PIA04921" },
  { value: "earthset", label: "Earthset", theme: "Space", credit: "NASA", source: "https://images.nasa.gov/details/art002e021278" },
  { value: "aurora", label: "Aurora", theme: "Space", credit: "NASA", source: "https://images.nasa.gov/details/iss072e159172" },
  { value: "dunes", label: "Death Valley", theme: "Desert", credit: "Lisa Ann Yount, CC0", source: "https://commons.wikimedia.org/wiki/File:Death_Valley_dunes_(23802298723).jpg" },
  { value: "sand-sea", label: "Great Sand Sea", theme: "Desert", credit: "NASA", source: "https://commons.wikimedia.org/wiki/File:ISS-31_Linear_dunes_in_the_Great_Sand_Sea_in_southwest_Egypt.jpg" },
  { value: "monument-valley", label: "Monument Valley", theme: "Desert", credit: "Dawn Armfield, CC0", source: "https://commons.wikimedia.org/wiki/File:Oljato-Monument_Valley,_United_States_(Unsplash_R9S19dOFlcs).jpg" },
  { value: "valley-from-space", label: "Monument Valley from space", theme: "Desert", credit: "NASA Earth Observatory (Landsat 8)", source: "https://commons.wikimedia.org/wiki/File:Monument_Valley_Landsat_8.jpg" },
  { value: "tetons", label: "Grand Teton", theme: "Mountains", credit: "The People's Internet, CC0", source: "https://commons.wikimedia.org/wiki/File:Grand_Teton_National_Park_Mountains.jpg" },
  { value: "rainier", label: "Mount Rainier", theme: "Mountains", credit: "Caleb Riston, CC0", source: "https://commons.wikimedia.org/wiki/File:Rainier20200906.jpg" },
  { value: "fuji", label: "Mount Fuji", theme: "Mountains", credit: "Romain Guy, CC0", source: "https://commons.wikimedia.org/wiki/File:Mount_Fuji_at_sunset,_March_2025.jpg" },
  { value: "forest-sunbeams", label: "Sunbeams", theme: "Forest", credit: "Mount Rainier National Park", source: "https://commons.wikimedia.org/wiki/File:Sunbeam_through_forest,_Nov_2009._(40971ffd2f2046aea4121cc40616f9b3).JPG" },
  { value: "autumn-forest", label: "Autumn forest", theme: "Forest", credit: "Martin Vorel, CC0", source: "https://commons.wikimedia.org/wiki/File:Autumn_Forest_Wet_Bark.jpg" },
  { value: "bamboo", label: "Bamboo grove", theme: "Forest", credit: "Erol Ahmed, CC0", source: "https://commons.wikimedia.org/wiki/File:Arashiyama_Bamboo_Grove_(Unsplash).jpg" },
  { value: "hoh-rainforest", label: "Hoh Rainforest", theme: "Forest", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Hanging_mossy_branch_hoh_rainforest_c_bubar_march_05-2015_(22656700368).jpg" },
  { value: "rialto-sunset", label: "Rialto sunset", theme: "Sea", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Orange_sunset_sea_stack_rialto_beach_d_archuleta_2015_(23130458035).jpg" },
  { value: "rialto-waves", label: "Rialto waves", theme: "Sea", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Waves_breaking_tides_sea_stack_ocean_rialto_beach_d_archuleta_march_06_2015_(17287769136).jpg" },
  { value: "horizon", label: "Horizon", theme: "Sea", credit: "Colin Maynard, CC0", source: "https://commons.wikimedia.org/wiki/File:Ocean_view_towards_the_pale_yellow_horizon_(Unsplash).jpg" },
  { value: "great-wave", label: "The Great Wave", theme: "Sea", credit: "Katsushika Hokusai", source: "https://commons.wikimedia.org/wiki/File:Tsunami_by_hokusai_19th_century.jpg" },
  { value: "tropical-beach", label: "Tropical beach", theme: "Sea", credit: "Government of the US Virgin Islands", source: "https://commons.wikimedia.org/wiki/File:USVI_IMG_5420_-_Serene_tropical_beach_with_palm_trees_swaying_gently_on_a_sandy_shore_turquoise_waters_lapping_at_the_coast_under_an_overcast_sky.jpg" },
  { value: "ripples", label: "Ripples", theme: "Sea", credit: "Tim Marshall, CC0", source: "https://commons.wikimedia.org/wiki/File:Ocean_waves_rippling_(Unsplash).jpg" },
];


/** "Day and night": Delicate Arch, a photo for each time of the day, by
 * the local hour (dawn from 5, day from 8, dusk from 17, night from 21).
 * Each page picks its photo as it opens (its <head> script too), and
 * changes it when the hour moves to the next one. */
export const DAY_AND_NIGHT = "daytime";

export type DayPhase = "dawn" | "day" | "dusk" | "night";

export const DAY_PHASES: { phase: DayPhase; label: string; credit: string; source: string }[] = [
  { phase: "dawn", label: "Dawn", credit: "Arches National Park", source: "https://commons.wikimedia.org/wiki/File:Cloudy_Sunset_at_Delicate_Arch_(8520706358).jpg" },
  { phase: "day", label: "Day", credit: "Arches National Park", source: "https://commons.wikimedia.org/wiki/File:Delicate_Arch_(8206294616).jpg" },
  { phase: "dusk", label: "Dusk", credit: "Arches National Park", source: "https://commons.wikimedia.org/wiki/File:Delicate_Arch_Sunset_(8406472644).jpg" },
  { phase: "night", label: "Night", credit: "National Park Service", source: "https://commons.wikimedia.org/wiki/File:Arches_National_Park_Delicate_Arch_at_night.jpg" },
];

/** The time of the day at this hour (0–23), as the <head> script reckons
 * it too. */
export function dayPhase(hour = new Date().getHours()): DayPhase {
  return hour >= 21 || hour < 5 ? "night" : hour < 8 ? "dawn" : hour < 17 ? "day" : "dusk";
}

// Must match the inline script in every page's <head>, and the backend's
// PreferencesIn: an address that can go into url("…") as is.
const KEY = "lirep-background";
// Without a choice in this browser (a visitor without an account, or before
// /api/me answers): the Grand Teton, as a new account has (the backend's
// NEW_ACCOUNT_PREFERENCES). "None" is kept as a choice of its own.
const DEFAULT = "tetons";
const URL_PATTERN = /^https:\/\/[^\s"'()\\<>]+$/;

/** "none", a picture's value, or an https:// address. */
export function isBackground(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value === "none" ||
      value === DAY_AND_NIGHT ||
      PICTURES.some((p) => p.value === value) ||
      (value.length <= 500 && URL_PATTERN.test(value)))
  );
}

export function isOwnPicture(value: string): boolean {
  return value.startsWith("https://");
}

export function background(): string {
  try {
    const kept = localStorage.getItem(KEY);
    return isBackground(kept) ? kept : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function imageUrl(value: string): string | null {
  if (value === "none") return null;
  if (value === DAY_AND_NIGHT) return `/backgrounds/arch-${dayPhase()}.webp`;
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
    localStorage.setItem(KEY, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
  apply(value);
}

/** The account's preference, from /api/me: it replaces this browser's copy.
 * An account without one (one from before the default) has none. */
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

// Day and night: the next time of the day's photo, when it comes (checked
// every few minutes, so a page left open follows the day).
let shownPhase = dayPhase();
window.setInterval(() => {
  if (background() !== DAY_AND_NIGHT || dayPhase() === shownPhase) return;
  shownPhase = dayPhase();
  apply(DAY_AND_NIGHT);
}, 5 * 60 * 1000);
