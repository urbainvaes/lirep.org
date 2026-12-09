"""The server's copy of Explorer answers and Stockfish evaluations."""

import json
from typing import Any

from .db import _connect


def explorer_cache_get(keys: list[str]) -> dict[str, dict[str, Any]]:
    """The cached Explorer answers among `keys`: {key: {data, fetchedAt}}."""
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT key, data, fetched_at FROM server_explorer_cache WHERE key IN ({','.join('?' * len(keys))})", keys
        ).fetchall()
    return {row["key"]: {"data": json.loads(row["data"]), "fetchedAt": row["fetched_at"]} for row in rows}


def explorer_cache_put(entries: list[tuple[str, str, float]]) -> None:
    """(key, data as JSON, fetched_at in ms) each; a newer answer replaces an older one."""
    with _connect() as conn:
        conn.executemany(
            """
            INSERT INTO server_explorer_cache (key, data, fetched_at) VALUES (?, ?, ?)
            ON CONFLICT (key) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at
            WHERE excluded.fetched_at > server_explorer_cache.fetched_at
            """,
            entries,
        )


def eval_cache_get(positions: list[tuple[str, int]]) -> list[tuple[str, int, int]]:
    """The cached evaluations among (fen, depth) pairs, as (fen, depth, cp)."""
    with _connect() as conn:
        rows = conn.execute(
            f"""
            WITH wanted (fen, depth) AS (VALUES {', '.join(['(?, ?)'] * len(positions))})
            SELECT e.fen, e.depth, e.cp FROM server_eval_cache e JOIN wanted w ON e.fen = w.fen AND e.depth = w.depth
            """,
            [x for position in positions for x in position],
        ).fetchall()
    return [(row["fen"], row["depth"], row["cp"]) for row in rows]


def eval_cache_put(entries: list[tuple[str, int, int]]) -> None:
    with _connect() as conn:
        conn.executemany("INSERT OR REPLACE INTO server_eval_cache (fen, depth, cp) VALUES (?, ?, ?)", entries)


def cache_size() -> dict[str, int]:
    """The server cache's size: its entries, and their bytes (keys and data;
    SQLite's own overhead aside)."""
    with _connect() as conn:
        explorer = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(LENGTH(key) + LENGTH(data) + 8), 0) FROM server_explorer_cache"
        ).fetchone()
        evals = conn.execute("SELECT COUNT(*), COALESCE(SUM(LENGTH(fen) + 16), 0) FROM server_eval_cache").fetchone()
    return {"explorerEntries": explorer[0], "evaluations": evals[0], "bytes": explorer[1] + evals[1]}
