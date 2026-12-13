import { api } from "./api";
import { boardLook } from "./boardLook";
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Color, Dests, Key } from "@lichess-org/chessground/types";
import { Chess } from "chess.js";

import { positionAt, type StudyTree } from "./tree";

import "@lichess-org/chessground/assets/chessground.base.css";
import "@lichess-org/chessground/assets/chessground.brown.css";
import "@lichess-org/chessground/assets/chessground.cburnett.css";
import "./promotion.css";

export function toColor(chess: Chess): Color {
  return chess.turn() === "w" ? "white" : "black";
}

export function computeDests(chess: Chess): Dests {
  const dests: Dests = new Map();
  for (const move of chess.moves({ verbose: true })) {
    const from = move.from as Key;
    const to = move.to as Key;
    const list = dests.get(from);
    if (list) list.push(to);
    else dests.set(from, [to]);
  }
  return dests;
}

// No check sound: Lichess's standard set has a Check.mp3, but it is silent
// (Lichess plays the move's own sound for a check, as here).
const MOVE_SOUND_URLS = {
  move: "https://lichess1.org/assets/sound/standard/Move.mp3",
  capture: "https://lichess1.org/assets/sound/standard/Capture.mp3",
} as const;
type MoveSound = keyof typeof MOVE_SOUND_URLS;

// Keep an HTMLAudio fallback, but normally use decoded Web Audio buffers:
// starting a network-backed audio element on every move can lag behind the
// board animation on mobile. These tiny Lichess sounds are cached by the CDN.
// Fetched with CORS (Lichess allows it), like the buffers: the mobile app's
// service worker would otherwise keep an opaque copy, which fetch() then
// can't read for Web Audio. Each sound is downloaded once: with Web Audio,
// the fallback plays the bytes fetched for its buffer (loadMoveBuffer), and
// only asks the network itself if it must play before they arrive.
function moveAudio(url: string | null): HTMLAudioElement {
  const audio = new Audio();
  audio.crossOrigin = "anonymous";
  audio.preload = "auto";
  if (url) audio.src = url;
  return audio;
}

let audioContext: AudioContext | null = null;
try {
  if (typeof AudioContext !== "undefined") audioContext = new AudioContext();
} catch {
  // The HTMLAudio fallback still works if Web Audio is unavailable.
}
const MOVE_SOUNDS = Object.fromEntries(
  (Object.entries(MOVE_SOUND_URLS) as [MoveSound, string][]).map(([kind, url]) => [kind, moveAudio(audioContext ? null : url)]),
) as Record<MoveSound, HTMLAudioElement>;
const moveBuffers = new Map<MoveSound, AudioBuffer>();
const loadingBuffers = new Set<MoveSound>();

// A phone lets Web Audio start only from a user's gesture: the page's
// first taps (Start, an answer, any button) turn it on, so that every move
// sound, the computer's first ones included, plays at once rather than
// through the slower HTMLAudio fallback until your own first move. A phone
// also stops it again (the app in the background, the screen locked, a
// call): the next tap turns it back on.
if (audioContext) {
  const context = audioContext;
  const events = ["pointerdown", "touchend", "click", "keydown"] as const;
  const stop = () => events.forEach((name) => document.removeEventListener(name, unlock, true));
  const unlock = () => {
    if (context.state === "running") return stop();
    void context.resume().then(() => {
      if (context.state === "running") stop();
    }, () => {});
  };
  const listen = () => events.forEach((name) => document.addEventListener(name, unlock, true));
  listen();
  context.addEventListener("statechange", () => {
    if (context.state !== "running") listen();
  });
}

// A sound that failed to load (a dropped connection) is tried again when
// it's next played.
function loadMoveBuffer(kind: MoveSound): void {
  if (!audioContext || moveBuffers.has(kind) || loadingBuffers.has(kind)) return;
  const context = audioContext;
  loadingBuffers.add(kind);
  void fetch(MOVE_SOUND_URLS[kind])
    .then((response) => {
      if (!response.ok) throw new Error(`Move sound: HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then((data) => {
      // The fallback's copy (made before decoding takes the bytes).
      const audio = MOVE_SOUNDS[kind];
      if (!audio.src) audio.src = URL.createObjectURL(new Blob([data], { type: "audio/mpeg" }));
      return context.decodeAudioData(data);
    })
    .then((buffer) => moveBuffers.set(kind, buffer))
    .catch(() => {
      // The HTMLAudio fallback plays it meanwhile.
    })
    .finally(() => loadingBuffers.delete(kind));
}
(Object.keys(MOVE_SOUND_URLS) as MoveSound[]).forEach(loadMoveBuffer);

function playFallbackSound(kind: MoveSound): void {
  const sound = MOVE_SOUNDS[kind];
  // Before the fetched copy arrives (or if it failed): from the network.
  if (!sound.src) sound.src = MOVE_SOUND_URLS[kind];
  sound.currentTime = 0;
  void sound.play().catch(() => {
    // Browsers may block sound until the user interacts with the page.
  });
}

function startMoveBuffer(audioContext: AudioContext, kind: MoveSound): void {
  const source = audioContext.createBufferSource();
  source.buffer = moveBuffers.get(kind) as AudioBuffer;
  source.connect(audioContext.destination);
  source.start();
}

export function playMoveSound(move: ReturnType<Chess["move"]>): void {
  const kind: MoveSound = move.isCapture() ? "capture" : "move";
  if (!audioContext) return playFallbackSound(kind);
  if (audioContext.state === "running" && moveBuffers.has(kind)) return startMoveBuffer(audioContext, kind);
  loadMoveBuffer(kind);
  // Not running yet: ask it to resume (from the move gesture when there is
  // one; later sounds then use Web Audio), but play this one now. Without a
  // gesture, resume() can stay pending until the next tap, and a sound
  // played then would come late.
  if (audioContext.state !== "running") void audioContext.resume().catch(() => {});
  playFallbackSound(kind);
}

/** The sound of the move leading to `nodeId` (none at the root): for a move
 * the board shows by itself, as Lichess's puzzles do for the opponent's
 * reply, rather than one played on it. */
export function playTreeMoveSound(tree: StudyTree, nodeId: number): void {
  const node = tree.nodes[nodeId];
  if (!node || node.parentId === null || !node.san) return;
  try {
    playMoveSound(positionAt(tree, node.parentId).move(node.san));
  } catch {
    // Not a legal move there: no sound.
  }
}

/** What a pawn becomes on the last rank. */
export type Promotion = "q" | "n" | "r" | "b";

const PROMOTIONS: { piece: Promotion; role: string; label: string }[] = [
  { piece: "q", role: "queen", label: "Queen" },
  { piece: "n", role: "knight", label: "Knight" },
  { piece: "r", role: "rook", label: "Rook" },
  { piece: "b", role: "bishop", label: "Bishop" },
];

/** Asks which piece the pawn that just reached `dest` becomes: the four
 * pieces over the board, from its square inwards, as on Lichess. The
 * board takes no other move meanwhile. */
function choosePromotion(el: HTMLElement, api: Api, dest: Key, color: Color, chosen: (piece: Promotion) => void): void {
  const file = dest.charCodeAt(0) - 97;
  const column = api.state.orientation === "white" ? file : 7 - file;
  // The last rank is at the top of the board for the side at the bottom.
  const atTop = (dest[1] === "8") === (api.state.orientation === "white");
  const chooser = document.createElement("div");
  chooser.className = "promotion-choice";
  chooser.setAttribute("role", "dialog");
  chooser.setAttribute("aria-label", "Promote to");
  chooser.innerHTML = PROMOTIONS.map(
    ({ piece, role, label }, i) =>
      `<button type="button" class="promotion-choice__piece" data-piece="${piece}" aria-label="${label}" title="${label}"
        style="left:${column * 12.5}%;${atTop ? "top" : "bottom"}:${i * 12.5}%"><piece class="${role} ${color}"></piece></button>`,
  ).join("");
  chooser.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-piece]");
    if (!button) return;
    chooser.remove();
    chosen(button.dataset.piece as Promotion);
  });
  // Over the board itself, in its own box (chessground's wrap).
  el.append(chooser);
  chooser.querySelector<HTMLElement>("button")?.focus();
}

/** A bare chessground board. Position/turn/dests are pushed in via api.set()
 * by the caller. `onMove`: a move played on it; with the piece chosen when
 * it is a promotion (asked here, before the move is reported). */
export function createBoard(
  el: HTMLElement,
  onMove: (orig: Key, dest: Key, promotion?: Promotion) => void,
  orientation: Color = "white",
): Api {
  const api: Api = Chessground(el, {
    orientation,
    movable: {
      free: false,
      events: {
        after: (orig, dest) => {
          const moved = api.state.pieces.get(dest);
          if (moved?.role === "pawn" && (dest[1] === "8" || dest[1] === "1")) {
            choosePromotion(el, api, dest, moved.color, (piece) => onMove(orig, dest, piece));
          } else {
            onMove(orig, dest);
          }
        },
      },
    },
  });
  return api;
}

// Lichess CDN (same host lichess.org's own client loads these from). Board theme
// filenames don't all match their theme name, so this mirrors lila's own table:
// https://github.com/lichess-org/lila/blob/master/modules/pref/src/main/Theme.scala
const LICHESS_CDN = "https://lichess1.org/assets";

const BOARD_THEME_FILES: Record<string, string> = {
  brown: "brown.png",
  wood: "wood.jpg",
  wood2: "wood2.jpg",
  wood3: "wood3.jpg",
  wood4: "wood4.jpg",
  maple: "maple.jpg",
  maple2: "maple2.jpg",
  horsey: "horsey.jpg",
  leather: "leather.jpg",
  blue: "blue.png",
  blue2: "blue2.jpg",
  blue3: "blue3.jpg",
  canvas: "canvas2.jpg",
  "blue-marble": "blue-marble.jpg",
  ic: "ic.png",
  green: "green.png",
  marble: "marble.jpg",
  "green-plastic": "green-plastic.png",
  olive: "olive.jpg",
  grey: "grey.jpg",
  metal: "metal.jpg",
  newspaper: "svg/newspaper.svg",
  purple: "purple.png",
  "purple-diag": "purple-diag.png",
  pink: "pink-pyramid.png",
};

/** The boards Lichess has (its 2D ones), by their Lichess names. */
export const BOARD_THEMES = Object.keys(BOARD_THEME_FILES);

/** Its piece sets, likewise (lila's PieceSet.scala). */
export const PIECE_SETS = [
  "cburnett", "merida", "alpha", "pirouetti", "chessnut", "chess7", "reillycraig", "companion", "riohacha", "kosal",
  "leipzig", "fantasy", "spatial", "celtic", "california", "caliente", "pixel", "firi", "rhosgfx", "maestro", "fresca",
  "cardinal", "gioco", "tatiana", "staunty", "cooke", "governor", "dubrovny", "shahi-ivory-brown", "icpieces", "mpchess",
  "kiwen-suwi", "horsey", "anarcandy", "xkcd", "shapes", "letter", "disguised",
];

/** A board's small picture, for a choice of boards (Lichess's own
 * thumbnails; the one drawn as SVG is small as it is). */
export function boardThumbnailUrl(theme: string): string {
  const file = BOARD_THEME_FILES[theme] ?? BOARD_THEME_FILES.brown;
  return `${LICHESS_CDN}/images/board/${file.endsWith(".svg") ? file : file.replace(/\.(\w+)$/, ".thumbnail.$1")}`;
}

/** A piece of a set: "wN" is its white knight. */
export function pieceUrl(pieceSet: string, piece = "wN"): string {
  return `${LICHESS_CDN}/piece/${pieceSet}/${piece}.svg`;
}

const PIECE_LETTERS: { cssClass: string; letter: string }[] = [
  { cssClass: "pawn", letter: "P" },
  { cssClass: "knight", letter: "N" },
  { cssClass: "bishop", letter: "B" },
  { cssClass: "rook", letter: "R" },
  { cssClass: "queen", letter: "Q" },
  { cssClass: "king", letter: "K" },
];

/**
 * Overrides chessground's bundled brown/cburnett look with the signed-in
 * player's actual Lichess board theme and piece set, hotlinked from
 * lichess1.org (the same CDN lichess.org itself serves them from).
 */
export function applyLichessBoardTheme(theme: string, pieceSet: string): void {
  const boardFile = BOARD_THEME_FILES[theme] ?? BOARD_THEME_FILES.brown;
  const rules = [`cg-board { background-image: url("${LICHESS_CDN}/images/board/${boardFile}"); }`];

  for (const color of ["white", "black"] as const) {
    const prefix = color === "white" ? "w" : "b";
    for (const { cssClass, letter } of PIECE_LETTERS) {
      const url = pieceUrl(pieceSet, `${prefix}${letter}`);
      rules.push(`.cg-wrap piece.${cssClass}.${color} { background-image: url("${url}"); }`);
    }
  }

  let styleEl = document.getElementById("lichess-board-theme") as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "lichess-board-theme";
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = rules.join("\n");
}

// The theme last read, kept in this browser: applied at once, before the
// board is first drawn, while the server asks Lichess for the current one
// (which takes a moment, and would show chessground's default meanwhile).
const BOARD_THEME_STORAGE_KEY = "lirep-board-theme";

/** A board and a piece set, by their Lichess names. */
export interface BoardTheme {
  theme: string;
  pieceSet: string;
}

const DEFAULT_BOARD_THEME: BoardTheme = { theme: "brown", pieceSet: "cburnett" };

/** The website's look, given Lichess's: the board or the piece set chosen
 * on the Profile page (boardLook.ts), where there is one. */
function websiteLook(lichess: BoardTheme): BoardTheme {
  const look = boardLook();
  return {
    theme: look.board in BOARD_THEME_FILES ? look.board : lichess.theme,
    pieceSet: PIECE_SETS.includes(look.pieces) ? look.pieces : lichess.pieceSet,
  };
}

/** Gives the boards their look: the player's Lichess board and pieces, but
 * for a board or a piece set chosen on the Profile page. `choose`: what to
 * show, given Lichess's, in place of the website's choice (the mobile
 * app's own: mobile/src/boardLook.ts). */
export async function applyBoardTheme(choose: (lichess: BoardTheme) => BoardTheme = websiteLook): Promise<void> {
  const apply = (lichess: BoardTheme) => {
    const { theme, pieceSet } = choose(lichess);
    applyLichessBoardTheme(theme, pieceSet);
  };
  let kept: string | null = null;
  try {
    kept = localStorage.getItem(BOARD_THEME_STORAGE_KEY);
    if (kept) {
      const { theme, pieceSet } = JSON.parse(kept);
      apply({ theme, pieceSet });
    }
  } catch {
    // Blocked storage or a bad entry: wait for the server's.
    kept = null;
  }
  // Lichess's not known yet (or not to be had: offline, signed out): a
  // choice is made over chessground's own look, which is Lichess's default
  // (and needs nothing done, unless another look is on the boards).
  if (!kept) {
    const look = choose(DEFAULT_BOARD_THEME);
    const bundled = look.theme === DEFAULT_BOARD_THEME.theme && look.pieceSet === DEFAULT_BOARD_THEME.pieceSet;
    if (!bundled || document.getElementById("lichess-board-theme")) applyLichessBoardTheme(look.theme, look.pieceSet);
  }
  try {
    const res = await api("/api/board-theme");
    if (!res.ok) return;
    const { theme, pieceSet } = await res.json();
    const current = JSON.stringify({ theme, pieceSet });
    if (current === kept) return;
    apply({ theme, pieceSet });
    try {
      localStorage.setItem(BOARD_THEME_STORAGE_KEY, current);
    } catch {
      // Applied for this page all the same.
    }
  } catch {
    // Network error / backend not running: chessground's bundled default look stays.
  }
}

export function formatMoves(moves: string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < moves.length; i += 2) {
    const moveNumber = i / 2 + 1;
    const white = moves[i];
    const black = moves[i + 1];
    parts.push(black ? `${moveNumber}. ${white} ${black}` : `${moveNumber}. ${white}`);
  }
  return parts.join(" ");
}
