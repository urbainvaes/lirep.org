"""The accounts: registration, preferences, anonymity, deletion."""

import json
from typing import Any

from ..config import SERVER_CACHE_USERS, USER_ALIASES
from .browse import _add_default_studies
from .db import _connect
from .forum import DELETED_AUTHOR


def register_user(username: str) -> int:
    """Returns the user's number (1 for the first registered), registering them
    on first sight."""
    with _connect() as conn:
        row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
        if row is None:
            # Insert only when missing: even an ignored INSERT would use up an
            # AUTOINCREMENT value and leave gaps in the numbering.
            conn.execute("INSERT OR IGNORE INTO users (username) VALUES (?)", (username,))
            row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
    assert row is not None
    return int(row["id"])


# A new account's preferences (auth.py's PreferencesIn): the Grand Teton
# behind the pages, as for visitors without an account (background.ts).
# Accounts from before have none, and keep no picture.
NEW_ACCOUNT_PREFERENCES = {"background": "tetons"}


def register_user_limited(username: str, limit: int) -> int | None:
    """Like register_user, but a *new* user is refused (None) once `limit`
    users exist (0 = no limit). Users already registered always get their
    number back. The check and the insert share one write transaction, so two
    simultaneous first sign-ins cannot both take the last place. A new user
    gets the default studies (DEFAULT_STUDIES) and preferences
    (NEW_ACCOUNT_PREFERENCES) in it too: this is where a sign-in creates an
    account."""
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
        if row is None:
            if limit and conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"] >= limit:
                return None
            conn.execute(
                "INSERT INTO users (username, preferences) VALUES (?, ?)",
                (username, json.dumps(NEW_ACCOUNT_PREFERENCES)),
            )
            row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
            _add_default_studies(conn, username)
    assert row is not None
    return int(row["id"])


def touch_user(username: str) -> None:
    """Records that the user was seen now (at most once an hour), for the
    Community page's "active this week" count. Registers them if needed."""
    with _connect() as conn:
        cur = conn.execute(
            """
            UPDATE users SET last_seen_at = datetime('now')
            WHERE username = ? AND (last_seen_at IS NULL OR last_seen_at < datetime('now', '-1 hour'))
            """,
            (username,),
        )
        if cur.rowcount == 0 and conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone() is None:
            conn.execute(
                "INSERT OR IGNORE INTO users (username, last_seen_at) VALUES (?, datetime('now'))", (username,)
            )


def list_users() -> list[dict[str, Any]]:
    """Everyone registered, in registration order, with how many of their
    studies are shared."""
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT u.id, u.username, u.created_at, u.anonymous,
                   (SELECT COUNT(*) FROM studies s
                     WHERE s.owner = u.username COLLATE NOCASE AND s.shared = 1 AND s.archived_at IS NULL) AS shared
            FROM users u ORDER BY u.id
            """
        ).fetchall()
    return [
        {
            "number": row["id"],
            "username": row["username"],
            "joined": row["created_at"],
            "sharedStudies": row["shared"],
            "anonymous": bool(row["anonymous"]),
        }
        for row in rows
    ]


def get_user(username: str) -> dict[str, Any] | None:
    """A registered user (matched case-insensitively), or None."""
    with _connect() as conn:
        row = conn.execute(
            "SELECT id, username, created_at, anonymous FROM users WHERE username = ? COLLATE NOCASE", (username,)
        ).fetchone()
    if row is None:
        return None
    return {
        "number": row["id"],
        "username": row["username"],
        "joined": row["created_at"],
        "anonymous": bool(row["anonymous"]),
    }


def set_user_anonymous(username: str, anonymous: bool) -> bool:
    """False if the user is not registered."""
    with _connect() as conn:
        cur = conn.execute(
            "UPDATE users SET anonymous = ? WHERE username = ? COLLATE NOCASE", (1 if anonymous else 0, username)
        )
    return cur.rowcount > 0


def user_preferences(username: str) -> dict[str, Any]:
    """The account's preferences; empty until one is chosen."""
    with _connect() as conn:
        row = conn.execute("SELECT preferences FROM users WHERE username = ? COLLATE NOCASE", (username,)).fetchone()
    return json.loads(row["preferences"]) if row and row["preferences"] else {}


def set_user_preferences(username: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    """Merges `updates` into the account's preferences; None if the user
    is not registered."""
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT preferences FROM users WHERE username = ? COLLATE NOCASE", (username,)).fetchone()
        if row is None:
            return None
        preferences = {**(json.loads(row["preferences"]) if row["preferences"] else {}), **updates}
        conn.execute(
            "UPDATE users SET preferences = ? WHERE username = ? COLLATE NOCASE", (json.dumps(preferences), username)
        )
    return preferences


def server_cache_state(username: str) -> tuple[bool, bool]:
    """Whether the user may keep their data on the server, and whether they do."""
    with _connect() as conn:
        row = conn.execute(
            "SELECT id, server_cache FROM users WHERE username = ? COLLATE NOCASE", (username,)
        ).fetchone()
    allowed = row is not None and row["id"] in SERVER_CACHE_USERS
    return allowed, allowed and row["server_cache"] != 0


def set_server_cache(username: str, enabled: bool) -> bool:
    """False if the user is not registered."""
    with _connect() as conn:
        cur = conn.execute(
            "UPDATE users SET server_cache = ? WHERE username = ? COLLATE NOCASE", (1 if enabled else 0, username)
        )
    return cur.rowcount > 0


def anonymous_usernames() -> set[str]:
    """The lowercased usernames of the players who chose to be anonymous."""
    with _connect() as conn:
        rows = conn.execute("SELECT username FROM users WHERE anonymous = 1").fetchall()
    return {row["username"].lower() for row in rows}


def user_aliases() -> dict[str, str]:
    """The pen names of the players in USER_ALIASES, by lowercased username."""
    if not USER_ALIASES:
        return {}
    numbers = list(USER_ALIASES)
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT id, username FROM users WHERE id IN ({','.join('?' * len(numbers))})", numbers
        ).fetchall()
    return {row["username"].lower(): USER_ALIASES[row["id"]] for row in rows}


def delete_account(username: str) -> None:
    """Deletes a player and everything that is theirs: studies (with their
    games and practice history), practice log, Bullet runs, cached rating, and forum posts. A topic they
    started that others replied to is kept for those replies, with its author
    and opening post replaced; without replies it is deleted."""
    with _connect() as conn:
        study_ids = [r[0] for r in conn.execute("SELECT id FROM studies WHERE owner = ? COLLATE NOCASE", (username,))]
        conn.executemany("DELETE FROM study_games WHERE study_id = ?", [(i,) for i in study_ids])
        conn.execute("DELETE FROM practice_state WHERE owner = ? COLLATE NOCASE", (username,))
        conn.execute("DELETE FROM practice_log WHERE owner = ? COLLATE NOCASE", (username,))
        conn.execute("DELETE FROM bullet_runs WHERE owner = ? COLLATE NOCASE", (username,))
        conn.execute("DELETE FROM studies WHERE owner = ? COLLATE NOCASE", (username,))
        conn.execute("DELETE FROM rating_cache WHERE username = ? COLLATE NOCASE", (username,))

        for (topic_id,) in conn.execute(
            "SELECT id FROM forum_topics WHERE author = ? COLLATE NOCASE", (username,)
        ).fetchall():
            others = conn.execute(
                "SELECT COUNT(*) FROM forum_posts WHERE topic_id = ? AND author != ? COLLATE NOCASE", (topic_id, username)
            ).fetchone()[0]
            if others:
                first = conn.execute("SELECT MIN(id) FROM forum_posts WHERE topic_id = ?", (topic_id,)).fetchone()[0]
                conn.execute(
                    "UPDATE forum_posts SET author = ?, body = ? WHERE id = ?",
                    (DELETED_AUTHOR, "This post was deleted with its author's account.", first),
                )
                conn.execute("UPDATE forum_topics SET author = ? WHERE id = ?", (DELETED_AUTHOR, topic_id))
            else:
                conn.execute("DELETE FROM forum_posts WHERE topic_id = ?", (topic_id,))
                conn.execute("DELETE FROM forum_topics WHERE id = ?", (topic_id,))
        conn.execute("DELETE FROM forum_posts WHERE author = ? COLLATE NOCASE", (username,))
        # A topic's last activity follows its remaining posts.
        conn.execute(
            """
            UPDATE forum_topics SET last_post_at =
                (SELECT MAX(created_at) FROM forum_posts WHERE topic_id = forum_topics.id)
            """
        )
        conn.execute("DELETE FROM users WHERE username = ? COLLATE NOCASE", (username,))
