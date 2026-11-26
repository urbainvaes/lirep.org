// Nature sounds while practising: a quiet loop that goes with the
// background picture (public/sounds, see its CREDITS.md), heard only in a
// Practice or Bullet session, nowhere else. Its button is in the session's
// tools (off unless switched on; the choice kept in this browser). A
// browser lets a page play sound only once it has been used, so on a later
// session it starts at the first click or key; it pauses while the page is
// hidden.
//
// By the background: the mountains' birds, the forest's birds by a river,
// the desert's breeze with a few birds (after dark, its night: insects and
// a nightjar), the sea's waves, a soft hum for space; Day and night, birds
// by day and night's at dusk and night; birds without a picture, or with
// one's own.

import { background, DAY_AND_NIGHT, dayPhase, PICTURES } from "./background";

// The key from when they were only birds: the switch kept as it was.
const SOUNDS_KEY = "lirep-bird-sounds";
const VOLUME = 0.3;

type Sound = "birds" | "forest" | "desert" | "night" | "sea" | "space";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function natureSoundsOn(): boolean {
  return read(SOUNDS_KEY) === "on";
}

function setNatureSounds(on: boolean): void {
  try {
    localStorage.setItem(SOUNDS_KEY, on ? "on" : "off");
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
}

// A leaf, the sound's waves beside it (on), crossed out (off).
const ICON = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20c0-8 5-13 13-14-1 8-6 13-13 14z"/><path d="M4 20 11 13"/><path class="nature-sounds-btn__on" d="M19 13a4 4 0 0 1 0 6M21 11a7 7 0 0 1 0 10"/><path class="nature-sounds-btn__off" d="M17 14l5 5M22 14l-5 5"/></svg>`;

/** The session tools' button: nature sounds, on or off. */
export const NATURE_SOUNDS_BUTTON_HTML = `<button id="nature-sounds-btn" class="board-flip-btn nature-sounds-btn" type="button" aria-pressed="false" title="Nature sounds: off" aria-label="Nature sounds">${ICON}</button>`;

/** The loop that goes with the background, at this hour. */
function soundFor(value: string): Sound {
  const night = dayPhase() === "night";
  if (value === DAY_AND_NIGHT) return night || dayPhase() === "dusk" ? "night" : "birds";
  switch (PICTURES.find((p) => p.value === value)?.theme) {
    case "Space":
      return "space";
    case "Desert":
      return night ? "night" : "desert";
    case "Forest":
      return "forest";
    case "Sea":
      return "sea";
    default:
      return "birds";
  }
}

const FILES: Record<Sound, string> = {
  birds: "/sounds/birdsong.mp3",
  forest: "/sounds/forest.mp3",
  desert: "/sounds/desert.mp3",
  night: "/sounds/night.mp3",
  sea: "/sounds/sea.mp3",
  space: "/sounds/space.mp3",
};

let audio: HTMLAudioElement | null = null;

function play(): void {
  if (!natureSoundsOn() || document.hidden) return;
  if (!audio) {
    audio = new Audio(FILES[soundFor(background())]);
    audio.loop = true;
    audio.volume = VOLUME;
  }
  // Refused (no click yet on the page): the next one starts it.
  void audio.play().catch(() => {});
}

function firstUse(): void {
  window.removeEventListener("pointerdown", firstUse, true);
  window.removeEventListener("keydown", firstUse, true);
  play();
}

/** A practice session's page: its button bound, and its sound, if
 * switched on, from its first click or key, paused while the page is
 * hidden. */
export function startNatureSounds(): void {
  const button = document.getElementById("nature-sounds-btn");
  const show = () => {
    const on = natureSoundsOn();
    button?.setAttribute("aria-pressed", String(on));
    button?.setAttribute("title", `Nature sounds: ${on ? "on" : "off"} (they go with the background)`);
  };
  show();
  button?.addEventListener("click", () => {
    const on = !natureSoundsOn();
    setNatureSounds(on);
    show();
    if (on) play();
    else audio?.pause();
  });
  if (natureSoundsOn()) {
    play();
    window.addEventListener("pointerdown", firstUse, true);
    window.addEventListener("keydown", firstUse, true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) audio?.pause();
    else play();
  });
}
