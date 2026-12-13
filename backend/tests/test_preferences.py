import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError
from starlette.requests import Request

from app import auth, store


class PreferencesTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()
        store.register_user("alice")
        self.request = Request({"type": "http", "session": {"username": "alice", "access_token": "x"}})

    def me(self):
        return asyncio.run(auth.me(self.request))

    def test_saved_with_the_account_merged_and_returned_by_me(self):
        self.assertEqual(self.me()["preferences"], {})
        auth.set_preferences(auth.PreferencesIn(badgeShine="flat"), self.request)
        auth.set_preferences(auth.PreferencesIn(badgeIcons="lichess"), self.request)
        auth.set_preferences(auth.PreferencesIn(palette="green"), self.request)
        auth.set_preferences(auth.PreferencesIn(background="https://example.com/space.jpg"), self.request)
        auth.set_preferences(auth.PreferencesIn(background="carina"), self.request)
        self.assertEqual(self.me()["preferences"], {"badgeShine": "flat", "badgeIcons": "lichess", "palette": "green", "background": "carina"})
        # Which part of the picture shows: saved with the rest.
        auth.set_preferences(auth.PreferencesIn(backgroundPosition="top"), self.request)
        self.assertEqual(self.me()["preferences"]["backgroundPosition"], "top")
        auth.set_preferences(auth.PreferencesIn(backgroundTransparency="full"), self.request)
        self.assertEqual(self.me()["preferences"]["backgroundTransparency"], "full")
        self.assertEqual(self.me()["preferences"]["background"], "carina")
        # The boards' look: a board and a piece set, or Lichess's again.
        auth.set_preferences(auth.PreferencesIn(boardTheme="blue-marble"), self.request)
        auth.set_preferences(auth.PreferencesIn(pieceSet="staunty"), self.request)
        auth.set_preferences(auth.PreferencesIn(boardTheme="lichess"), self.request)
        preferences = self.me()["preferences"]
        self.assertEqual((preferences["boardTheme"], preferences["pieceSet"]), ("lichess", "staunty"))

    def test_unknown_values_and_fields_are_refused(self):
        for bad in (
            {"badgeShine": "sparkly"},
            {"badgeIcons": "emoji"},
            {"palette": "pink"},
            {"background": "pluto"},
            {"backgroundPosition": "left"},
            {"backgroundTransparency": "none"},
            {"boardTheme": "../x"},
            {"pieceSet": 'a"b'},
            {"background": "http://example.com/a.jpg"},
            {"background": 'https://example.com/a.jpg") ; x: url("y'},
            {"theme": "dark"},
        ):
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                auth.PreferencesIn(**bad)

    def test_signed_out_cannot_save(self):
        request = Request({"type": "http", "session": {}})
        with self.assertRaises(HTTPException) as error:
            auth.set_preferences(auth.PreferencesIn(badgeShine="flat"), request)
        self.assertEqual(error.exception.status_code, 401)


class LogoutTests(unittest.TestCase):
    def logout(self, next=None):
        request = Request({"type": "http", "session": {"username": "alice"}})
        response = asyncio.run(auth.logout(request, next))
        self.assertEqual(request.session, {})
        return response.headers["location"]

    def test_lands_on_the_given_local_path_else_the_home_page(self):
        self.assertEqual(self.logout("/m/"), f"{auth.FRONTEND_URL}/m/")
        self.assertEqual(self.logout(), auth.FRONTEND_URL)
        for elsewhere in ("https://evil.example", "//evil.example", "/\\evil.example"):
            with self.subTest(next=elsewhere):
                self.assertEqual(self.logout(elsewhere), auth.FRONTEND_URL)


if __name__ == "__main__":
    unittest.main()
