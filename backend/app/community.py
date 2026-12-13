"""Community page: public numbers and a leaderboard of the studies their owners
chose to share, plus importing one into your own account."""

import asyncio
import re
import time
from typing import Literal, NamedTuple

import httpx
from fastapi import APIRouter, HTTPException, Request

from . import store
from .config import HTTP_TIMEOUT, MAX_USERS
from .stats import EVAL_METHOD
from .study_tree import count_moves_and_lines, start_line

router = APIRouter()

LEADERBOARD_SIZE = 10
# The leaderboards rank one Explorer's scores at a time: Lichess's, or the
# local Lirep Explorer's (a three-month 2016 sample). Scores from the two are
# not comparable, so they are never ranked together.
Source = Literal["lichess", "lirep"]
# The "Balanced" Stockfish depth on a study's Stats page; shallower expected
# evaluations, and expected scores valued with Stockfish, are too noisy to
# compare.
MIN_LEADERBOARD_EVAL_DEPTH = 12


def _main_line(study: dict) -> list[str]:
    """The moves after the study's starting point along its main line: at
    each branching, the move with the most moves prepared after it (the
    first one on a tie). Its card's board plays them on hover."""
    nodes = study["tree"].get("nodes", {})
    start = str(study.get("startNodeId"))
    if start not in nodes:
        start = str(study["tree"].get("rootId", 0))
    # Each node's number of moves after it, children before their parent.
    order, stack = [], [start]
    while stack:
        key = stack.pop()
        order.append(key)
        stack.extend(str(c) for c in nodes[key].get("children", []) if str(c) in nodes)
    after: dict[str, int] = {}
    for key in reversed(order):
        after[key] = sum(1 + after[str(c)] for c in nodes[key].get("children", []) if str(c) in after)
    sans: list[str] = []
    key = start
    while children := [str(c) for c in nodes[key].get("children", []) if str(c) in after]:
        key = max(children, key=lambda c: after[c])  # the first of the largest
        sans.append(nodes[key]["san"])
    return sans


def _freshness_reason(study: dict, metric: Literal["winProbability", "eval"]) -> str | None:
    """Only verified-current results may rank; legacy results need recalculation."""
    fingerprint = (study.get("stats") or {}).get(f"{metric}MovesFingerprint")
    if not fingerprint or not study.get("movesFingerprint"):
        return "Freshness unknown; recalculate stats"
    if fingerprint != study["movesFingerprint"]:
        return "Out of date: moves or starting point changed"
    return None


def _card_fields(study: dict, owner: str, me: str | None, names: "_Names") -> dict:
    """What a leaderboard card shows besides its metric: the opening line and
    the main line after it (its board), the size of the tree and its number
    of games (those the viewer may see), and the badge's expected score and
    evaluation (as calculated, ranked or not)."""
    stats = study.get("stats") or {}
    moves, lines = count_moves_and_lines(study["tree"])
    games = study.get("gameCount", 0)
    if games and not _name_shown(owner, me, names):
        games = len(_shown_games(store.get_study_games(study["id"])["games"], owner, me, names))
    return {
        "moves": moves,
        "lines": lines,
        "games": games,
        "startLine": start_line(study),
        "mainLine": _main_line(study),
        # With the evaluation's Stockfish depth, for a card whose score wasn't
        # valued with Stockfish.
        "badge": {
            "winProbability": stats.get("winProbability"),
            "evalCp": stats.get("evalCp"),
            "evalDepth": stats.get("evalDepth"),
            "scoreFreshnessReason": _freshness_reason(study, "winProbability") if stats.get("winProbability") is not None else None,
            "evalFreshnessReason": _freshness_reason(study, "eval") if stats.get("evalCp") is not None else None,
        },
    }


def _is_mine(owner: str, me: str | None) -> bool:
    return me is not None and owner.lower() == me.lower()


class _Names(NamedTuple):
    """The Lichess usernames others may not see (lowercased): anonymous
    players, shown without a name, and players with a pen name (see
    USER_ALIASES), shown under it."""

    anonymous: frozenset[str] = frozenset()
    aliases: dict[str, str] = {}

    def public(self, username: str) -> str | None:
        """How others see `username`: None for an anonymous player."""
        if username.lower() in self.anonymous:
            return None
        return self.aliases.get(username.lower(), username)


def _names() -> _Names:
    return _Names(frozenset(store.anonymous_usernames()), store.user_aliases())


def _owner_fields(owner: str, me: str | None, names: _Names) -> dict:
    """Who a shared study belongs to: an anonymous player's name is only
    shown to themselves; a pen name is shown to everyone, its owner too."""
    mine = _is_mine(owner, me)
    public = names.public(owner)
    return {
        "owner": owner if mine and public is None else public,
        "anonymous": owner.lower() in names.anonymous,
        "mine": mine,
    }


def _name_shown(owner: str, me: str | None, names: _Names) -> bool:
    """Whether the viewer may see the owner's Lichess username."""
    return _is_mine(owner, me) or names.public(owner) == owner


_PLAYER_HEADER = re.compile(r'^\[(?:White|Black)\s+"([^"]*)"\]', re.MULTILINE)


def _shown_games(games: list[dict], owner: str, me: str | None, names: _Names) -> list[dict]:
    """A shared study's games as the viewer may see them: all of them, but
    for an author whose name is hidden from the viewer (anonymous, or a pen
    name), not those the author played, whose PGN would name them."""
    if _name_shown(owner, me, names):
        return games
    username = owner.lower()
    return [
        game
        for game in games
        if all(name.strip().lower() != username for name in _PLAYER_HEADER.findall(game["pgn"]))
    ]


def _names_hidden_player(settings: dict, names: _Names) -> bool:
    """Whether Explorer settings are those of one player's games, and that
    player's name is hidden."""
    player = settings.get("player")
    if settings.get("database") != "player" or not player:
        return False
    return player.lower() in names.anonymous or player.lower() in names.aliases


def _public_settings(settings: dict, owner: str, me: str | None, names: _Names) -> dict:
    """Explorer settings as others may see them. A study built on the games
    of a player whose name is hidden would give that name away, so others
    browse it with the Lichess database instead."""
    if _is_mine(owner, me) or not _names_hidden_player(settings, names):
        return settings
    return {**settings, "database": "lichess", "player": None}


def _public_stats(stats: dict | None, owner: str, me: str | None, names: _Names) -> dict | None:
    """A study's stats as others may see them: still said to come from one
    player's games, but without that player's name when it is hidden (the
    expected score's settings, and the expected evaluation's)."""
    if not stats or _is_mine(owner, me):
        return stats

    def nameless(settings: dict) -> dict:
        return {**settings, "player": None} if _names_hidden_player(settings, names) else settings

    public = nameless(stats)
    if public.get("evalSettings"):
        public = {**public, "evalSettings": nameless(public["evalSettings"])}
    return public


def _entry(
    owner: str,
    study: dict,
    me: str | None,
    ranked_source: Source = "lichess",
    any_source: bool = False,
    names: _Names = _Names(),
) -> dict:
    """A leaderboard row. Only win probabilities calculated with
    `ranked_source`'s Explorer get a score and a rank, however lines' ends
    were valued (the row says how); the rest are listed with the reason they
    are not ranked. Each scored row carries the settings that produced it."""
    stats = study.get("stats") or {}
    settings = study["explorerSettings"]
    probability = stats.get("winProbability")
    # Older stats records predate the "source" field; fall back to the study's.
    source = stats.get("source") or settings.get("source")
    # Scores saved before the choice existed used the Explorer's results.
    leaf = stats.get("leafValue") or "explorer"
    depth = stats.get("scoreDepth")
    reason = None
    if probability is None:
        reason = "Stats not calculated yet"
    elif freshness_reason := _freshness_reason(study, "winProbability"):
        reason = freshness_reason
        if not any_source:
            probability = None
    elif any_source:
        pass  # a profile shows every score, however it was calculated
    elif (stats.get("database") or settings.get("database")) == "player":
        reason = "Calculated from one player's games"
        probability = None
    elif source != ranked_source:
        reason = "Calculated with another Explorer"
        probability = None
    elif leaf != "explorer" and (depth or 0) < MIN_LEADERBOARD_EVAL_DEPTH:
        reason = f"Stockfish depth under {MIN_LEADERBOARD_EVAL_DEPTH}"
        probability = None
    return {
        "id": study["id"],
        "name": study["name"],
        "side": study["side"],
        **_owner_fields(owner, me, names),
        "winProbability": probability,
        "reason": reason,
        "source": source,
        "database": stats.get("database") or settings.get("database"),
        "minRating": stats.get("minRating", settings.get("minRating")),
        "speeds": stats.get("speeds") or settings.get("speeds") or [],
        "leafValue": leaf,
        "depth": depth if leaf != "explorer" else None,
        "calculatedAt": stats.get("winProbabilityCalculatedAt"),
        **_card_fields(study, owner, me, names),
        "rank": None,
    }


@router.get("/api/community/summary")
def summary() -> dict:
    counts = store.community_counts()
    shared = store.list_shared_studies()
    ranked = [e for owner, study in shared if (e := _entry(owner, study, None))["winProbability"] is not None]
    counts["rankedOpenings"] = len(ranked)
    # Shared studies with a result rankable on the 2016 sample; the Community
    # page only offers that view when there is something to show.
    counts["lirepOpenings"] = sum(
        1 for owner, study in shared
        if _entry(owner, study, None, "lirep")["winProbability"] is not None
        or _eval_entry(owner, study, None, "lirep") is not None
    )
    counts["maxUsers"] = MAX_USERS
    return counts


@router.get("/api/community/players")
def players() -> dict:
    """Everyone registered, numbered in registration order. Anonymous players
    are counted, but without their name; players with a pen name are listed
    under it."""
    names = _names()
    players = [{**player, "username": names.public(player["username"])} for player in store.list_users()]
    return {"maxUsers": MAX_USERS, "players": players}


@router.get("/api/community/players/{username}")
async def player(username: str, request: Request) -> dict:
    """A public profile: when they joined, their Lichess ratings (see
    _profile_ratings) and the studies they chose to share."""
    me = request.session.get("username")
    names = _names()
    # A pen name leads to the profile; the username behind it doesn't, except
    # for its owner, so it can't be confirmed by guessing.
    by_alias = {alias.lower(): name for name, alias in names.aliases.items()}
    user = store.get_user(by_alias.get(username.lower(), username))
    if user is None:
        raise HTTPException(status_code=404, detail="not found")
    mine = _is_mine(user["username"], me)
    aliased = user["username"].lower() in names.aliases
    if not mine and aliased and username.lower() not in by_alias:
        raise HTTPException(status_code=404, detail="not found")
    # An anonymous player's profile would tie their name to their studies.
    if user["anonymous"] and not mine:
        raise HTTPException(status_code=404, detail="not found")
    studies = [
        _entry(owner, study, me, any_source=True, names=names)
        for owner, study in store.list_shared_studies()
        if owner.lower() == user["username"].lower()
    ]
    # Best win probability first (however it was calculated); studies without a
    # score last, in the order they were created.
    studies.sort(key=lambda e: (e["winProbability"] is None, -(e["winProbability"] or 0), e["id"]))
    exact = mine or not aliased
    lichess_user = next((u for u in await _lichess_users() or [] if u["username"].lower() == user["username"].lower()), None)
    return {
        "maxUsers": MAX_USERS,
        **user,
        "username": names.aliases[user["username"].lower()] if aliased else user["username"],
        "aliased": aliased,
        "title": lichess_user.get("title") if exact and lichess_user else None,
        "ratings": _profile_ratings(lichess_user, exact),
        "studies": studies,
    }


# The strongest players: registered players' current Lichess ratings,
# fetched in one request (Lichess accepts up to 300 names) and kept for an
# hour, so the page doesn't call Lichess on every visit.
LICHESS_USERS_URL = "https://lichess.org/api/users"
TOP_PLAYERS_SPEEDS = ("bullet", "blitz", "rapid")
TOP_PLAYERS_SIZE = 10
TOP_PLAYERS_TTL_SECONDS = 60 * 60
# Cache raw Lichess data, never rendered identities/privacy decisions.
_top_players: list[dict] | None = None
_top_players_at = 0.0
_top_players_lock = asyncio.Lock()


async def _fetch_lichess_users(usernames: list[str]) -> list[dict]:
    found: list[dict] = []
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
        for start in range(0, len(usernames), 300):
            resp = await client.post(LICHESS_USERS_URL, content=",".join(usernames[start : start + 300]))
            resp.raise_for_status()
            found.extend(resp.json())
    return found


async def _lichess_users() -> list[dict] | None:
    """The registered players' Lichess data, kept an hour; a stale copy when
    Lichess fails, None when there is none yet. Raw data: privacy is applied
    by each caller, at every request."""
    global _top_players, _top_players_at
    async with _top_players_lock:
        if _top_players is None or time.monotonic() - _top_players_at > TOP_PLAYERS_TTL_SECONDS:
            usernames = [u["username"] for u in store.list_users()]
            try:
                users = await _fetch_lichess_users(usernames) if usernames else []
            except (httpx.HTTPError, ValueError):
                pass  # Stale ratings are fine.
            else:
                _top_players, _top_players_at = users, time.monotonic()
        return _top_players


PROFILE_SPEEDS = ("bullet", "blitz", "rapid", "classical")


def _profile_ratings(lichess_user: dict | None, exact: bool) -> dict | None:
    """A public profile's Lichess ratings, per speed with rated games. Under a
    pen name (`exact` False), rounded down to the hundred and without the
    number of games, as on the top players' list: an exact rating could
    identify the player. None for a closed or flagged account, or when
    Lichess hasn't answered yet."""
    if lichess_user is None or lichess_user.get("disabled") or lichess_user.get("tosViolation"):
        return None
    ratings = {}
    for speed in PROFILE_SPEEDS:
        perf = lichess_user.get("perfs", {}).get(speed)
        if not perf or not perf.get("games"):
            continue
        ratings[speed] = (
            {"rating": perf["rating"], "games": perf["games"], "provisional": bool(perf.get("prov")), "roundedDown": False}
            if exact
            else {"rating": perf["rating"] // 100 * 100, "games": None, "provisional": bool(perf.get("prov")), "roundedDown": True}
        )
    return ratings


@router.get("/api/community/top-players")
async def top_players() -> dict:
    """Per speed, the registered players with the highest Lichess ratings.
    Anonymous players are listed without their name and with their rating
    rounded down to the hundred (an exact rating could identify them); they
    are also ranked by that rounded rating, so their place in the list
    doesn't narrow it down. Players with a pen name are listed under it, the
    same way: rounded rating and no title. Provisional ratings, closed accounts and accounts
    Lichess flagged for breaking its terms are left out."""
    users = await _lichess_users()
    if users is None:
        raise HTTPException(status_code=502, detail="Lichess is unavailable")
    # Today's privacy, even on stale ratings.
    names = _names()
    registered = {u["username"].lower() for u in store.list_users()}
    board: dict[str, list[dict]] = {}
    for speed in TOP_PLAYERS_SPEEDS:
        rated = []
        for u in users:
            username = u["username"].lower()
            perf = u.get("perfs", {}).get(speed)
            if username not in registered or u.get("disabled") or u.get("tosViolation") or not perf or not perf.get("games") or perf.get("prov"):
                continue
            if username in names.anonymous:
                rounded = perf["rating"] // 100 * 100
                rated.append({"username": None, "title": u.get("title"), "rating": rounded, "roundedDown": True})
            elif username in names.aliases:
                rounded = perf["rating"] // 100 * 100
                rated.append({"username": names.aliases[username], "title": None, "rating": rounded, "roundedDown": True})
            else:
                rated.append({"username": u["username"], "title": u.get("title"), "rating": perf["rating"], "roundedDown": False})
        # Re-rank after rounding, with named players first on a tie.
        rated.sort(key=lambda r: (r["rating"], not r["roundedDown"]), reverse=True)
        board[speed] = rated[:TOP_PLAYERS_SIZE]
    return board


@router.get("/api/community/studies/{study_id}")
def shared_study(study_id: int, request: Request) -> dict:
    """One shared opening, for the read-only viewer and the read-only stats
    page: its tree, side and the Explorer settings its author used, and its
    stats as calculated, each result with the reason it may be out of date.
    Studies that are not shared (or no longer shared) do not exist here."""
    found = store.get_shared_study(study_id)
    if found is None:
        raise HTTPException(status_code=404, detail="not found")
    owner, study = found
    me = request.session.get("username")
    names = _names()
    stats = study.get("stats") or {}
    return {
        "id": study["id"],
        "name": study["name"],
        "side": study["side"],
        **_owner_fields(owner, me, names),
        "tree": study["tree"],
        "startNodeId": study["startNodeId"],
        "explorerSettings": _public_settings(study["explorerSettings"], owner, me, names),
        "stats": _public_stats(study.get("stats"), owner, me, names),
        "scoreFreshnessReason": _freshness_reason(study, "winProbability") if stats.get("winProbability") is not None else None,
        "evalFreshnessReason": _freshness_reason(study, "eval") if stats.get("evalCp") is not None else None,
    }


@router.get("/api/community/studies/{study_id}/games")
def shared_study_games(study_id: int, request: Request) -> dict:
    """A shared opening's games, for the read-only games page: its sections
    and games, with the author's comments; under a hidden name, without the
    games the author played (see _shown_games)."""
    found = store.get_shared_study(study_id)
    if found is None:
        raise HTTPException(status_code=404, detail="not found")
    owner, _ = found
    data = store.get_study_games(study_id)
    games = _shown_games(data["games"], owner, request.session.get("username"), _names())
    if len(games) == len(data["games"]):
        return data
    # A section left without a game isn't shown.
    sections = [name for name in data["sections"] if any(game["section"] == name for game in games)]
    return {"sections": sections, "games": games}


@router.get("/api/community/openings")
def openings(request: Request, source: Source = "lichess") -> list[dict]:
    """Up to LEADERBOARD_SIZE ranked studies per side, best score first. Only
    studies with a comparable score appear: win probabilities calculated with
    `source`'s Explorer, with lines' ends valued any way (Stockfish values at
    MIN_LEADERBOARD_EVAL_DEPTH or more). Everything else is left out. Ranks
    are per side."""
    me = request.session.get("username")
    names = _names()
    entries = [
        _entry(owner, study, me, source, names=names) for owner, study in store.list_shared_studies()
    ]
    shown: list[dict] = []
    for side in ("white", "black"):
        ranked = sorted(
            (e for e in entries if e["side"] == side and e["winProbability"] is not None),
            key=lambda e: e["winProbability"],
            reverse=True,
        )
        for rank, entry in enumerate(ranked[:LEADERBOARD_SIZE], start=1):
            entry["rank"] = rank
            shown.append(entry)
    return shown


def _eval_entry(
    owner: str, study: dict, me: str | None, ranked_source: Source, names: _Names = _Names()
) -> dict | None:
    """A row of the expected-evaluation leaderboard, or None when the study's
    expected evaluation is not comparable: not calculated, a legacy server
    calculation (depth unknown), Stockfish below MIN_LEADERBOARD_EVAL_DEPTH,
    an older method than EVAL_METHOD, or Explorer settings the score
    leaderboard leaves out too."""
    stats = study.get("stats") or {}
    if _freshness_reason(study, "eval") is not None:
        return None
    eval_cp = stats.get("evalCp")
    depth = stats.get("evalDepth")
    settings = stats.get("evalSettings")
    if eval_cp is None or settings is None or depth is None or depth < MIN_LEADERBOARD_EVAL_DEPTH:
        return None
    if (stats.get("evalMethod") or 1) < EVAL_METHOD:
        return None
    if settings["database"] == "player" or settings["source"] != ranked_source:
        return None
    return {
        "id": study["id"],
        "name": study["name"],
        "side": study["side"],
        **_owner_fields(owner, me, names),
        "evalCp": eval_cp,
        "depth": depth,
        "source": settings["source"],
        "database": settings["database"],
        "minRating": settings["minRating"],
        "speeds": settings["speeds"] or [],
        "calculatedAt": stats.get("evalCalculatedAt"),
        **_card_fields(study, owner, me, names),
        "rank": None,
    }


@router.get("/api/community/openings-by-eval")
def openings_by_eval(request: Request, source: Source = "lichess") -> list[dict]:
    """Like /api/community/openings, ranked by expected evaluation at the end
    of prep instead of expected score. Only evaluations with Stockfish at depth
    MIN_LEADERBOARD_EVAL_DEPTH ("Balanced") or more are ranked."""
    me = request.session.get("username")
    names = _names()
    entries = [
        e for owner, study in store.list_shared_studies()
        if (e := _eval_entry(owner, study, me, source, names)) is not None
    ]
    shown: list[dict] = []
    for side in ("white", "black"):
        ranked = sorted((e for e in entries if e["side"] == side), key=lambda e: e["evalCp"], reverse=True)
        for rank, entry in enumerate(ranked[:LEADERBOARD_SIZE], start=1):
            entry["rank"] = rank
            shown.append(entry)
    return shown


@router.get("/api/community/openings-by-moves")
def openings_by_moves(request: Request) -> list[dict]:
    """Like /api/community/openings, ranked by the number of moves in the
    study (the cards' count: every move of the tree, yours and the replies,
    in every variation), most first; ties by lines, most first. Every shared
    study is ranked, whatever its stats: the count needs no Explorer."""
    me = request.session.get("username")
    names = _names()
    entries = [
        {
            "id": study["id"],
            "name": study["name"],
            "side": study["side"],
            **_owner_fields(owner, me, names),
            **_card_fields(study, owner, me, names),
            "rank": None,
        }
        for owner, study in store.list_shared_studies()
    ]
    shown: list[dict] = []
    for side in ("white", "black"):
        ranked = sorted((e for e in entries if e["side"] == side), key=lambda e: (-e["moves"], -e["lines"], e["id"]))
        for rank, entry in enumerate(ranked[:LEADERBOARD_SIZE], start=1):
            entry["rank"] = rank
            shown.append(entry)
    return shown


@router.post("/api/community/import/{study_id}")
def import_study(study_id: int, request: Request) -> dict:
    me = request.session.get("username")
    if not me or not request.session.get("access_token"):
        raise HTTPException(status_code=401, detail="not authenticated")
    found = store.get_shared_study(study_id)
    if not found:
        raise HTTPException(status_code=404, detail="not found")
    owner, study = found
    if _is_mine(owner, me):
        raise HTTPException(status_code=400, detail="this is already your study")
    # A private copy (not shared, so it does not appear a second time on the
    # leaderboard): tree, side, starting point and Explorer settings. The
    # calculated stats and evaluations are not copied; they are recalculated.
    return store.create_study(
        me,
        study["name"],
        study["tree"],
        _public_settings(study["explorerSettings"], owner, me, _names()),
        study["side"],
        study["startNodeId"],
        shared=False,
    )
