// Bird sounds: a quiet loop of birdsong (public/sounds, see its
// CREDITS.md), switched on on the profile (Background), kept in this
// browser, not with the account. A browser lets a page play sound only once
// it has been used, so it starts at the page's first click or key; it
// pauses while the page is hidden.

const SOUNDS_KEY = "lirep-bird-sounds";
const SOUND_URL = "/sounds/birdsong.mp3";
const SOUND_VOLUME = 0.3;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Blocked storage: the choice lasts for this page.
  }
}


export function birdSoundsOn(): boolean {
  return read(SOUNDS_KEY) === "on";
}

// --- The sounds ------------------------------------------------------------

let audio: HTMLAudioElement | null = null;

function play(): void {
  if (!birdSoundsOn() || document.hidden) return;
  if (!audio) {
    audio = new Audio(SOUND_URL);
    audio.loop = true;
    audio.volume = SOUND_VOLUME;
  }
  // Refused (no click yet on the page): the next one starts it.
  void audio.play().catch(() => {});
}

function stop(): void {
  audio?.pause();
}

/** The profile's switch: switched on, it plays at once (the switch's click
 * allows it). */
export function setBirdSounds(on: boolean): void {
  write(SOUNDS_KEY, on ? "on" : "off");
  if (on) play();
  else stop();
}

// At the page's first click or key, if switched on; paused while hidden.
function firstUse(): void {
  window.removeEventListener("pointerdown", firstUse, true);
  window.removeEventListener("keydown", firstUse, true);
  play();
}
if (birdSoundsOn()) {
  window.addEventListener("pointerdown", firstUse, true);
  window.addEventListener("keydown", firstUse, true);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
  else if (audio) play();
});
