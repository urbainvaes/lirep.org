import base64
import hashlib
import logging
import re
import secrets
from typing import Annotated, Literal
from urllib.parse import quote, urlencode

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .config import FRONTEND_URL, HTTP_TIMEOUT, LICHESS_CLIENT_ID, MAX_USERS, REDIRECT_URI, SESSION_HTTPS_ONLY
from .store import (
    delete_account,
    get_user,
    register_user,
    register_user_limited,
    server_cache_state,
    set_user_anonymous,
    set_user_preferences,
    touch_user,
    user_aliases,
    user_preferences,
)

logger = logging.getLogger(__name__)

AUTHORIZE_URL = "https://lichess.org/oauth"
TOKEN_URL = "https://lichess.org/api/token"
ACCOUNT_URL = "https://lichess.org/api/account"
PREFERENCES_URL = "https://lichess.org/api/account/preferences"

# preference:read is needed to read the user's board theme / piece set
# (see /api/board-theme below). Requesting it here means anyone who logged
# in before this scope was added needs to sign out and back in once.
OAUTH_SCOPE = "preference:read"

# Left by the sign-in that creates an account, for tips.ts (see callback).
NEW_ACCOUNT_COOKIE = "lirep-new-account"

router = APIRouter()


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _new_pkce_pair() -> tuple[str, str]:
    verifier = _b64url(secrets.token_bytes(32))
    challenge = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    return verifier, challenge


def _sign_in_error(message: str) -> RedirectResponse:
    # A full-page redirect to a static frontend page with a plain-English
    # explanation, instead of leaving the browser on /auth/callback showing
    # this backend's raw JSON error body (which is what a raised
    # HTTPException would render here). Also logged server-side, since the
    # message shown to the user is deliberately short on some internals
    # (raw exception text, exact status codes) that are more useful here
    # than on the page itself.
    logger.warning("sign-in failed: %s", message)
    return RedirectResponse(f"{FRONTEND_URL}/sign-in-error.html?message={quote(message)}")


def _lichess_error_detail(resp: httpx.Response) -> str:
    """A short, specific description of a non-200 response from lichess.org,
    pulling out whatever error text it sent rather than just a bare status
    code — Lichess's OAuth/API error bodies are usually
    `{"error": "...", "error_description": "..."}` or `{"error": "..."}`."""
    try:
        data = resp.json()
    except ValueError:
        return f"HTTP {resp.status_code}"
    detail = data.get("error_description") or data.get("error") or data.get("message")
    return f"HTTP {resp.status_code}: {detail}" if detail else f"HTTP {resp.status_code}"


def _local_path(path: str | None) -> str | None:
    """`path` if it's a path on this site ("/m/"), else None: a sign-in
    must not be able to send anyone to another site afterwards."""
    if not path or not path.startswith("/") or path.startswith("//") or "\\" in path:
        return None
    return path


@router.get("/auth/login")
def login(request: Request, next: str | None = None) -> RedirectResponse:
    """`next`: where to land once signed in, a path on this site (the mobile
    app's "/m/"); the home page by default."""
    verifier, challenge = _new_pkce_pair()
    state = secrets.token_urlsafe(16)
    request.session["oauth_verifier"] = verifier
    request.session["oauth_state"] = state
    request.session["oauth_next"] = _local_path(next)

    params = {
        "response_type": "code",
        "client_id": LICHESS_CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
        "state": state,
        "scope": OAUTH_SCOPE,
    }
    return RedirectResponse(f"{AUTHORIZE_URL}?{urlencode(params)}")


@router.get("/auth/callback")
async def callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
) -> RedirectResponse:
    if error:
        # Lichess sends this instead of `code` whenever authorization didn't
        # succeed (denied consent, invalid scope, etc.) — surface the real
        # reason instead of failing on a missing `code` param.
        return _sign_in_error(f"Lichess sign-in was not completed: {error_description or error} (error code: {error}).")

    if not code or not state:
        missing = ", ".join(name for name, value in (("code", code), ("state", state)) if not value)
        return _sign_in_error(
            f"Lichess's redirect back was missing required parameter(s): {missing}. This usually means the "
            "sign-in link was opened again after already being used, or was cut off. Please try signing in again."
        )

    expected_state = request.session.pop("oauth_state", None)
    verifier = request.session.pop("oauth_verifier", None)
    if not expected_state or not verifier:
        return _sign_in_error(
            "No sign-in session was found for this request. The most common cause is starting the sign-in on one "
            'address (e.g. "localhost:5173") and being redirected back to a different one (e.g. "127.0.0.1:5173") '
            "— browsers treat those as separate sites, so the cookie set when you clicked Sign in isn't sent back. "
            "It can also happen if cookies are blocked for this site, or if too long passed on the lichess.org "
            "page before approving. Please reload the page at the same address you started from and try again."
        )
    if state != expected_state:
        return _sign_in_error(
            "This sign-in request doesn't match the one that was started (the link may have already been used, "
            "or a sign-in was started in another tab in the meantime). Please try signing in again."
        )

    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
            token_resp = await client.post(
                TOKEN_URL,
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "code_verifier": verifier,
                    "redirect_uri": REDIRECT_URI,
                    "client_id": LICHESS_CLIENT_ID,
                },
            )
    except httpx.HTTPError as exc:
        return _sign_in_error(
            f"Could not reach lichess.org to complete sign-in ({type(exc).__name__}: {exc}). "
            "Please try again in a moment."
        )
    if token_resp.status_code != 200:
        return _sign_in_error(
            f"lichess.org rejected the sign-in request ({_lichess_error_detail(token_resp)}). Please try again."
        )

    access_token = token_resp.json()["access_token"]

    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
            account_resp = await client.get(ACCOUNT_URL, headers={"Authorization": f"Bearer {access_token}"})
    except httpx.HTTPError as exc:
        return _sign_in_error(
            f"Could not reach lichess.org to fetch your account ({type(exc).__name__}: {exc}). "
            "Please try again in a moment."
        )
    if account_resp.status_code != 200:
        return _sign_in_error(
            f"Could not retrieve your lichess.org account details ({_lichess_error_detail(account_resp)}). "
            "Please try again."
        )

    account = account_resp.json()
    new_account = get_user(account["username"]) is None
    if register_user_limited(account["username"], MAX_USERS) is None:
        # Beta is full: nothing is kept (no session), and the token is revoked.
        try:
            async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
                await client.delete(TOKEN_URL, headers={"Authorization": f"Bearer {access_token}"})
        except httpx.HTTPError:
            pass
        return _sign_in_error(
            f"lirep.org is in a closed beta limited to {MAX_USERS} users, and all places are taken. "
            "Please come back later."
        )
    request.session["access_token"] = access_token
    request.session["username"] = account["username"]
    request.session["title"] = account.get("title")
    touch_user(account["username"])
    next_path = _local_path(request.session.pop("oauth_next", None))
    response = RedirectResponse(f"{FRONTEND_URL}{next_path}" if next_path else FRONTEND_URL)
    if new_account:
        # A new account starts with tips on, even in a browser where they
        # were switched off: the website's tips.ts reads this cookie and
        # removes it (the mobile app has no tips, so it waits there).
        response.set_cookie(
            NEW_ACCOUNT_COOKIE, "1", max_age=30 * 24 * 3600, samesite="lax", secure=SESSION_HTTPS_ONLY
        )
    return response


async def _revoke_lichess_token(token: str) -> None:
    """Best effort: Lirep's access to the Lichess account ends either way
    when the session is cleared."""
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
            resp = await client.delete(TOKEN_URL, headers={"Authorization": f"Bearer {token}"})
        if resp.is_error:
            logger.warning("Lichess token revocation failed: HTTP %s", resp.status_code)
    except httpx.HTTPError as exc:
        logger.warning("Could not revoke Lichess token: %s", type(exc).__name__)


@router.get("/auth/logout")
async def logout(request: Request, next: str | None = None) -> RedirectResponse:
    """`next`: where to land once signed out, as for the sign-in (the
    mobile app's "/m/"); the home page by default."""
    token = request.session.pop("access_token", None)
    request.session.clear()
    if token:
        await _revoke_lichess_token(token)
    next_path = _local_path(next)
    return RedirectResponse(f"{FRONTEND_URL}{next_path}" if next_path else FRONTEND_URL)


class DeleteAccountIn(BaseModel):
    # The username, typed again: deleting can't happen by accident.
    confirm: str


@router.delete("/api/account")
async def delete_my_account(payload: DeleteAccountIn, request: Request) -> dict:
    """Deletes the signed-in player's account and everything that is theirs
    (see store.delete_account), then signs them out and revokes Lirep's
    Lichess token."""
    username = request.session.get("username")
    token = request.session.get("access_token")
    if not username or not token:
        raise HTTPException(status_code=401, detail="not authenticated")
    if payload.confirm.strip().lower() != username.lower():
        raise HTTPException(status_code=422, detail="The username doesn't match.")
    delete_account(username)
    request.session.clear()
    await _revoke_lichess_token(token)
    return {"deleted": True}


@router.get("/api/lichess-token")
def lichess_token(request: Request, response: Response) -> dict:
    """The signed-in user's own Lichess token, so their browser can query
    Lichess's Opening Explorer directly: each user's requests then count
    against their own rate limit instead of all sharing this server's. The
    token's only scope is preference:read (see OAUTH_SCOPE)."""
    token = request.session.get("access_token")
    if not request.session.get("username") or not token:
        raise HTTPException(status_code=401, detail="not authenticated")
    response.headers["Cache-Control"] = "no-store"
    return {"token": token}


@router.get("/api/me")
async def me(request: Request) -> dict:
    username = request.session.get("username")
    if not username or not request.session.get("access_token"):
        return {"authenticated": False}
    # A session that predates the user table could belong to someone who is
    # not registered; they only stay signed in if there is still room.
    if register_user_limited(username, MAX_USERS) is None:
        request.session.clear()
        return {"authenticated": False}
    # Every page asks /api/me on load, which makes it a cheap "was seen" signal.
    touch_user(username)
    # The header shows the pen name, if any; `username` stays the Lichess one,
    # which the Explorer's "player" database needs.
    display_name = user_aliases().get(username.lower(), username)
    return {
        "authenticated": True,
        "username": username,
        "displayName": display_name,
        "title": request.session.get("title"),
        # Whether the browser also keeps its Stockfish and Explorer data on
        # the server (cache.py).
        "serverCache": server_cache_state(username)[1],
        # The account's preferences (PreferencesIn), for every page.
        "preferences": user_preferences(username),
    }


RATED_SPEEDS = ("bullet", "blitz", "rapid", "classical")


@router.get("/api/profile")
async def profile(request: Request) -> dict:
    token = request.session.get("access_token")
    if not token:
        raise HTTPException(status_code=401, detail="not authenticated")

    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
        resp = await client.get(ACCOUNT_URL, headers={"Authorization": f"Bearer {token}"})
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="lichess account fetch failed")

    data = resp.json()
    perfs = data.get("perfs", {})
    ratings = {
        speed: {
            "rating": perfs[speed]["rating"],
            "games": perfs[speed].get("games", 0),
            "provisional": bool(perfs[speed].get("prov", False)),
        }
        for speed in RATED_SPEEDS
        if speed in perfs
    }

    user_number = register_user(data["username"])
    user = get_user(data["username"])
    allowed, enabled = server_cache_state(data["username"])
    return {
        "username": data["username"],
        "title": data.get("title"),
        "userNumber": user_number,
        "maxUsers": MAX_USERS,
        "anonymous": bool(user and user["anonymous"]),
        "serverCache": {"allowed": allowed, "enabled": enabled},
        "ratings": ratings,
    }


class AnonymousIn(BaseModel):
    anonymous: bool


@router.put("/api/profile/anonymous")
def set_anonymous(payload: AnonymousIn, request: Request) -> dict:
    """Anonymous players' shared studies stay on the leaderboards and can be
    browsed, but their name is hidden and their public profile is not shown."""
    username = request.session.get("username")
    if not username or not request.session.get("access_token"):
        raise HTTPException(status_code=401, detail="not authenticated")
    if not set_user_anonymous(username, payload.anonymous):
        raise HTTPException(status_code=404, detail="not found")
    return {"anonymous": payload.anonymous}


# The site's own background pictures (frontend/public/backgrounds, see its
# CREDITS.md; background.ts), and an address of your own that can go into
# CSS's url("…") as is.
BACKGROUNDS = (
    "none",
    "daytime",  # Day and night: a photo by the time of the day
    *("carina", "chamaeleon", "milky-way-centre", "milky-way-infrared"),  # space
    *("dunes", "valley-from-space", "sea-of-dunes", "utah-dunes", "grand-canyon", "hazy-dunes"),  # desert
    *("tetons", "rainier", "fuji", "swiss-alps", "lake-reflection", "matterhorn", "italian-alps", "moraine-lake"),  # mountains
    *("autumn-forest", "ivy-woods", "misty-conifers", "beech-ferns", "autumn-pines", "forest-road", "snowy-road", "foggy-pines"),  # forest
    *("rialto-sunset", "rialto-waves", "horizon", "breaking-wave", "seaside-cliffs", "green-cliff", "lighthouse"),  # sea
    *("hong-kong-harbour", "hong-kong-night", "shanghai-night", "shanghai-day", "new-york", "chicago", "rio", "paris"),  # cities
)
BACKGROUND_URL = re.compile(r"https://[^\s\"'()\\<>]+")


class PreferencesIn(BaseModel):
    """How the studies' badges look (the website's badgePrefs.ts), the
    site's colours (palette.ts), its background picture (background.ts) and
    its boards (boardLook.ts), on every device. Only the ones given change."""

    model_config = ConfigDict(extra="forbid")

    badgeShine: Literal["vivid", "subtle", "flat"] | None = None
    badgeIcons: Literal["lichess", "staunty", "pixel"] | None = None
    palette: Literal["blue", "grey", "green", "red", "teal", "purple"] | None = None
    background: str | None = None
    # Which part of a background picture taller than the window shows.
    backgroundPosition: Literal["top", "center", "bottom"] | None = None
    # Over a background picture: the pages' content on a veil, or (an
    # experiment) on the picture itself, backed only where it needs it.
    backgroundTransparency: Literal["veil", "full"] | None = None
    # The website's boards: "lichess" (as on the Lichess account), or a
    # board's or a piece set's Lichess name. The website knows which exist,
    # and follows Lichess for any other; here, only a name's shape.
    boardTheme: Annotated[str, Field(pattern=r"^[a-z0-9-]{1,30}$")] | None = None
    pieceSet: Annotated[str, Field(pattern=r"^[a-z0-9-]{1,30}$")] | None = None

    @field_validator("background")
    @classmethod
    def _background(cls, value: str | None) -> str | None:
        if value is None or value in BACKGROUNDS:
            return value
        if len(value) <= 500 and BACKGROUND_URL.fullmatch(value):
            return value
        raise ValueError("not a background picture")


@router.put("/api/profile/preferences")
def set_preferences(payload: PreferencesIn, request: Request) -> dict:
    username = request.session.get("username")
    if not username or not request.session.get("access_token"):
        raise HTTPException(status_code=401, detail="not authenticated")
    preferences = set_user_preferences(username, payload.model_dump(exclude_none=True))
    if preferences is None:
        raise HTTPException(status_code=404, detail="not found")
    return preferences


DEFAULT_BOARD_THEME = {"theme": "brown", "pieceSet": "cburnett"}


@router.get("/api/board-theme")
async def board_theme(request: Request) -> dict:
    token = request.session.get("access_token")
    if not token:
        return DEFAULT_BOARD_THEME

    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
        resp = await client.get(PREFERENCES_URL, headers={"Authorization": f"Bearer {token}"})
    if resp.status_code != 200:
        # Most commonly: an older session without the preference:read scope.
        return DEFAULT_BOARD_THEME

    prefs = resp.json().get("prefs", {})
    return {
        "theme": prefs.get("theme", DEFAULT_BOARD_THEME["theme"]),
        "pieceSet": prefs.get("pieceSet", DEFAULT_BOARD_THEME["pieceSet"]),
    }
