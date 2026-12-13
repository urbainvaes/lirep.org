// Profile → Board and pieces: your Lichess board and pieces, or others
// (boardLook.ts), with a board that shows the choice.

import { Chessground } from "@lichess-org/chessground";
import { applyBoardTheme, BOARD_THEMES, boardThumbnailUrl, PIECE_SETS, pieceUrl } from "./board";
import { boardLook, setBoardLook, type BoardLook } from "./boardLook";
import { escapeHtml } from "./layout";

// The example: a Ruy Lopez after three moves, every piece on show.
const EXAMPLE_FEN = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R";

/** A board's or a piece set's name, from its Lichess one: "blue-marble" is
 * "Blue marble", "wood4" "Wood 4". */
function lookName(value: string): string {
  if (value === "lichess") return "as on Lichess";
  const words = value.replace(/-/g, " ").replace(/(\D)(\d+)$/, "$1 $2");
  return words[0].toUpperCase() + words.slice(1);
}

/** The choices of boards, or of piece sets (each by its knight): "Lichess"
 * (the account's) first. */
function choicesHtml(which: keyof BoardLook, values: string[], picture: (value: string) => string, current: string): string {
  const choice = (value: string, inside: string, extra = "") =>
    `<button class="look-choice${extra}" type="button" data-look="${which}" data-value="${value}" title="${escapeHtml(lookName(value))}"
      aria-label="${escapeHtml(lookName(value))}" aria-pressed="${value === current}">${inside}</button>`;
  return `<div class="look-choices">
    ${choice("lichess", "Lichess", " look-choice--lichess")}
    ${values.map((value) => choice(value, `<img src="${picture(value)}" alt="" loading="lazy" />`, which === "pieces" ? " look-choice--piece" : "")).join("")}
  </div>`;
}

export function boardLookSectionHtml(): string {
  const look = boardLook();
  return `
    <section class="profile-section" id="board-look">
      <div class="profile-section__heading">
        <div>
          <h2>Board and pieces</h2>
          <p class="profile-subtitle">Your Lichess board and pieces, or others, on the website's boards, on all your devices.</p>
        </div>
      </div>
      <div class="look">
        <div class="look__example"><div class="look__board" id="look-board"></div></div>
        <div class="look__options">
          <h3 class="look__label">Board: <span class="look__name" data-name="board">${escapeHtml(lookName(look.board))}</span></h3>
          ${choicesHtml("board", BOARD_THEMES, boardThumbnailUrl, look.board)}
          <h3 class="look__label">Pieces: <span class="look__name" data-name="pieces">${escapeHtml(lookName(look.pieces))}</span></h3>
          ${choicesHtml("pieces", PIECE_SETS, (set) => pieceUrl(set), look.pieces)}
        </div>
      </div>
      <span id="board-look-status" class="profile-subtitle" role="status"></span>
    </section>`;
}

/** The example board, and the choices: shown at once, on the board. */
export function bindBoardLookSection(): void {
  const section = document.getElementById("board-look");
  const boardEl = document.getElementById("look-board");
  if (!section || !boardEl) return;
  Chessground(boardEl, { fen: EXAMPLE_FEN, viewOnly: true, coordinates: false });
  void applyBoardTheme();
  section.addEventListener("click", async (e) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-look]");
    if (!button) return;
    const which = button.dataset.look as keyof BoardLook;
    const value = button.dataset.value!;
    const saved = setBoardLook({ [which]: value });
    void applyBoardTheme();
    button.parentElement!.querySelectorAll("[data-look]").forEach((el) => el.setAttribute("aria-pressed", String(el === button)));
    section.querySelector<HTMLElement>(`[data-name="${which}"]`)!.textContent = lookName(value);
    (document.getElementById("board-look-status") as HTMLElement).textContent = (await saved)
      ? ""
      : "Shown in this browser, but not saved with your account. Please try again.";
  });
}
