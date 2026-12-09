import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import store
from app.store import schema


class SchemaTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "test.db"
        db = patch.object(store.db, "DB_PATH", self.path)
        db.start()
        self.addCleanup(db.stop)

    def version(self) -> int:
        with store._connect() as conn:
            return conn.execute("PRAGMA user_version").fetchone()[0]

    def test_a_new_database_gets_every_step_once(self):
        store.init_db()
        self.assertEqual(self.version(), len(schema.MIGRATIONS))
        ran = []
        with patch.object(schema, "MIGRATIONS", [*schema.MIGRATIONS, lambda conn: ran.append("next")]):
            store.init_db()
            store.init_db()
        # Only the new step, and only once.
        self.assertEqual(ran, ["next"])
        self.assertEqual(self.version(), len(schema.MIGRATIONS) + 1)

    def test_the_database_is_in_write_ahead_mode(self):
        store.init_db()
        with store._connect() as conn:
            self.assertEqual(conn.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            # A read in progress doesn't keep another connection from writing.
            conn.execute("BEGIN")
            conn.execute("SELECT COUNT(*) FROM studies").fetchone()
            store.create_study("alice", "Test", store._tree_from_moves(["e4"]), {}, "white")

    def test_a_background_taken_out_of_the_site_gives_way_to_the_default(self):
        store.init_db()
        for user, background in (("alice", "great-wave"), ("bob", "carina"), ("carol", "https://example.com/a.jpg")):
            store.register_user(user)
            store.set_user_preferences(user, {"background": background, "palette": "green"})
        with store._connect() as conn:
            schema._retired_backgrounds(conn)
        self.assertEqual(store.user_preferences("alice"), {"background": "tetons", "palette": "green"})
        self.assertEqual(store.user_preferences("bob")["background"], "carina")
        self.assertEqual(store.user_preferences("carol")["background"], "https://example.com/a.jpg")

    def test_a_database_from_before_the_numbering_keeps_its_data(self):
        # As the first versions made it: the moves as a list, no users table.
        conn = sqlite3.connect(self.path)
        conn.execute(
            "CREATE TABLE studies (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, name TEXT NOT NULL,"
            " moves TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),"
            " updated_at TEXT NOT NULL DEFAULT (datetime('now')))"
        )
        conn.execute("INSERT INTO studies (owner, name, moves) VALUES ('alice', 'Old', '[\"e4\", \"e5\"]')")
        conn.commit()
        conn.close()

        store.init_db()
        self.assertEqual(self.version(), len(schema.MIGRATIONS))
        (study,) = store.list_studies("alice")
        self.assertEqual([node["san"] for node in study["tree"]["nodes"].values()][1:], ["e4", "e5"])
        self.assertEqual(study["side"], "white")
        self.assertIsNotNone(store.get_user("alice"))


if __name__ == "__main__":
    unittest.main()
