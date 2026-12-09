import json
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


class StudyRevisionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()
        self.request = Request({"type": "http", "session": {"username": "alice"}})
        self.study = store.create_study("alice", "Test", store._tree_from_moves(["e4"]), {}, "white")

    def save(self, moves, revision):
        # (As it comes over the wire: JSON, with text keys.)
        tree = json.loads(json.dumps(store._tree_from_moves(moves)))
        payload = studies.StudyIn(name="Test", tree=tree, revision=revision)
        return studies.update_study(self.study["id"], payload, self.request)

    def test_a_save_from_an_older_revision_is_refused(self):
        self.assertEqual(self.study["revision"], 0)
        # Two tabs open on the study; the first saves.
        first = self.save(["e4", "e5"], 0)
        self.assertEqual(first["revision"], 1)
        # The second, still on revision 0, would replace that: refused.
        with self.assertRaises(studies.HTTPException) as refused:
            self.save(["e4", "c5"], 0)
        self.assertEqual(refused.exception.status_code, 409)
        kept = store.get_study("alice", self.study["id"])
        self.assertEqual([n["san"] for n in kept["tree"]["nodes"].values()][1:], ["e4", "e5"])
        # The first goes on saving from where it is.
        self.assertEqual(self.save(["e4", "e5", "Nf3"], 1)["revision"], 2)
        # A save that changes nothing is no new revision, and is accepted
        # from any revision: the other tab, behind, just playing through.
        self.assertEqual(self.save(["e4", "e5", "Nf3"], 2)["revision"], 2)
        self.assertEqual(self.save(["e4", "e5", "Nf3"], 0)["revision"], 2)
        # Without a revision (an older page, or "save mine anyway"), as before.
        self.assertEqual(self.save(["e4", "c5"], None)["revision"], 3)

    def test_settings_saved_from_the_stats_page_are_a_new_revision(self):
        settings = studies.ExplorerSettings()
        saved = studies.set_explorer_settings(self.study["id"], settings, self.request)
        self.assertEqual(saved["revision"], 1)
        with self.assertRaises(studies.HTTPException):
            self.save(["e4", "e5"], 0)
        # Sharing or archiving isn't: the editor doesn't save those.
        store.set_study_shared("alice", self.study["id"], False)
        self.assertEqual(store.get_study("alice", self.study["id"])["revision"], 1)
