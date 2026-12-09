// The boards' look in the app: your Lichess board and pieces (the default,
// as on the website), or a board or a piece set chosen here, on the
// Profile tab. Kept on this phone only, as the Lichess app keeps its own:
// the website goes on following Lichess.

import { applyBoardTheme, applyLichessBoardTheme, type BoardTheme } from "@web/board";

const KEY = "lirep-m-board-look";

/** "lichess": as on the Lichess account; else a board's or a piece set's
 * Lichess name. */
export interface BoardLook {
  board: string;
  pieces: string;
}

const FOLLOW: BoardLook = { board: "lichess", pieces: "lichess" };

export function boardLook(): BoardLook {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return {
      board: typeof kept.board === "string" ? kept.board : FOLLOW.board,
      pieces: typeof kept.pieces === "string" ? kept.pieces : FOLLOW.pieces,
    };
  } catch {
    return FOLLOW;
  }
}

/** The look as chosen, given Lichess's. */
function chosen(lichess: BoardTheme): BoardTheme {
  const look = boardLook();
  return {
    theme: look.board === "lichess" ? lichess.theme : look.board,
    pieceSet: look.pieces === "lichess" ? lichess.pieceSet : look.pieces,
  };
}

/** Gives the app's boards their look: at start, and after a choice. */
export function applyBoardLook(): Promise<void> {
  const look = boardLook();
  // Both chosen here: nothing to ask Lichess.
  if (look.board !== "lichess" && look.pieces !== "lichess") {
    applyLichessBoardTheme(look.board, look.pieces);
    return Promise.resolve();
  }
  return applyBoardTheme(chosen);
}

/** Chooses a board or a piece set ("lichess": follow the account again),
 * and shows it at once. */
export function setBoardLook(change: Partial<BoardLook>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...boardLook(), ...change }));
  } catch {
    // Blocked storage: the choice can't be kept.
  }
  void applyBoardLook();
}
