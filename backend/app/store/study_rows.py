"""A study as its row holds it, and as the rest of the app sees it."""

import hashlib
import json
import logging
import sqlite3
from typing import Any

from ..config import DEFAULT_EXPLORER_SOURCE
from ..study_tree import InvalidTree, validate_tree

logger = logging.getLogger(__name__)


DEFAULT_EXPLORER_SETTINGS: dict[str, Any] = {
    "enabled": True,
    "source": DEFAULT_EXPLORER_SOURCE,
    "database": "lichess",
    "minRating": None,
    "player": None,
    "speeds": ["blitz", "rapid", "classical"],
}


DEFAULT_SIDE = "white"


def _tree_from_moves(moves: list[str]) -> dict[str, Any]:
    """Converts a flat SAN list (the old, pre-tree schema) into a linear tree."""
    nodes: dict[int, dict[str, Any]] = {0: {"id": 0, "san": None, "parentId": None, "children": []}}
    parent_id = 0
    next_id = 1
    for san in moves:
        nodes[next_id] = {"id": next_id, "san": san, "parentId": parent_id, "children": []}
        nodes[parent_id]["children"].append(next_id)
        parent_id = next_id
        next_id += 1
    return {"nodes": nodes, "rootId": 0, "nextId": next_id}


def moves_fingerprint(tree: dict[str, Any], start_node_id: int | None) -> str:
    """A short hash of what the stats depend on: every move in the tree, in
    order (the first child of a prepared-side node is the prepared move), and
    the starting point. Comments and node ids don't count. Each result stores
    the fingerprint it was calculated from, so the Stats page can tell when
    the moves changed since."""
    validate_tree(tree)
    nodes = tree["nodes"]

    def serialize(node_id: int) -> str:
        node = nodes[str(node_id)]
        return f"{node.get('san') or ''}({','.join(serialize(child) for child in node['children'])})"

    start = start_node_id if start_node_id is not None and str(start_node_id) in nodes else tree["rootId"]
    path: list[str] = []
    node_id: int | None = start
    while node_id is not None and node_id != tree["rootId"]:
        node = nodes[str(node_id)]
        path.append(node.get("san") or "")
        node_id = node.get("parentId")
    payload = serialize(tree["rootId"]) + "|" + " ".join(reversed(path))
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


# The stored trees whose moves were played and found legal (see
# _row_to_study), by their text and side.
_REPLAYED_SIZE = 5000
_replayed: set[bytes] = set()


def _row_to_study(row: sqlite3.Row, *, replay: bool = True) -> dict[str, Any]:
    """`replay`: check the moves are legal too, by playing them (practice
    and the stats play them); without, only the tree's shape, which is
    enough for listings and much quicker over many studies. Writes always
    check both (see create_study and update_study)."""
    # Merged with defaults so older rows saved before a new explorerSettings
    # field existed (e.g. "speeds") still come back with a sensible value.
    saved_explorer_settings = json.loads(row["explorer_settings"]) if row["explorer_settings"] else {}
    explorer_settings = {**DEFAULT_EXPLORER_SETTINGS, **saved_explorer_settings}
    if "source" not in saved_explorer_settings and explorer_settings["database"] == "masters":
        explorer_settings["source"] = "lichess"
    if explorer_settings["source"] == "lirep" and explorer_settings["database"] == "masters":
        explorer_settings["database"] = "lichess"
    tree = json.loads(row["tree"])
    side = row["side"] or DEFAULT_SIDE
    # Playing every move is the slow part of reading a study: once the
    # stored moves have passed, the same text for the same side isn't
    # played again (the tree's shape is still checked each time).
    played = hashlib.blake2b(f"{side}|{row['tree']}".encode(), digest_size=16).digest()
    if replay and played not in _replayed:
        validate_tree(tree, side)
        if len(_replayed) >= _REPLAYED_SIZE:
            _replayed.clear()
        _replayed.add(played)
    else:
        validate_tree(tree)
    return {
        "id": row["id"],
        "name": row["name"],
        "tree": tree,
        "movesFingerprint": moves_fingerprint(tree, row["start_node_id"]),
        "explorerSettings": explorer_settings,
        "side": row["side"] or DEFAULT_SIDE,
        "stats": json.loads(row["stats"]) if row["stats"] else None,
        "evals": json.loads(row["evals"]) if row["evals"] else None,
        # None means "no override — calculations start at the tree's real
        # root", the default for every study. See doc/starting-point.md.
        "startNodeId": row["start_node_id"],
        "shared": bool(row["shared"]),
        "archived": row["archived_at"] is not None,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        # One more at each save of what the editor saves (see update_study).
        "revision": row["revision"],
    }


def _broken_study(row: sqlite3.Row, reason: str) -> dict[str, Any]:
    """A study whose stored moves can't be read, for its owner: its name and
    settings, an empty tree in place of its moves (which stay in the
    database, untouched), and why (`broken`), so it shows as damaged rather
    than disappearing."""
    empty = {"nodes": {"0": {"id": 0, "san": None, "parentId": None, "children": []}}, "rootId": 0, "nextId": 1}
    saved_settings = json.loads(row["explorer_settings"]) if row["explorer_settings"] else {}
    return {
        "id": row["id"],
        "name": row["name"],
        "tree": empty,
        "movesFingerprint": moves_fingerprint(empty, None),
        "explorerSettings": {**DEFAULT_EXPLORER_SETTINGS, **saved_settings},
        "side": row["side"] or DEFAULT_SIDE,
        "stats": None,
        "evals": None,
        "startNodeId": None,
        "shared": bool(row["shared"]),
        "archived": row["archived_at"] is not None,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        # One more at each save of what the editor saves (see update_study).
        "revision": row["revision"],
        "broken": reason,
    }


def _read_study(row: sqlite3.Row | None, *, keep_broken: bool = False, replay: bool = True) -> dict[str, Any] | None:
    """Malformed legacy rows are never deleted: left out of what others see
    and of calculations, and shown to their owner as damaged
    (`keep_broken`)."""
    if row is None:
        return None
    try:
        return _row_to_study(row, replay=replay)
    except (InvalidTree, json.JSONDecodeError, RecursionError, ValueError, KeyError, TypeError) as exc:
        logger.warning("Invalid study %s: %s", row["id"], exc)
        return _broken_study(row, str(exc) or type(exc).__name__) if keep_broken else None


_COLUMNS = "id, name, tree, explorer_settings, side, stats, evals, start_node_id, shared, archived_at, created_at, updated_at, revision"
