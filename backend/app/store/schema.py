"""The database's schema, brought up to date at start.

The schema changes in numbered steps (MIGRATIONS). A database remembers
how many it has had (SQLite's `PRAGMA user_version`), and init_db runs the
ones after that, each once. To change the schema, add a function at the
end of MIGRATIONS; never edit a step that has been deployed."""

import json
import sqlite3
from collections.abc import Callable

from .db import _connect
from .study_rows import DEFAULT_EXPLORER_SETTINGS, DEFAULT_SIDE, _tree_from_moves


def _baseline(conn: sqlite3.Connection) -> None:
    """Step 1: the schema as it stood when the steps were first numbered.
    Until then every start ran all of this, each change guarded by a check
    that it was still to make; so it brings a database of any earlier age,
    or a new one, to the same schema."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS studies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            owner TEXT NOT NULL,
            name TEXT NOT NULL,
            tree TEXT NOT NULL,
            explorer_settings TEXT NOT NULL DEFAULT '{}',
            side TEXT NOT NULL DEFAULT 'white',
            stats TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(studies)")}
    if "moves" in columns:
        if "tree" not in columns:
            conn.execute("ALTER TABLE studies ADD COLUMN tree TEXT")
            for row in conn.execute("SELECT id, moves FROM studies"):
                tree = _tree_from_moves(json.loads(row["moves"]))
                conn.execute("UPDATE studies SET tree = ? WHERE id = ?", (json.dumps(tree), row["id"]))
        conn.execute("ALTER TABLE studies DROP COLUMN moves")
        columns.discard("moves")

    if "explorer_settings" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN explorer_settings TEXT")
        conn.execute(
            "UPDATE studies SET explorer_settings = ? WHERE explorer_settings IS NULL",
            (json.dumps(DEFAULT_EXPLORER_SETTINGS),),
        )

    if "side" not in columns:
        conn.execute(f"ALTER TABLE studies ADD COLUMN side TEXT NOT NULL DEFAULT '{DEFAULT_SIDE}'")

    if "stats" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN stats TEXT")

    if "evals" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN evals TEXT")

    if "start_node_id" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN start_node_id INTEGER")

    # Sharing with the Community page: public by default, and the owner can
    # switch it off per study. (Databases that got the column before this
    # default existed keep their stored values.)
    if "shared" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN shared INTEGER NOT NULL DEFAULT 1")
    # The study's game sections, in order: a JSON list of names (see
    # study_games), so a section keeps its place even while empty.
    if "game_sections" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN game_sections TEXT")
    # When the owner archived the study (NULL: not archived). Archived
    # studies are kept, apart on the home page, and are off the Practice
    # and Community pages; `shared` keeps the owner's choice for when
    # it's restored.
    if "archived_at" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN archived_at TEXT")
    # The study's place on the owner's home page, set by dragging its
    # card (NULL: never placed; see list_studies).
    if "position" not in columns:
        conn.execute("ALTER TABLE studies ADD COLUMN position INTEGER")

    # Registration order: users.id is the user number, starting at 1. Lichess
    # usernames are case-insensitive. Accounts that existed before this table
    # (known only through their studies) are numbered by their first study.
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    user_columns = {row["name"] for row in conn.execute("PRAGMA table_info(users)")}
    if "last_seen_at" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN last_seen_at TEXT")
    # Anonymous players keep sharing their studies, but their name is not
    # shown next to them (see community.py).
    if "anonymous" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 0")
    # Whether a user allowed server storage keeps their Stockfish and
    # Explorer data there: NULL until they choose, meaning yes.
    if "server_cache" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN server_cache INTEGER")
    # The account's preferences (how badges look: see auth.py's
    # PreferencesIn), as JSON; NULL until one is chosen.
    if "preferences" not in user_columns:
        conn.execute("ALTER TABLE users ADD COLUMN preferences TEXT")
    # The server's cache of Explorer answers and Stockfish evaluations,
    # shared by the users allowed server storage (see cache.py): an
    # answer is the browser's, by its cache key (explorerClient.ts), and
    # an evaluation is in centipawns, from White's point of view.
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS server_explorer_cache (
            key TEXT PRIMARY KEY,
            data TEXT NOT NULL,
            fetched_at REAL NOT NULL
        ) WITHOUT ROWID
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS server_eval_cache (
            fen TEXT NOT NULL,
            depth INTEGER NOT NULL,
            cp INTEGER NOT NULL,
            PRIMARY KEY (fen, depth)
        ) WITHOUT ROWID
        """
    )
    conn.execute(
        """
        INSERT OR IGNORE INTO users (username, created_at)
        SELECT owner, MIN(created_at) FROM studies
        WHERE owner COLLATE NOCASE NOT IN (SELECT username FROM users)
        GROUP BY owner
        ORDER BY MIN(created_at), MIN(id)
        """
    )

    # Lichess Explorer responses used to be cached here; the browser now
    # queries Lichess itself and caches them (see doc/explorer-cache.md).
    conn.execute("DROP TABLE IF EXISTS explorer_cache")

    # Games attached to a study (its Games page): the PGN (with the
    # player's comments on its positions), an older comment on the whole
    # game (moved into the PGN when the game's comments are next saved),
    # and the game's section and place within it.
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS study_games (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            study_id INTEGER NOT NULL,
            section TEXT NOT NULL,
            position INTEGER NOT NULL,
            pgn TEXT NOT NULL,
            comment TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS study_games_study ON study_games (study_id)")

    # The forum: topics, each with its posts (the first post opens the
    # topic). Authors are Lichess usernames, always shown.
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS forum_topics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            author TEXT NOT NULL,
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_post_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS forum_posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            topic_id INTEGER NOT NULL,
            author TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS forum_posts_topic ON forum_posts (topic_id, id)")

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS rating_cache (
            username TEXT PRIMARY KEY,
            bucket INTEGER NOT NULL,
            fetched_at TEXT NOT NULL
        )
        """
    )

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS practice_state (
            owner TEXT NOT NULL,
            study_id INTEGER NOT NULL,
            node_id INTEGER NOT NULL,
            streak INTEGER NOT NULL DEFAULT 0,
            tau_days REAL NOT NULL DEFAULT 1.0,
            last_seen_at TEXT NOT NULL,
            PRIMARY KEY (owner, study_id, node_id)
        )
        """
    )

    # One row per practice answer, for the Practice page's activity
    # calendar. It outlives the study it was practiced in: deleting a
    # study doesn't erase the days you practiced it. Created after
    # practice_state existed, so a new log starts with each position's
    # last attempt, the only one practice_state remembers.
    has_log = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'practice_log'"
    ).fetchone()
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS practice_log (
            owner TEXT NOT NULL,
            study_id INTEGER NOT NULL,
            node_id INTEGER NOT NULL,
            correct INTEGER NOT NULL,
            answered_at TEXT NOT NULL
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS practice_log_owner ON practice_log (owner, answered_at)")

    # One row per Bullet run (see doc/bullet.md): the Practice page shows
    # successes out of all runs, and out of the last BULLET_RECENT_RUNS.
    # Like practice_log, it outlives the study.
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS bullet_runs (
            owner TEXT NOT NULL,
            study_id INTEGER NOT NULL,
            success INTEGER NOT NULL,
            reason TEXT NOT NULL,
            moves INTEGER NOT NULL,
            time_ms INTEGER NOT NULL,
            finished_at TEXT NOT NULL,
            selection TEXT NOT NULL DEFAULT 'explorer'
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS bullet_runs_owner ON bullet_runs (owner, study_id, finished_at)")
    # How the run's line was chosen (explorer, uniform or cycle); runs from
    # before the choice existed used the Explorer's frequencies.
    if "selection" not in {row["name"] for row in conn.execute("PRAGMA table_info(bullet_runs)")}:
        conn.execute("ALTER TABLE bullet_runs ADD COLUMN selection TEXT NOT NULL DEFAULT 'explorer'")
    if not has_log:
        conn.execute(
            """
            INSERT INTO practice_log (owner, study_id, node_id, correct, answered_at)
            SELECT owner, study_id, node_id, streak > 0, last_seen_at FROM practice_state
            """
        )


def _event_ids(conn: sqlite3.Connection) -> None:
    """Step 2: an id for each practice answer and Bullet run, chosen by the
    app that sends it, unique per account: one sent again (its first
    answer from the server was lost on the way) is then recognised, and
    counted once. NULL for those from before, and from pages that send
    none."""
    for table in ("practice_log", "bullet_runs"):
        conn.execute(f"ALTER TABLE {table} ADD COLUMN event_id TEXT")
        conn.execute(f"CREATE UNIQUE INDEX {table}_event ON {table} (owner, event_id) WHERE event_id IS NOT NULL")


def _study_revision(conn: sqlite3.Connection) -> None:
    """Step 3: a study's revision, one more at each save of its moves, name,
    settings or starting point: a page that saves says which revision it
    edited, and is refused if the study has changed since (another tab,
    another device), rather than overwriting that change unseen."""
    conn.execute("ALTER TABLE studies ADD COLUMN revision INTEGER NOT NULL DEFAULT 0")


def _retired_backgrounds(conn: sqlite3.Connection) -> None:
    """Step 4: background pictures were taken out of the site's (and others
    added). An account that had chosen one of them gets the default
    picture, as a new account has, rather than none."""
    retired = {
        "andromeda", "earthset", "aurora", "sand-sea", "monument-valley",
        "bamboo", "hoh-rainforest", "great-wave", "tropical-beach", "ripples",
        "forest-sunbeams", "rosette", "white-sands", "bryce-snow",
    }  # fmt: skip
    for row in conn.execute("SELECT id, preferences FROM users WHERE preferences IS NOT NULL").fetchall():
        try:
            preferences = json.loads(row["preferences"])
        except ValueError:
            continue
        if isinstance(preferences, dict) and preferences.get("background") in retired:
            preferences["background"] = "tetons"
            conn.execute("UPDATE users SET preferences = ? WHERE id = ?", (json.dumps(preferences), row["id"]))


MIGRATIONS: list[Callable[[sqlite3.Connection], None]] = [_baseline, _event_ids, _study_revision, _retired_backgrounds]


def init_db() -> None:
    with _connect() as conn:
        # Write-ahead logging: reads no longer wait for a write nor block
        # one, so requests at the same time don't end in "database is
        # locked". The database file keeps the mode once set; its pages
        # are then spread over lirep.db and lirep.db-wal, so copy it with
        # SQLite's backup (deploy/backup-db.sh), not with cp.
        conn.execute("PRAGMA journal_mode = WAL")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        for number, migrate in enumerate(MIGRATIONS[version:], start=version + 1):
            migrate(conn)
            conn.execute(f"PRAGMA user_version = {number}")
