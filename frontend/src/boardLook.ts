// The boards' look on the website: your Lichess board and pieces (the
// default), or a board or a piece set chosen on the Profile page
// (boardLookSection.ts). Saved with the account, for every device, and
// kept in this browser, so that a board takes it at once (board.ts's
// applyBoardTheme). The mobile app keeps a choice of its own, on the phone
// (mobile/src/boardLook.ts).

import { sendJson } from "./api";

const KEY = "lirep-board-look";

/** "lichess": as on the Lichess account; else a board's or a piece set's
 * Lichess name (board.ts's BOARD_THEMES and PIECE_SETS). */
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

function keep(look: BoardLook): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // Blocked storage: the choice can't be kept in this browser.
  }
}

/** The account's choice, from /api/me: it replaces this browser's copy (an
 * account without one follows Lichess). */
export function syncBoardLook(account: { boardTheme?: string; pieceSet?: string } | undefined): void {
  if (!account) return;
  const wanted = { board: account.boardTheme ?? FOLLOW.board, pieces: account.pieceSet ?? FOLLOW.pieces };
  const kept = boardLook();
  if (wanted.board !== kept.board || wanted.pieces !== kept.pieces) keep(wanted);
}

/** A choice on the Profile page ("lichess": follow the account again):
 * kept here, and saved with the account (false if that failed). The
 * caller shows it (applyBoardTheme). */
export function setBoardLook(change: Partial<BoardLook>): Promise<boolean> {
  keep({ ...boardLook(), ...change });
  const preferences = {
    ...(change.board === undefined ? {} : { boardTheme: change.board }),
    ...(change.pieces === undefined ? {} : { pieceSet: change.pieces }),
  };
  return sendJson("/api/profile/preferences", "PUT", preferences).then((res) => res.ok, () => false);
}
