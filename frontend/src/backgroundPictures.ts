// The site's own background pictures (public/backgrounds, see its
// CREDITS.md: all free of rights), by theme, and what a background may be:
// shared by the website's choice (background.ts, saved with the account)
// and the mobile app's (its own, on the device).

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


// An address of your own that can go into CSS's url("…") as is (the
// backend's PreferencesIn checks the same).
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

/** The picture's address, or null for none. */
export function backgroundUrl(value: string): string | null {
  if (value === "none") return null;
  return isOwnPicture(value) ? value : `/backgrounds/${value}.webp`;
}

/** Shows `value` behind the page: <html data-background>, the picture in
 * --bg-image (style.css lays it out). */
export function applyBackground(value: string): void {
  const root = document.documentElement;
  const url = backgroundUrl(value);
  if (url === null) {
    delete root.dataset.background;
    root.style.removeProperty("--bg-image");
  } else {
    root.dataset.background = "";
    root.style.setProperty("--bg-image", `url("${url}")`);
  }
}
