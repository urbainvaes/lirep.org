import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import store
from app.studies import ExplorerSettings


class DefaultStudiesTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        db = patch.object(store.db, "DB_PATH", self.directory / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()

    def test_a_new_account_starts_with_the_queens_gambit_and_its_declined(self):
        store.register_user_limited("alice", 0)
        studies = store.list_studies("alice")
        self.assertEqual(
            [(s["name"], s["side"], s["shared"]) for s in studies],
            [
                ("Example opening: Queen's Gambit", "white", False),
                ("Example opening: Queen's Gambit Declined", "black", False),
            ],
        )
        for study in studies:
            nodes = study["tree"]["nodes"]
            line = []
            node_id = study["startNodeId"]
            while node_id != study["tree"]["rootId"]:
                line.insert(0, nodes[str(node_id)]["san"])
                node_id = nodes[str(node_id)]["parentId"]
            self.assertEqual(line, ["d4", "d5", "c4"] if study["side"] == "white" else ["d4", "d5", "c4", "e6"])
            # As the Browse page's Import sets them: blitz, 1600+.
            settings = ExplorerSettings(**study["explorerSettings"])
            self.assertEqual((settings.minRating, settings.speeds), (1600, ["blitz"]))

    def test_with_their_stats_up_to_date(self):
        store.register_user_limited("alice", 0)
        for study in store.list_studies("alice"):
            stats = study["stats"]
            # Calculated from these very moves: the Stats page shows them as current.
            self.assertEqual(stats["winProbabilityMovesFingerprint"], study["movesFingerprint"])
            self.assertEqual(stats["evalMovesFingerprint"], study["movesFingerprint"])
            self.assertTrue(0 < stats["winProbability"] < 1)
            self.assertIsInstance(stats["evalCp"], float)
            # With the study's own Explorer settings.
            settings = study["explorerSettings"]
            self.assertEqual(
                (stats["source"], stats["database"], stats["minRating"], stats["speeds"]),
                (settings["source"], settings["database"], settings["minRating"], settings["speeds"]),
            )

    def test_only_once(self):
        store.register_user_limited("alice", 0)
        store.register_user_limited("alice", 0)
        self.assertEqual(len(store.list_studies("alice")), 2)

    def test_a_new_account_has_the_grand_teton_behind_its_pages(self):
        store.register_user_limited("alice", 0)
        self.assertEqual(store.user_preferences("alice"), {"background": "tetons"})
        # An account from before, made without them, keeps none.
        store.register_user("bob")
        self.assertEqual(store.user_preferences("bob"), {})

    def test_not_for_an_account_refused(self):
        store.register_user_limited("alice", 1)
        self.assertIsNone(store.register_user_limited("bob", 1))
        self.assertEqual(store.list_studies("bob"), [])

    def test_without_the_file_the_account_is_still_made(self):
        with patch.object(store.browse, "BROWSE_OPENINGS_PATH", self.directory / "missing.json"), self.assertLogs(store.logger, "WARNING"):
            self.assertEqual(store.register_user_limited("alice", 0), 1)
        self.assertEqual(store.list_studies("alice"), [])


if __name__ == "__main__":
    unittest.main()
