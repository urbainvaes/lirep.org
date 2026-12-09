"""Practice mode: drilling a study's own-side moves, with a per-position
knowledge score that fades over time. See doc/practice.md for the full design
writeup this implements.

Unlike the Stats page's expected-score walk (which works *backward* from leaves to
compute an expectation), everything here walks *forward* from a study's
effective starting point, since drilling is about enumerating and grading
individual decisions, not aggregating values.
"""

import hashlib
import json
import math
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

import chess
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import store
from .stats import _get_node, _resolve_start_node_id, _sans_to

router = APIRouter()

# See doc/practice.md §3/§8: hard-coded for v1 rather than a per-profile setting,
# since nothing else in the shipped app reads a profile file yet.
TAU0_DAYS = 1.0
RETENTION_FLOOR = 0.80
SESSION_SIZE = 20
# The activity calendar's span: a year, with a day to spare for time zones.
ACTIVITY_DAYS = 366
# Bullet: the stats show successes out of all runs and out of this many
# most recent ones. See doc/bullet.md.
BULLET_RECENT_RUNS = 30
# ...and successes in the last this many days, shown by the Bullet page.
BULLET_MONTH_DAYS = 30


def _require_owner(request: Request) -> str:
    username = request.session.get("username")
    if not username:
        raise HTTPException(status_code=401, detail="not authenticated")
    return username


# The drill items of the trees last asked about, by the tree's content, its
# starting point and its side: finding them plays every move of the tree,
# which the summary of all of an account's studies would otherwise do again
# at each call. A changed tree is another key, so nothing here goes stale.
_ITEMS_CACHE_SIZE = 2000
_items_cache: dict[tuple[bytes, int, str], tuple[int, ...]] = {}


def _drill_item_nodes(tree: dict, start_node_id: int, side: Literal["white", "black"]) -> list[int]:
    """Every node reachable from start_node_id whose move was played by the
    studied side — i.e. every position you'd need to recall the answer to.
    Walks the *entire* tree (every opponent variation, not just the
    highest-probability line — unlike stats.py's walks, there's no
    probability weighting here, just enumeration), in the same main-line-
    first, depth-first order the Study editor's move list renders in."""
    content = json.dumps(tree, sort_keys=True, separators=(",", ":")).encode()
    key = (hashlib.blake2b(content, digest_size=16).digest(), start_node_id, side)
    items = _items_cache.get(key)
    if items is None:
        if len(_items_cache) >= _ITEMS_CACHE_SIZE:
            _items_cache.clear()
        items = _items_cache[key] = tuple(_walk_drill_items(tree, start_node_id, side))
    return list(items)


def _walk_drill_items(tree: dict, start_node_id: int, side: Literal["white", "black"]) -> list[int]:
    items: list[int] = []

    def walk(node_id: int, board: chess.Board) -> None:
        if board.outcome() is not None:
            return
        studied_side_to_move = (board.turn == chess.WHITE) == (side == "white")
        node = _get_node(tree, node_id)
        for child_id in node["children"]:
            child = _get_node(tree, child_id)
            child_board = board.copy()
            child_board.push_san(child["san"])
            if studied_side_to_move:
                items.append(child_id)
            walk(child_id, child_board)

    start_board = chess.Board()
    for san in _sans_to(tree, start_node_id):
        start_board.push_san(san)
    walk(start_node_id, start_board)
    return items


def _retention(tau_days: float, last_seen_at: str) -> float:
    last_seen = datetime.fromisoformat(last_seen_at)
    t_days = (datetime.now(UTC) - last_seen).total_seconds() / 86400.0
    return math.exp(-t_days / tau_days)


def knowledge(state: dict | None) -> float | None:
    """0..1, or None if this position has never been attempted ("Not
    started" in the UI — doc/practice.md §3). Deliberately never stored: always
    recomputed from streak/tau_days/last_seen_at plus "now", so tuning the
    decay formula later needs no migration."""
    if state is None:
        return None
    return (state["streak"] / 3) * _retention(state["tau_days"], state["last_seen_at"])


def study_knowledge(items: list[int], states: dict[int, dict]) -> float | None:
    """The knowledge of a set of positions: the average over them, those
    never practised counting 0; None without any."""
    scores = [knowledge(states.get(node_id)) or 0.0 for node_id in items]
    return sum(scores) / len(scores) if scores else None


def _due_at(state: dict) -> datetime:
    """When a practised position becomes due: its retention falls to the
    floor tau·ln(1/RETENTION_FLOOR) days after it was last seen (about a
    fifth of its stability)."""
    return datetime.fromisoformat(state["last_seen_at"]) + timedelta(days=state["tau_days"] * math.log(1 / RETENTION_FLOOR))


def is_due(state: dict | None) -> bool:
    """New (never-attempted) positions are their own queue category — see
    build_queue — not "due", so this is False for them."""
    if state is None:
        return False
    return _retention(state["tau_days"], state["last_seen_at"]) < RETENTION_FLOOR


def apply_answer(prev: dict | None, correct: bool) -> tuple[int, float]:
    """(new_streak, new_tau_days) — doc/practice.md §3. A wrong answer always
    resets fully, whether or not this position had a history yet. A correct
    answer starts the stability at tau0 on the very first attempt, then
    doubles it (half-life regression) on every subsequent correct rep."""
    if not correct:
        return 0, TAU0_DAYS
    if prev is None:
        return 1, TAU0_DAYS
    return min(prev["streak"] + 1, 3), prev["tau_days"] * 2.0


def bullet_stats(outcomes: list[tuple[bool, str]]) -> dict:
    """Successes out of all Bullet runs, out of the last BULLET_RECENT_RUNS,
    and in the last BULLET_MONTH_DAYS. `outcomes`: (success, finished_at),
    oldest first."""
    successes = [success for success, _ in outcomes]
    recent = successes[-BULLET_RECENT_RUNS:]
    since = (datetime.now(UTC) - timedelta(days=BULLET_MONTH_DAYS)).isoformat()
    return {
        "runs": len(successes),
        "successes": sum(successes),
        "recentRuns": len(recent),
        "recentSuccesses": sum(recent),
        "monthSuccesses": sum(success for success, finished_at in outcomes if finished_at >= since),
        "monthRuns": sum(1 for _, finished_at in outcomes if finished_at >= since),
    }


def _study_summary(owner: str, study: dict, bullet: list[tuple[bool, str]] | None = None) -> dict:
    start_node_id = _resolve_start_node_id(study)
    items = _drill_item_nodes(study["tree"], start_node_id, study["side"])
    states = store.get_practice_states(owner, study["id"])

    due_count = sum(1 for node_id in items if is_due(states.get(node_id)))
    new_count = sum(1 for node_id in items if node_id not in states)
    # Never-attempted positions count as 0 knowledge here (not excluded from
    # the average) — an aggregate that ignored them would overstate how
    # ready the study actually is by hiding how much of it hasn't been
    # touched yet.
    aggregate = study_knowledge(items, states)

    return {
        "totalItems": len(items),
        "dueCount": due_count,
        "newCount": new_count,
        "aggregateKnowledge": aggregate,
        "bullet": bullet_stats(bullet or []),
    }


@router.get("/api/practice/summary")
def practice_summary_all(request: Request) -> dict[str, dict]:
    owner = _require_owner(request)
    bullet = store.bullet_outcomes(owner)
    return {str(study["id"]): _study_summary(owner, study, bullet.get(study["id"])) for study in store.list_studies(owner)}


@router.get("/api/practice/activity")
def practice_activity(request: Request, tz_offset: int = Query(0, alias="tzOffset", ge=-900, le=900)) -> dict:
    """The Practice page's overview: answers per day over the last
    ACTIVITY_DAYS days, across all studies, for the calendar, and each
    study's all-time answer count. Days are the player's own: tzOffset is
    their UTC offset in minutes (east positive). Days without answers are
    left out."""
    owner = _require_owner(request)
    offset = timedelta(minutes=tz_offset)
    since = datetime.now(UTC) - timedelta(days=ACTIVITY_DAYS + 1)
    days: dict[str, dict[str, int]] = {}
    for answer in store.list_practice_answers(owner, since.isoformat()):
        day = (datetime.fromisoformat(answer["answered_at"]) + offset).date().isoformat()
        counts = days.setdefault(day, {"answers": 0, "correct": 0})
        counts["answers"] += 1
        counts["correct"] += answer["correct"]
    return {
        "days": days,
        "studies": {str(study_id): totals for study_id, totals in store.practice_totals(owner).items()},
    }


def _is_at_or_after(tree: dict, node_id: int, ancestor_id: int) -> bool:
    """Whether `node_id` is `ancestor_id` or one of the moves after it."""
    node: dict | None = _get_node(tree, node_id)
    current_id: int | None = node_id
    while node is not None:
        if current_id == ancestor_id:
            return True
        current_id = node["parentId"]
        node = _get_node(tree, current_id) if current_id is not None else None
    return False


def _practice_items(owner: str, study_id: int, from_node_id: int | None) -> list[int]:
    """The positions a practice covers: the study's, or, `from` a move (its
    starting point or one after it), the variation after that move's."""
    study = store.get_study(owner, study_id)
    if not study:
        raise HTTPException(status_code=404, detail="not found")
    start_node_id = _resolve_start_node_id(study)
    if from_node_id is not None:
        if str(from_node_id) not in study["tree"]["nodes"] or not _is_at_or_after(
            study["tree"], from_node_id, start_node_id
        ):
            raise HTTPException(status_code=400, detail="not a move of the study after its starting point")
        start_node_id = from_node_id
    return _drill_item_nodes(study["tree"], start_node_id, study["side"])


@router.get("/api/studies/{study_id}/practice/knowledge")
def practice_knowledge(
    study_id: int, request: Request, from_node_id: Annotated[int | None, Query(alias="from")] = None
) -> dict:
    """The knowledge of what a practice covers (the study's, or a line's:
    `from`, as for the queue), as the summary reckons a study's: the
    average over its positions, those never practised counting 0; null
    without any."""
    owner = _require_owner(request)
    items = _practice_items(owner, study_id, from_node_id)
    states = store.get_practice_states(owner, study_id)
    return {"knowledge": study_knowledge(items, states), "positions": len(items)}


def build_queue(items: list[int], states: dict[int, dict]) -> tuple[list[int], bool]:
    """The next round among `items` (drill items, in tree order) given
    their `states`: the node ids to ask, and whether that is only optional
    review. The mobile app builds its rounds the same way while offline
    (mobile/src/practiceQueue.ts): tests/practice_cases.json holds both to
    the same answers."""
    due = [node_id for node_id in items if is_due(states.get(node_id))]
    due.sort(key=lambda node_id: states[node_id]["last_seen_at"])
    new = [node_id for node_id in items if node_id not in states]

    queue = due + new
    # Nothing due or new: what follows is optional review, which the
    # session offers rather than starts.
    optional = not queue
    if not queue and items:
        # Nothing is due and nothing is new, but practice shouldn't be
        # gated by the schedule if you want to drill anyway — there's no
        # reason to disable the whole tab just because the spaced-repetition
        # algorithm is satisfied for now. Offer a voluntary review instead —
        # but only of whatever hasn't already reached a full, rounded 100%
        # (see knowledge()). Queuing everything indiscriminately would select
        # every drill-item node in the line, and since the frontend's walk
        # only *prompts* at selected nodes (everything else is silently
        # auto-played — see doc/practice.md §5), that would force you to
        # re-answer a long fully-mastered prefix before ever reaching
        # whatever's actually worth reviewing. Excluding maxed-out nodes
        # means that prefix is no longer selected, so the walk auto-plays
        # straight through it and the session starts right at the first
        # move that isn't already perfect.
        not_full = [
            node_id for node_id in items if round((knowledge(states.get(node_id)) or 0.0) * 100) < 100
        ]
        # Unless literally everything is at 100% — then there's nothing left
        # to prioritize, so offer the whole thing anyway (this is exactly
        # the case the practice-session UI's 100% celebration covers).
        pool = not_full if not_full else items
        # The soonest due first: reviewed just before it would be due, a
        # position is strengthened where it is about to be forgotten (not
        # the one last seen longest ago, which may be far from due).
        queue = sorted(pool, key=lambda node_id: _due_at(states[node_id]))

    return queue[:SESSION_SIZE], optional


@router.get("/api/studies/{study_id}/practice/queue")
def practice_queue(study_id: int, request: Request, from_node_id: Annotated[int | None, Query(alias="from")] = None) -> dict:
    """Node ids to drill this session: due items first (staler retention
    first), then never-attempted items, capped at SESSION_SIZE. If neither
    exists, falls back to whatever isn't already at 100% knowledge yet (or,
    failing that, everything) — see doc/practice.md §5. The frontend walks the
    tree itself (it already has the full tree from GET /api/studies/{id})
    and prompts only at the nodes in this list, auto-playing the rest — so
    this list isn't just *which* nodes to ask about, it's also what decides
    *where the session starts feeling like it's actually testing you*.
    `optional` says the queue is that voluntary review: nothing is due or new.
    `items` (every drill item, in tree order) and `states` (theirs, by node
    id) let the mobile app build the next rounds itself while offline, the
    same way (mobile/src/practiceQueue.ts).
    `from` (a node id) practises only the variation after that move, which
    must be the study's starting point or a move after it: its positions are
    the study's own, so their answers count as usual."""
    owner = _require_owner(request)
    items = _practice_items(owner, study_id, from_node_id)
    states = store.get_practice_states(owner, study_id)

    queue, optional = build_queue(items, states)

    return {
        "nodeIds": queue,
        "optional": optional,
        "items": items,
        "states": {
            str(node_id): {
                "streak": states[node_id]["streak"],
                "tauDays": states[node_id]["tau_days"],
                "lastSeenAt": states[node_id]["last_seen_at"],
            }
            for node_id in items
            if node_id in states
        },
    }


# An answer or run sent late (the mobile app keeps them while offline) may
# say when it happened: believed if it's in the past, within this long.
LATE_ANSWER_MAX = timedelta(days=7)


def _when(at: datetime | None) -> str:
    """`at` if it's a believable past time, else now; as stored."""
    now = datetime.now(UTC)
    if at is not None:
        at = at if at.tzinfo else at.replace(tzinfo=UTC)
        if now - LATE_ANSWER_MAX <= at <= now + timedelta(minutes=1):
            return min(at, now).isoformat()
    return now.isoformat()


# An answer's or a run's id, chosen by the app that sends it (a UUID): sent
# again, it is counted once (store.record_practice_attempt).
EventId = Annotated[str, Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")]


class AttemptIn(BaseModel):
    nodeId: int
    correct: bool
    # When it was answered, if earlier than now (sent late, see _when).
    answeredAt: datetime | None = None
    eventId: EventId | None = None


@router.post("/api/studies/{study_id}/practice/attempt")
def record_attempt(study_id: int, payload: AttemptIn, request: Request) -> dict:
    owner = _require_owner(request)
    study = store.get_study(owner, study_id)
    if not study:
        raise HTTPException(status_code=404, detail="not found")
    if str(payload.nodeId) not in study["tree"]["nodes"]:
        raise HTTPException(status_code=400, detail="unknown node")

    start_node_id = _resolve_start_node_id(study)
    if payload.nodeId not in _drill_item_nodes(study["tree"], start_node_id, study["side"]):
        raise HTTPException(status_code=400, detail="not a drill item for this study")

    now = _when(payload.answeredAt)
    state = store.record_practice_attempt(
        owner, study_id, payload.nodeId, payload.correct, now, apply_answer, payload.eventId
    )
    # The position's knowledge now: streak/3 right after an answer made now,
    # less for one made a while ago and only sent now.
    return {"streak": state["streak"], "tauDays": state["tau_days"], "knowledge": knowledge(state)}


class BulletRunIn(BaseModel):
    """A Bullet run, as the browser played it (see doc/bullet.md): whether it
    reached the end of the preparation in time, and if not why it ended."""

    model_config = ConfigDict(extra="forbid")

    success: bool
    reason: Literal["finished", "time", "wrong"]
    moves: int = Field(strict=True, ge=0, le=10_000)
    timeMs: int = Field(strict=True, ge=0, le=24 * 3600 * 1000)
    # How the run's line was chosen (see doc/bullet.md). Missing from pages
    # loaded before the choice existed: the Explorer's frequencies.
    selection: Literal["explorer", "uniform", "cycle"] = "explorer"
    # When it ended, if earlier than now (sent late, see _when).
    finishedAt: datetime | None = None
    eventId: EventId | None = None

    @model_validator(mode="after")
    def _reason_matches(self) -> "BulletRunIn":
        if self.success != (self.reason == "finished"):
            raise ValueError("a run succeeds exactly when it finishes")
        return self


@router.post("/api/studies/{study_id}/bullet/runs")
def record_bullet_run(study_id: int, payload: BulletRunIn, request: Request) -> dict:
    """Records a run; returns the study's updated Bullet stats."""
    owner = _require_owner(request)
    if not store.get_study(owner, study_id):
        raise HTTPException(status_code=404, detail="not found")
    now = _when(payload.finishedAt)
    store.log_bullet_run(
        owner, study_id, payload.success, payload.reason, payload.moves, payload.timeMs, now, payload.selection, payload.eventId
    )
    return bullet_stats(store.bullet_outcomes(owner).get(study_id, []))
