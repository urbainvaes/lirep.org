import tempfile
import unittest
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch

from app import practice, store


class AccountDeletionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()

    def rows_naming(self, username: str) -> dict[str, int]:
        """How many rows of each table hold `username` in any text column."""
        found = {}
        with store._connect() as conn:
            tables = [r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
            for table in tables:
                columns = [c["name"] for c in conn.execute(f"PRAGMA table_info({table})") if "TEXT" in c["type"].upper()]
                count = sum(
                    conn.execute(f"SELECT COUNT(*) FROM {table} WHERE {column} = ? COLLATE NOCASE", (username,)).fetchone()[0]
                    for column in columns
                )
                if count:
                    found[table] = count
        return found

    def test_nothing_of_a_deleted_account_is_left_in_any_table(self):
        now = datetime.now(UTC).isoformat()
        for user in ("alice", "bob"):
            store.register_user(user)
            study = store.create_study(user, "Test", store._tree_from_moves(["e4"]), {}, "white")
            store.record_practice_attempt(user, study["id"], 1, True, now, practice.apply_answer)
            store.log_bullet_run(user, study["id"], True, "finished", 3, 9000, now)
            store.add_study_games(study["id"], "Games", [{"pgn": "1. e4 *", "comment": ""}])
            topic = store.create_forum_topic(user, "general", "Hello", "A first post")
            store.add_forum_post(topic, user, "A reply")
        with store._connect() as conn:
            conn.execute("INSERT INTO rating_cache (username, bucket, fetched_at) VALUES ('alice', 1600, ?)", (now,))
        # Every table that can name an account does, before.
        self.assertEqual(
            set(self.rows_naming("alice")),
            {"users", "studies", "practice_state", "practice_log", "bullet_runs", "rating_cache", "forum_topics", "forum_posts"},
        )
        alice_studies = [s["id"] for s in store.list_studies("alice")]

        store.delete_account("alice")

        self.assertEqual(self.rows_naming("alice"), {})
        with store._connect() as conn:
            for study_id in alice_studies:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM study_games WHERE study_id = ?", (study_id,)).fetchone()[0], 0)
        # Another account's rows are untouched.
        self.assertEqual(
            set(self.rows_naming("bob")), {"users", "studies", "practice_state", "practice_log", "bullet_runs", "forum_topics", "forum_posts"}
        )
        self.assertEqual(store.bullet_outcomes("bob"), {store.list_studies("bob")[0]["id"]: [(True, now)]})


if __name__ == "__main__":
    unittest.main()
