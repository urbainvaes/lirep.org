"""Practice: each position's state, the answers' log, the Bullet runs."""

from collections.abc import Callable
from datetime import datetime
from typing import Any

from .db import _connect


def get_practice_states(owner: str, study_id: int) -> dict[int, dict[str, Any]]:
    """Every drill-item node this study has ever recorded an attempt for,
    keyed by node_id. A node missing from the result has never been
    attempted ("new" — see doc/practice.md §3); there's deliberately no row for
    it until the first attempt, rather than a zeroed-out row up front, so
    "never attempted" and "attempted and reset to streak 0" stay
    distinguishable at the storage layer too."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT node_id, streak, tau_days, last_seen_at FROM practice_state WHERE owner = ? AND study_id = ?",
            (owner, study_id),
        ).fetchall()
    return {
        row["node_id"]: {"streak": row["streak"], "tau_days": row["tau_days"], "last_seen_at": row["last_seen_at"]}
        for row in rows
    }


def record_practice_attempt(
    owner: str,
    study_id: int,
    node_id: int,
    correct: bool,
    answered_at: str,
    grade: Callable[[dict[str, Any] | None, bool], tuple[int, float]],
    event_id: str | None = None,
) -> dict[str, Any]:
    """Read, grade and log one answer atomically, serializing concurrent
    answers; returns the position's state after it (streak, tau_days,
    last_seen_at).

    Acquire the write lock before reading so grading always sees the previous
    committed answer. Any failure rolls back both state and activity logging.

    An answer older than the position's last recorded one (sent late, from a
    phone that was offline) is logged, for the activity calendar, but leaves
    the state as it is: the later answer already says what is known now, and
    applying the old one after it would undo it and move the position's
    last-seen time backwards.

    `event_id`: the answer's id, if the app gave it one. An answer whose id
    is already logged was received before (the app sent it again, not
    having had the reply): nothing changes, and the state is returned as it
    is.
    """
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT streak, tau_days, last_seen_at FROM practice_state WHERE owner = ? AND study_id = ? AND node_id = ?",
            (owner, study_id, node_id),
        ).fetchone()
        state = dict(row) if row is not None else None
        if event_id is not None and conn.execute(
            "SELECT 1 FROM practice_log WHERE owner = ? AND event_id = ?", (owner, event_id)
        ).fetchone():
            # (No state: the answer was for a study deleted since, whose log stays.)
            return state or {"streak": 0, "tau_days": 1.0, "last_seen_at": answered_at}
        late = state is not None and datetime.fromisoformat(answered_at) < datetime.fromisoformat(state["last_seen_at"])
        if not late:
            streak, tau_days = grade(state, correct)
            state = {"streak": streak, "tau_days": tau_days, "last_seen_at": answered_at}
            conn.execute(
                """
                INSERT INTO practice_state (owner, study_id, node_id, streak, tau_days, last_seen_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(owner, study_id, node_id) DO UPDATE SET
                    streak = excluded.streak, tau_days = excluded.tau_days, last_seen_at = excluded.last_seen_at
                """,
                (owner, study_id, node_id, streak, tau_days, answered_at),
            )
        conn.execute(
            "INSERT INTO practice_log (owner, study_id, node_id, correct, answered_at, event_id) VALUES (?, ?, ?, ?, ?, ?)",
            (owner, study_id, node_id, int(correct), answered_at, event_id),
        )
    assert state is not None
    return state


def practice_totals(owner: str) -> dict[int, dict[str, int]]:
    """Per study, all time: how many answers were given."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT study_id, COUNT(*) AS answers FROM practice_log WHERE owner = ? GROUP BY study_id", (owner,)
        ).fetchall()
    return {row["study_id"]: {"answers": row["answers"]} for row in rows}


def log_bullet_run(
    owner: str,
    study_id: int,
    success: bool,
    reason: str,
    moves: int,
    time_ms: int,
    finished_at: str,
    selection: str = "explorer",
    event_id: str | None = None,
) -> None:
    """`event_id`: the run's id, if the app gave it one; a run whose id is
    already logged was received before, and isn't logged again."""
    with _connect() as conn:
        conn.execute(
            "INSERT INTO bullet_runs (owner, study_id, success, reason, moves, time_ms, finished_at, selection, event_id)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
            " ON CONFLICT (owner, event_id) WHERE event_id IS NOT NULL DO NOTHING",
            (owner, study_id, int(success), reason, moves, time_ms, finished_at, selection, event_id),
        )


def bullet_outcomes(owner: str) -> dict[int, list[tuple[bool, str]]]:
    """Per study, whether each Bullet run succeeded and when it finished
    (ISO, UTC), oldest first."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT study_id, success, finished_at FROM bullet_runs WHERE owner = ? ORDER BY finished_at, rowid",
            (owner,),
        ).fetchall()
    outcomes: dict[int, list[tuple[bool, str]]] = {}
    for row in rows:
        outcomes.setdefault(row["study_id"], []).append((bool(row["success"]), row["finished_at"]))
    return outcomes


def list_practice_answers(owner: str, since: str) -> list[dict[str, Any]]:
    """Every practice answer at or after `since` (an ISO UTC timestamp)."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT correct, answered_at FROM practice_log WHERE owner = ? AND answered_at >= ? ORDER BY answered_at",
            (owner, since),
        ).fetchall()
    return [{"correct": bool(row["correct"]), "answered_at": row["answered_at"]} for row in rows]
