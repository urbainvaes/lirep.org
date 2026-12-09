import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

from app import store, studies
from app.studies import ExplorerSettings


def request(username=None):
    session = {"username": username, "access_token": "x"} if username else {}
    return Request({"type": "http", "session": session})


class BrowseImportTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()
        store.register_user("alice")  # registered without the default studies

    def test_import_has_the_browse_settings_and_stats(self):
        study = studies.import_browse_opening("caro-kann", request("alice"))
        self.assertEqual((study["name"], study["side"], study["shared"]), ("Caro-Kann Defence", "black", True))
        settings = ExplorerSettings(**study["explorerSettings"])
        self.assertEqual(
            (settings.source, settings.minRating, settings.speeds, settings.leafValue, settings.depth),
            ("lichess", 1600, ["blitz"], "explorer", 16),
        )
        stats = study["stats"]
        self.assertEqual(stats["winProbabilityMovesFingerprint"], study["movesFingerprint"])
        self.assertEqual(stats["evalMovesFingerprint"], study["movesFingerprint"])
        # As calculated for the Browse page, its date included.
        browse = json.loads((Path(__file__).parents[2] / "frontend/public/openings/stats.json").read_text())
        entry = browse["openings"]["caro-kann"]
        self.assertEqual(
            (stats["winProbability"], stats["evalCp"], stats["winProbabilityCalculatedAt"]),
            (entry["winProbability"], entry["evalCp"], entry["scoreCalculatedAt"]),
        )
        self.assertEqual([s["id"] for s in store.list_studies("alice")], [study["id"]])

    def test_each_opening_imports_with_current_stats(self):
        for slug in json.loads(store.browse.BROWSE_OPENINGS_PATH.read_text())["openings"]:
            with self.subTest(slug=slug):
                study = store.import_browse_opening("alice", slug)
                self.assertEqual(study["stats"]["winProbabilityMovesFingerprint"], study["movesFingerprint"])
                self.assertEqual(study["stats"]["evalMovesFingerprint"], study["movesFingerprint"])

    def test_no_such_opening(self):
        with self.assertRaises(HTTPException) as caught:
            studies.import_browse_opening("bongcloud", request("alice"))
        self.assertEqual(caught.exception.status_code, 404)

    def test_signed_out(self):
        with self.assertRaises(HTTPException) as caught:
            studies.import_browse_opening("caro-kann", request())
        self.assertEqual(caught.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main()
