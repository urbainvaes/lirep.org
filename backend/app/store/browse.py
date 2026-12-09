"""The Browse page's openings, as studies: an import, and a new account's first ones."""

import json
import logging
import sqlite3
from pathlib import Path
from typing import Any

from ..study_tree import validate_tree
from .db import _connect
from .study_rows import _COLUMNS, _row_to_study

logger = logging.getLogger(__name__)


# The Browse page's openings, as studies ready to be stored (written by
# tools/build_browse_openings.py): their moves, the Explorer settings their
# stats were calculated with, and those stats (tools/browse_stats.mjs), so
# that a study made from one shows its badge and expected results at once.
# The Browse page's Import makes one (import_browse_opening), and so does a
# new account's first sign-in (DEFAULT_STUDIES).
BROWSE_OPENINGS_PATH = Path(__file__).parent.parent / "data" / "browse-openings.json"


# A new account's studies, the Queen's Gambit for White and the Queen's
# Gambit Declined for Black, so that Practice, here and in the mobile app,
# has something from the first sign-in. Named as examples (the cards show
# "Example opening" as the title, the opening on the variation's line).
# Private, as a copy is (duplicate_study): shared, they would be on the
# leaderboards once per account.
DEFAULT_STUDIES = ("queens-gambit", "qgd")


DEFAULT_STUDY_NAME = "Example opening: {}"


def _browse_openings() -> dict[str, dict[str, Any]]:
    """The Browse page's openings (BROWSE_OPENINGS_PATH), by slug."""
    return json.loads(BROWSE_OPENINGS_PATH.read_text())["openings"]


def _insert_browse_study(
    conn: sqlite3.Connection, owner: str, opening: dict[str, Any], *, name: str, shared: bool, position: int | None = None
) -> int:
    """Stores a study made from one of the Browse page's openings, with its
    stats; returns its id."""
    validate_tree(opening["tree"], opening["side"])
    stats = opening.get("stats")
    cur = conn.execute(
        "INSERT INTO studies (owner, name, tree, explorer_settings, side, start_node_id, stats, shared, position)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            owner, name, json.dumps(opening["tree"]), json.dumps(opening["explorerSettings"]), opening["side"],
            opening["startNodeId"], json.dumps(stats) if stats else None, 1 if shared else 0, position,
        ),
    )
    assert cur.lastrowid is not None
    return cur.lastrowid


def _add_default_studies(conn: sqlite3.Connection, owner: str) -> None:
    """Gives a new account the default studies (DEFAULT_STUDIES), in their
    order. A file missing or wrong leaves the account without them, rather
    than without an account."""
    try:
        openings = _browse_openings()
        for position, slug in enumerate(DEFAULT_STUDIES):
            opening = openings[slug]
            _insert_browse_study(
                conn, owner, opening, name=DEFAULT_STUDY_NAME.format(opening["name"]), shared=False, position=position
            )
    except (OSError, ValueError, KeyError, TypeError) as exc:
        logger.warning("No default studies for %s: %s", owner, exc)


def import_browse_opening(owner: str, slug: str) -> dict[str, Any] | None:
    """A new study of the owner's made from the Browse page's opening `slug`
    (its Import): its moves, the Explorer settings of its stats, and the
    stats. Shared, as any new study is. None if there's no such opening."""
    opening = _browse_openings().get(slug)
    if opening is None:
        return None
    with _connect() as conn:
        study_id = _insert_browse_study(conn, owner, opening, name=opening["name"], shared=True)
        row = conn.execute(f"SELECT {_COLUMNS} FROM studies WHERE id = ?", (study_id,)).fetchone()
    assert row is not None
    return _row_to_study(row)
