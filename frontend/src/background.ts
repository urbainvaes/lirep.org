import { sendJson } from "./api";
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
//
// The picture fills the window, so one taller than the window is cropped:
// which part of it shows (its top, its middle or its bottom) is a choice
// too, kept and saved the same way, as --bg-y.

export const THEMES = ["Space", "Desert", "Mountains", "Forest", "Sea", "Cities"] as const;

export interface BackgroundPicture {
  value: string;
  label: string;
  theme: (typeof THEMES)[number];
  credit: string;
  source: string;
}

export const PICTURES: BackgroundPicture[] = [
  { value: "carina", label: "Cosmic Cliffs", theme: "Space", credit: "NASA, ESA, CSA, STScI", source: "https://images.nasa.gov/details/carina_nebula" },
  { value: "chamaeleon", label: "Chamaeleon I cloud", theme: "Space", credit: "NASA, ESA, CSA", source: "https://commons.wikimedia.org/wiki/File:Chamaeleon_I_Molecular_Cloud_(NIRCam_Image)_01.jpg" },
  { value: "milky-way-centre", label: "Centre of the Milky Way", theme: "Space", credit: "NASA/JPL-Caltech/ESA/CXC/STScI", source: "https://commons.wikimedia.org/wiki/File:Center_of_the_Milky_Way_Galaxy_IV_%E2%80%93_Composite.jpg" },
  { value: "milky-way-infrared", label: "Milky Way in infrared", theme: "Space", credit: "NASA/JPL-Caltech", source: "https://commons.wikimedia.org/wiki/File:Milky_Way_IR_Spitzer.jpg" },
  { value: "dunes", label: "Death Valley", theme: "Desert", credit: "Lisa Ann Yount, CC0", source: "https://commons.wikimedia.org/wiki/File:Death_Valley_dunes_(23802298723).jpg" },
  { value: "valley-from-space", label: "Monument Valley from space", theme: "Desert", credit: "NASA Earth Observatory (Landsat 8)", source: "https://commons.wikimedia.org/wiki/File:Monument_Valley_Landsat_8.jpg" },
  { value: "sea-of-dunes", label: "Sea of dunes", theme: "Desert", credit: "Chiara Ferroni, CC0", source: "https://commons.wikimedia.org/wiki/File:Sea_of_dunes_(Unsplash).jpg" },
  { value: "utah-dunes", label: "Utah dunes", theme: "Desert", credit: "Bureau of Land Management", source: "https://commons.wikimedia.org/wiki/File:Utah_Dunes_Landscape_-_West_Desert_District.jpg" },
  { value: "grand-canyon", label: "Grand Canyon at sunset", theme: "Desert", credit: "Ashley St. John, CC0", source: "https://commons.wikimedia.org/wiki/File:Sunset_Over_The_Grand_Canyon_(Unsplash).jpg" },
  { value: "hazy-dunes", label: "Dunes in the haze", theme: "Desert", credit: "Joe Mania, CC0", source: "https://commons.wikimedia.org/wiki/File:Desert_Dunes_(Unsplash).jpg" },
  { value: "tetons", label: "Grand Teton", theme: "Mountains", credit: "The People's Internet, CC0", source: "https://commons.wikimedia.org/wiki/File:Grand_Teton_National_Park_Mountains.jpg" },
  { value: "rainier", label: "Mount Rainier", theme: "Mountains", credit: "Caleb Riston, CC0", source: "https://commons.wikimedia.org/wiki/File:Rainier20200906.jpg" },
  { value: "fuji", label: "Mount Fuji", theme: "Mountains", credit: "Romain Guy, CC0", source: "https://commons.wikimedia.org/wiki/File:Mount_Fuji_at_sunset,_March_2025.jpg" },
  { value: "swiss-alps", label: "Swiss Alps", theme: "Mountains", credit: "René Reichelt, CC0", source: "https://commons.wikimedia.org/wiki/File:Great_view_over_the_swiss_alps_(Unsplash).jpg" },
  { value: "lake-reflection", label: "Mountain lake", theme: "Mountains", credit: "Sergei Akulich, CC0", source: "https://commons.wikimedia.org/wiki/File:Mountains_reflected_in_a_lake_(Unsplash).jpg" },
  { value: "matterhorn", label: "Matterhorn", theme: "Mountains", credit: "narya, CC0", source: "https://commons.wikimedia.org/wiki/File:Matterhorn_suisse.jpg" },
  { value: "italian-alps", label: "Italian Alps", theme: "Mountains", credit: "Radek Vebr, CC0", source: "https://commons.wikimedia.org/wiki/File:Alps,_Italy_(Unsplash).jpg" },
  { value: "moraine-lake", label: "Moraine Lake", theme: "Mountains", credit: "Ezra Jeffrey, CC0", source: "https://commons.wikimedia.org/wiki/File:Snow_covered_mountain_peaks_in_Moraine_Lake_(Unsplash).jpg" },
  { value: "autumn-forest", label: "Autumn forest", theme: "Forest", credit: "Martin Vorel, CC0", source: "https://commons.wikimedia.org/wiki/File:Autumn_Forest_Wet_Bark.jpg" },
  { value: "ivy-woods", label: "Ivy woods", theme: "Forest", credit: "Melinda Pack, CC0", source: "https://commons.wikimedia.org/wiki/File:Ivy_woods_(Unsplash).jpg" },
  { value: "misty-conifers", label: "Misty conifers", theme: "Forest", credit: "Jon Flobrant, CC0", source: "https://commons.wikimedia.org/wiki/File:Misty_coniferous_forest_on_a_slope_(Unsplash).jpg" },
  { value: "beech-ferns", label: "Beech and ferns", theme: "Forest", credit: "W.carter, CC0", source: "https://commons.wikimedia.org/wiki/File:Beech_and_ferns_in_Gullmarsskogen.jpg" },
  { value: "autumn-pines", label: "Autumn pines", theme: "Forest", credit: "Anthony Gotter, CC0", source: "https://commons.wikimedia.org/wiki/File:Autumn_forest_on_a_slope_(Unsplash).jpg" },
  { value: "forest-road", label: "Forest road", theme: "Forest", credit: "Jake Melara, CC0", source: "https://commons.wikimedia.org/wiki/File:Road_in_a_pine_forest_(Unsplash).jpg" },
  { value: "snowy-road", label: "Snowy forest road", theme: "Forest", credit: "George Chernilevsky", source: "https://commons.wikimedia.org/wiki/File:Forest_road_Slavne_2017_BW_G9.jpg" },
  { value: "foggy-pines", label: "Foggy pines", theme: "Forest", credit: "Vadim Sherbakov, CC0", source: "https://commons.wikimedia.org/wiki/File:Foggy_pine_(Unsplash).jpg" },
  { value: "rialto-sunset", label: "Rialto sunset", theme: "Sea", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Orange_sunset_sea_stack_rialto_beach_d_archuleta_2015_(23130458035).jpg" },
  { value: "rialto-waves", label: "Rialto waves", theme: "Sea", credit: "Olympic National Park", source: "https://commons.wikimedia.org/wiki/File:Waves_breaking_tides_sea_stack_ocean_rialto_beach_d_archuleta_march_06_2015_(17287769136).jpg" },
  { value: "horizon", label: "Horizon", theme: "Sea", credit: "Colin Maynard, CC0", source: "https://commons.wikimedia.org/wiki/File:Ocean_view_towards_the_pale_yellow_horizon_(Unsplash).jpg" },
  { value: "breaking-wave", label: "Breaking wave", theme: "Sea", credit: "Jeremy Bishop, CC0", source: "https://commons.wikimedia.org/wiki/File:Sea_spray_and_waves_(Unsplash).jpg" },
  { value: "seaside-cliffs", label: "Seaside cliffs", theme: "Sea", credit: "Josh Aarons, CC0", source: "https://commons.wikimedia.org/wiki/File:Seaside_Cliffs_(Unsplash).jpg" },
  { value: "green-cliff", label: "Green cliff", theme: "Sea", credit: "Blair Fraser, CC0", source: "https://commons.wikimedia.org/wiki/File:Green_Cliff_Calm_Sea_(Unsplash).jpg" },
  { value: "lighthouse", label: "Lighthouse under the Milky Way", theme: "Sea", credit: "Robert Wiedemann, CC0", source: "https://commons.wikimedia.org/wiki/File:LIGHTHOUSE_between_Milkyway_(Unsplash).jpg" },
  { value: "hong-kong-harbour", label: "Hong Kong harbour", theme: "Cities", credit: "Timon Studler, CC0", source: "https://commons.wikimedia.org/wiki/File:Hongkong_(Unsplash).jpg" },
  { value: "hong-kong-night", label: "Hong Kong at night", theme: "Cities", credit: "Joseph Chan, CC0", source: "https://commons.wikimedia.org/wiki/File:Density_1_(Unsplash).jpg" },
  { value: "shanghai-night", label: "Shanghai at night", theme: "Cities", credit: "Larry Qian, CC0", source: "https://commons.wikimedia.org/wiki/File:Shanghai_Lujiazui_night_skyline_2017_-_Flickr.jpg" },
  { value: "shanghai-day", label: "Shanghai by day", theme: "Cities", credit: "Ermell, CC0", source: "https://commons.wikimedia.org/wiki/File:Shanghai_skyline_waterfront_pudong_5166168_69_70.jpg" },
  { value: "new-york", label: "New York at dusk", theme: "Cities", credit: "srikanta H. U, CC0", source: "https://commons.wikimedia.org/wiki/File:Pink_and_purple_skyline_(Unsplash).jpg" },
  { value: "chicago", label: "Chicago at night", theme: "Cities", credit: "Pedro Lastra, CC0", source: "https://commons.wikimedia.org/wiki/File:Chicago_Lights_(Unsplash).jpg" },
  { value: "rio", label: "Rio de Janeiro", theme: "Cities", credit: "Agustin Diaz Gargiulo, CC0", source: "https://commons.wikimedia.org/wiki/File:Rio_de_Janeiro._Unsplash_7F65HDP0-E0.jpg" },
  { value: "paris", label: "Paris at sunset", theme: "Cities", credit: "Pedro Kümmel, CC0", source: "https://commons.wikimedia.org/wiki/File:Eiffel_Tower_sunset_skyline_(Unsplash).jpg" },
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
export function syncBackground(
  account: { background?: string; backgroundPosition?: string; backgroundTransparency?: string } | undefined,
): void {
  if (!account) return;
  const wanted = isBackground(account.background) ? account.background : "none";
  if (wanted !== background()) keep(wanted);
  const position = isPosition(account.backgroundPosition) ? account.backgroundPosition : DEFAULT_POSITION;
  if (position !== backgroundPosition()) keepPosition(position);
  const transparency = isTransparency(account.backgroundTransparency) ? account.backgroundTransparency : DEFAULT_TRANSPARENCY;
  if (transparency !== backgroundTransparency()) keepTransparency(transparency);
}

/** Which part of a picture taller than the window shows. */
export const POSITIONS = [
  { value: "top", label: "Top" },
  { value: "center", label: "Middle" },
  { value: "bottom", label: "Bottom" },
] as const;

export type BackgroundPosition = (typeof POSITIONS)[number]["value"];

// Must match the inline script in every page's <head>, and the backend's
// PreferencesIn.
const POSITION_KEY = "lirep-background-position";
const DEFAULT_POSITION: BackgroundPosition = "center";
const POSITION_Y: Record<BackgroundPosition, string> = { top: "0%", center: "50%", bottom: "100%" };

function isPosition(value: unknown): value is BackgroundPosition {
  return POSITIONS.some((p) => p.value === value);
}

export function backgroundPosition(): BackgroundPosition {
  try {
    const kept = localStorage.getItem(POSITION_KEY);
    return isPosition(kept) ? kept : DEFAULT_POSITION;
  } catch {
    return DEFAULT_POSITION;
  }
}

function applyPosition(value: BackgroundPosition): void {
  const root = document.documentElement;
  if (value === DEFAULT_POSITION) root.style.removeProperty("--bg-y");
  else root.style.setProperty("--bg-y", POSITION_Y[value]);
}

function keepPosition(value: BackgroundPosition): void {
  try {
    localStorage.setItem(POSITION_KEY, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
  applyPosition(value);
}

/** A choice on the account page: applied at once, and saved with the
 * account (false if that failed). */
export function setBackgroundPosition(value: BackgroundPosition): Promise<boolean> {
  keepPosition(value);
  return sendJson("/api/profile/preferences", "PUT", { backgroundPosition: value }).then((res) => res.ok, () => false);
}

/** Over the picture, what the pages' content sits on: a veil of the page's
 * colour behind the whole column, or (an experiment) the picture itself,
 * with a backing only where text needs one (styles/transparent.css). */
export const TRANSPARENCIES = [
  { value: "veil", label: "On a veil" },
  { value: "full", label: "On the picture itself (experimental)" },
] as const;

export type BackgroundTransparency = (typeof TRANSPARENCIES)[number]["value"];

// Must match the inline script in every page's <head>, and the backend's
// PreferencesIn.
const TRANSPARENCY_KEY = "lirep-background-transparency";
const DEFAULT_TRANSPARENCY: BackgroundTransparency = "veil";

function isTransparency(value: unknown): value is BackgroundTransparency {
  return TRANSPARENCIES.some((t) => t.value === value);
}

export function backgroundTransparency(): BackgroundTransparency {
  try {
    const kept = localStorage.getItem(TRANSPARENCY_KEY);
    return isTransparency(kept) ? kept : DEFAULT_TRANSPARENCY;
  } catch {
    return DEFAULT_TRANSPARENCY;
  }
}

function applyTransparency(value: BackgroundTransparency): void {
  const root = document.documentElement;
  if (value === DEFAULT_TRANSPARENCY) delete root.dataset.transparency;
  else root.dataset.transparency = value;
}

function keepTransparency(value: BackgroundTransparency): void {
  try {
    localStorage.setItem(TRANSPARENCY_KEY, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
  applyTransparency(value);
}

/** A choice on the account page: applied at once, and saved with the
 * account (false if that failed). */
export function setBackgroundTransparency(value: BackgroundTransparency): Promise<boolean> {
  keepTransparency(value);
  return sendJson("/api/profile/preferences", "PUT", { backgroundTransparency: value }).then((res) => res.ok, () => false);
}

/** A choice on the account page: applied at once, and saved with the
 * account (false if that failed). */
export function setBackground(value: string): Promise<boolean> {
  if (!isBackground(value)) return Promise.resolve(false);
  keep(value);
  return sendJson("/api/profile/preferences", "PUT", { background: value }).then((res) => res.ok, () => false);
}

// A choice kept here that isn't offered any more (a picture since taken out
// of the site's) gives way to the default, in this browser's copy too: the
// <head> script would otherwise go on asking for a file that is gone.
const atStart = background();
try {
  const kept = localStorage.getItem(KEY);
  if (kept !== null && kept !== atStart) localStorage.setItem(KEY, atStart);
} catch {
  // Blocked storage: nothing kept to put right.
}
apply(atStart);
applyPosition(backgroundPosition());
applyTransparency(backgroundTransparency());

// Day and night: the next time of the day's photo, when it comes (checked
// every few minutes, so a page left open follows the day).
let shownPhase = dayPhase();
window.setInterval(() => {
  if (background() !== DAY_AND_NIGHT || dayPhase() === shownPhase) return;
  shownPhase = dayPhase();
  apply(DAY_AND_NIGHT);
}, 5 * 60 * 1000);
