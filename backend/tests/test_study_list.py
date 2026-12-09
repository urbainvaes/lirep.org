import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from starlette.requests import Request

from app import store, studies


class StudyListTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()

    def test_the_list_has_what_a_card_says_of_the_tree_not_the_tree(self):
        # 1.e4 e5 2.Nf3, and 1...c5: starting from 1...e5.
        tree = store._tree_from_moves(["e4", "e5", "Nf3"])
        tree["nodes"][4] = {"id": 4, "san": "c5", "parentId": 1, "children": []}
        tree["nodes"][1]["children"].append(4)
        tree["nextId"] = 5
        study = store.create_study("alice", "Open games", tree, {}, "white", start_node_id=2)
        request = Request({"type": "http", "session": {"username": "alice"}})

        (item,) = studies.list_studies(request)
        self.assertNotIn("tree", item)
        self.assertNotIn("evals", item)
        self.assertEqual((item["moves"], item["lines"], item["startLine"]), (4, 2, ["e4", "e5"]))
        for key in ("id", "name", "side", "startNodeId", "stats", "archived", "gameCount", "movesFingerprint"):
            self.assertEqual(item[key], {**study, "gameCount": 0}[key], key)
        # The study itself still comes whole.
        self.assertIn("tree", studies.get_study(study["id"], request))


if __name__ == "__main__":
    unittest.main()
