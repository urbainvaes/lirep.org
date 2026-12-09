"""The studies: listing, reading, creating, changing, sharing."""

import json
from typing import Any

from ..study_tree import validate_tree
from .db import _connect
from .study_rows import _COLUMNS, _read_study, _row_to_study


def set_study_shared(owner: str, study_id: int, shared: bool) -> dict[str, Any] | None:
    with _connect() as conn:
        cur = conn.execute(
            "UPDATE studies SET shared = ? WHERE owner = ? AND id = ?",
            (1 if shared else 0, owner, study_id),
        )
        if cur.rowcount == 0:
            return None
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (study_id,)).fetchone()
    assert row is not None
    return _row_to_study(row)


def list_shared_studies() -> list[tuple[str, dict[str, Any]]]:
    """(owner, study) for every study its owner has chosen to share (and
    hasn't archived). For the leaderboards, which read them all and never
    play their moves: their trees' shape is checked, not their moves."""
    with _connect() as conn:
        rows = conn.execute(f"SELECT owner, {_COLUMNS} FROM studies WHERE shared = 1 AND archived_at IS NULL").fetchall()
        counts = dict(conn.execute("SELECT study_id, COUNT(*) FROM study_games GROUP BY study_id").fetchall())
    # The leaderboards' cards show how many games a study has.
    return [
        (row["owner"], {**study, "gameCount": counts.get(row["id"], 0)})
        for row in rows if (study := _read_study(row, replay=False)) is not None
    ]


def get_shared_study(study_id: int) -> tuple[str, dict[str, Any]] | None:
    with _connect() as conn:
        row = conn.execute(
            f"SELECT owner, {_COLUMNS} FROM studies WHERE id = ? AND shared = 1 AND archived_at IS NULL", (study_id,)
        ).fetchone()
    study = _read_study(row)
    return (row["owner"], study) if study is not None else None


def community_counts() -> dict[str, int]:
    with _connect() as conn:
        players = conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]
        studies = conn.execute("SELECT COUNT(*) AS n FROM studies").fetchone()["n"]
        shared = conn.execute(
            "SELECT COUNT(*) AS n FROM studies WHERE shared = 1 AND archived_at IS NULL"
        ).fetchone()["n"]
        active = conn.execute(
            "SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= datetime('now', '-7 days')"
        ).fetchone()["n"]
    return {
        "players": int(players),
        "studies": int(studies),
        "sharedStudies": int(shared),
        "activeThisWeek": int(active),
    }


def list_studies(owner: str) -> list[dict[str, Any]]:
    with _connect() as conn:
        rows = conn.execute(
            # In the owner's order; studies never placed (new, imported or
            # duplicated since the last reordering) first, the latest first.
            f"SELECT {_COLUMNS} FROM studies WHERE owner = ?"
            " ORDER BY position IS NOT NULL, position, updated_at DESC",
            (owner,),
        ).fetchall()
        counts = dict(
            conn.execute(
                """
                SELECT g.study_id, COUNT(*) FROM study_games g JOIN studies s ON s.id = g.study_id
                WHERE s.owner = ? GROUP BY g.study_id
                """,
                (owner,),
            ).fetchall()
        )
    # The home page's cards show how many games a study has.
    return [
        {**study, "gameCount": counts.get(row["id"], 0)}
        for row in rows if (study := _read_study(row, keep_broken=True)) is not None
    ]


def get_study(owner: str, study_id: int) -> dict[str, Any] | None:
    """The owner's study; a damaged one (see _broken_study) with `broken`."""
    with _connect() as conn:
        row = conn.execute(
            f"SELECT {_COLUMNS} FROM studies WHERE owner = ? AND id = ?",
            (owner, study_id),
        ).fetchone()
    return _read_study(row, keep_broken=True)


def delete_study(owner: str, study_id: int) -> bool:
    with _connect() as conn:
        cur = conn.execute("DELETE FROM studies WHERE owner = ? AND id = ?", (owner, study_id))
        if cur.rowcount == 0:
            return False
        conn.execute("DELETE FROM practice_state WHERE owner = ? AND study_id = ?", (owner, study_id))
        conn.execute("DELETE FROM study_games WHERE study_id = ?", (study_id,))
    return True


def create_study(
    owner: str,
    name: str,
    tree: dict[str, Any],
    explorer_settings: dict[str, Any],
    side: str,
    start_node_id: int | None = None,
    shared: bool = True,
) -> dict[str, Any]:
    tree_json = json.dumps(tree)
    validate_tree(json.loads(tree_json), side)
    with _connect() as conn:
        cur = conn.execute(
            "INSERT INTO studies (owner, name, tree, explorer_settings, side, start_node_id, shared)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (owner, name, tree_json, json.dumps(explorer_settings), side, start_node_id, 1 if shared else 0),
        )
        study_id = cur.lastrowid
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (study_id,)).fetchone()
    assert row is not None
    return _row_to_study(row)


def set_study_archived(owner: str, study_id: int, archived: bool) -> bool:
    """Archives or restores one of the owner's studies; False if not found.
    Its last change (updated_at) is left as it was."""
    with _connect() as conn:
        cur = conn.execute(
            "UPDATE studies SET archived_at = CASE WHEN ? THEN COALESCE(archived_at, datetime('now')) END"
            " WHERE owner = ? AND id = ?",
            (1 if archived else 0, owner, study_id),
        )
    return cur.rowcount > 0


def set_study_order(owner: str, study_ids: list[int]) -> None:
    """Places the owner's studies in the order given (their cards dragged on
    the home page). Ids that aren't the owner's are ignored; studies left out
    keep their place."""
    with _connect() as conn:
        conn.executemany(
            "UPDATE studies SET position = ? WHERE owner = ? AND id = ?",
            [(position, owner, study_id) for position, study_id in enumerate(study_ids)],
        )


def duplicate_study(owner: str, study_id: int, name: str) -> dict[str, Any] | None:
    """A copy of one of the owner's studies, under `name`: its moves and
    comments, side, starting point, Explorer settings, calculated stats and
    games. Private (so it doesn't appear twice on the leaderboards) and
    without the practice history, which starts afresh. None if not found."""
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        source = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE owner = ? AND id = ?", (owner, study_id)).fetchone()
        if _read_study(source) is None:
            return None
        cur = conn.execute(
            """
            INSERT INTO studies (owner, name, tree, explorer_settings, side, stats, evals, start_node_id, shared, game_sections)
            SELECT owner, ?, tree, explorer_settings, side, stats, evals, start_node_id, 0, game_sections
            FROM studies WHERE owner = ? AND id = ?
            """,
            (name, owner, study_id),
        )
        if cur.rowcount == 0:
            return None
        copy_id = cur.lastrowid
        conn.execute(
            """
            INSERT INTO study_games (study_id, section, position, pgn, comment, created_at)
            SELECT ?, section, position, pgn, comment, created_at FROM study_games WHERE study_id = ?
            """,
            (copy_id, study_id),
        )
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (copy_id,)).fetchone()
    return _row_to_study(row)


class StudyChangedElsewhere(Exception):
    """The study was saved since the revision a save was made from."""


def update_study(
    owner: str,
    study_id: int,
    name: str,
    tree: dict[str, Any],
    explorer_settings: dict[str, Any],
    side: str,
    start_node_id: int | None = None,
    revision: int | None = None,
) -> dict[str, Any] | None:
    """`revision`: the study's revision the caller edited, if it says; the
    save is then refused (StudyChangedElsewhere) when the study has been
    saved since, instead of replacing what that save changed. None if the
    study isn't the owner's."""
    tree_json = json.dumps(tree)
    validate_tree(json.loads(tree_json), side)
    settings_json = json.dumps(explorer_settings)
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        current = conn.execute(
            "SELECT name, tree, explorer_settings, side, start_node_id, revision FROM studies WHERE owner = ? AND id = ?",
            (owner, study_id),
        ).fetchone()
        if current is None:
            return None
        # A save that changes nothing (the editor also saves when a move
        # already there is played) is no new revision, and is never refused:
        # other pages open on the study stay up to date.
        unchanged = (current["name"], current["tree"], current["explorer_settings"], current["side"], current["start_node_id"]) == (
            name, tree_json, settings_json, side, start_node_id,
        )
        if not unchanged:
            if revision is not None and revision != current["revision"]:
                raise StudyChangedElsewhere
            conn.execute(
                """
                UPDATE studies
                SET name = ?, tree = ?, explorer_settings = ?, side = ?, start_node_id = ?, updated_at = datetime('now'),
                    revision = revision + 1
                WHERE id = ?
                """,
                (name, tree_json, settings_json, side, start_node_id, study_id),
            )
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (study_id,)).fetchone()
    assert row is not None
    return _row_to_study(row)


def update_explorer_settings(owner: str, study_id: int, explorer_settings: dict[str, Any]) -> dict[str, Any] | None:
    with _connect() as conn:
        cur = conn.execute(
            # (A new revision: an editor open on the study would otherwise
            # save its older settings over these.)
            "UPDATE studies SET explorer_settings = ?, updated_at = datetime('now'), revision = revision + 1"
            " WHERE owner = ? AND id = ?",
            (json.dumps(explorer_settings), owner, study_id),
        )
        if cur.rowcount == 0:
            return None
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (study_id,)).fetchone()
    assert row is not None
    return _row_to_study(row)


class StudyStatsConflict(Exception):
    """A calculation's inputs no longer match the study."""


def merge_study_stats(
    owner: str,
    study_id: int,
    updates: dict[str, Any],
    *,
    expected_moves_fingerprint: str,
    expected_side: str,
) -> dict[str, Any] | None:
    """Validate calculation inputs and merge results in one write transaction.

    Calculation settings belong to the result, not the editable study settings.
    """
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE owner = ? AND id = ?", (owner, study_id)).fetchone()
        if row is None:
            return None
        study = _read_study(row)
        if study is None:
            return None
        if study["movesFingerprint"] != expected_moves_fingerprint or study["side"] != expected_side:
            raise StudyStatsConflict()
        stats = json.loads(row["stats"]) if row["stats"] else {}
        stats.update(updates)
        conn.execute("UPDATE studies SET stats = ? WHERE owner = ? AND id = ?", (json.dumps(stats), owner, study_id))
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (study_id,)).fetchone()
    assert row is not None
    return _row_to_study(row)
