import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from starlette.requests import Request

from app import auth, store


class FakeResponse:
    def __init__(self, body):
        self.status_code = 200
        self._body = body

    def json(self):
        return self._body


class FakeLichess:
    """Lichess's token and account endpoints, as httpx.AsyncClient."""

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, **kwargs):
        return FakeResponse({"access_token": "token"})

    async def get(self, url, **kwargs):
        return FakeResponse({"username": "Alice"})


def sign_in():
    """Lichess's redirect back to the callback, once the player approved."""
    session = {"oauth_state": "state", "oauth_verifier": "verifier"}
    request = Request({"type": "http", "session": session})
    with patch.object(auth.httpx, "AsyncClient", FakeLichess):
        return asyncio.run(auth.callback(request, code="code", state="state"))


class NewAccountTipsTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()

    def cookies(self, response):
        return [value for name, value in response.raw_headers if name == b"set-cookie"]

    def test_the_sign_in_that_creates_an_account_leaves_the_cookie(self):
        response = sign_in()
        self.assertEqual(response.status_code, 307)
        (cookie,) = self.cookies(response)
        self.assertTrue(cookie.startswith(f"{auth.NEW_ACCOUNT_COOKIE}=1;".encode()))
        self.assertIn(b"Path=/", cookie)
        self.assertNotIn(b"HttpOnly", cookie)  # tips.ts reads it

    def test_signing_in_again_does_not(self):
        sign_in()
        self.assertEqual(self.cookies(sign_in()), [])


if __name__ == "__main__":
    unittest.main()
