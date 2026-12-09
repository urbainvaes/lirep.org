"""The games attached to a study."""

import json
import sqlite3
from typing import Any

from .db import _connect


# Games attached to a study. The caller checks that the study is the
# player's own; these only take its id.


def _game_sections(conn: sqlite3.Connection, study_id: int) -> list[str]:
    row = conn.execute("SELECT game_sections FROM studies WHERE id = ?", (study_id,)).fetchone()
    return json.loads(row["game_sections"]) if row and row["game_sections"] else []


def get_study_games(study_id: int) -> dict[str, Any]:
    """The study's sections in order, and its games in section order then
    their place within the section. Games without a section (section "")
    come first; "" is never in the list of sections."""
    with _connect() as conn:
        sections = _game_sections(conn, study_id)
        rows = conn.execute(
            "SELECT id, section, position, pgn, comment FROM study_games WHERE study_id = ?", (study_id,)
        ).fetchall()
    order = {"": -1, **{name: i for i, name in enumerate(sections)}}
    games = sorted(rows, key=lambda r: (order.get(r["section"], len(order)), r["position"], r["id"]))
    # A game whose section is missing from the list (shouldn't happen) still shows.
    sections += [name for name in dict.fromkeys(r["section"] for r in games) if name not in order]
    return {
        "sections": sections,
        "games": [{"id": r["id"], "section": r["section"], "pgn": r["pgn"], "comment": r["comment"]} for r in games],
    }


def count_study_games(study_id: int) -> int:
    with _connect() as conn:
        return int(conn.execute("SELECT COUNT(*) FROM study_games WHERE study_id = ?", (study_id,)).fetchone()[0])


def add_study_games(study_id: int, section: str, games: list[dict[str, str]]) -> list[int]:
    """Appends games ({"pgn", "comment"}) to the end of a section, which is
    created at the end of the list if new; section "" is no section."""
    with _connect() as conn:
        sections = _game_sections(conn, study_id)
        if section and section not in sections:
            sections.append(section)
            conn.execute("UPDATE studies SET game_sections = ? WHERE id = ?", (json.dumps(sections), study_id))
        position = conn.execute(
            "SELECT COALESCE(MAX(position), -1) FROM study_games WHERE study_id = ? AND section = ?", (study_id, section)
        ).fetchone()[0]
        ids = []
        for game in games:
            position += 1
            cur = conn.execute(
                "INSERT INTO study_games (study_id, section, position, pgn, comment) VALUES (?, ?, ?, ?, ?)",
                (study_id, section, position, game["pgn"], game.get("comment", "")),
            )
            ids.append(cur.lastrowid)
    return ids


def set_study_game_pgn(study_id: int, game_id: int, pgn: str) -> bool:
    """Replaces the game's PGN, which now holds the comments on its
    positions. The older comment on the whole game, which the browser moved
    into the PGN (on the starting position), is cleared."""
    with _connect() as conn:
        cur = conn.execute(
            "UPDATE study_games SET pgn = ?, comment = '' WHERE id = ? AND study_id = ?", (pgn, game_id, study_id)
        )
    return cur.rowcount > 0


def delete_study_game(study_id: int, game_id: int) -> bool:
    with _connect() as conn:
        cur = conn.execute("DELETE FROM study_games WHERE id = ? AND study_id = ?", (game_id, study_id))
    return cur.rowcount > 0


def set_study_game_layout(study_id: int, layout: list[dict[str, Any]]) -> bool:
    """Sets the sections, in order, and each one's games, in order:
    [{"name", "gameIds"}]. This is how sections are reordered, renamed,
    added or removed, and games reordered or moved between sections; name ""
    holds the games without a section. Every game of the study must appear
    exactly once; False otherwise."""
    with _connect() as conn:
        existing = {r[0] for r in conn.execute("SELECT id FROM study_games WHERE study_id = ?", (study_id,))}
        listed = [game_id for section in layout for game_id in section["gameIds"]]
        if sorted(listed) != sorted(existing) or len(set(listed)) != len(listed):
            return False
        for section in layout:
            for position, game_id in enumerate(section["gameIds"]):
                conn.execute(
                    "UPDATE study_games SET section = ?, position = ? WHERE id = ?", (section["name"], position, game_id)
                )
        conn.execute(
            "UPDATE studies SET game_sections = ? WHERE id = ?",
            (json.dumps([section["name"] for section in layout if section["name"]]), study_id),
        )
    return True
