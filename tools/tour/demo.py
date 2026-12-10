"""The demo account the tour's pictures are taken from (see run.sh): a new
account's two example openings and seven more from the Browse page, each
known more or less well, with a year of practice behind it and a month of
Bullet runs. Run with the backend's Python, LIREP_DB_PATH naming a database
that doesn't exist yet and SESSION_SECRET set; prints the account's session
cookie, as the backend would have signed it.

The history is drawn at random from a fixed seed: the same every time."""

import base64
import json
import os
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))

from itsdangerous import TimestampSigner  # noqa: E402

from app import store  # noqa: E402
from app.practice import _walk_drill_items  # noqa: E402
from app.store import init_db  # noqa: E402
from app.store.db import _connect  # noqa: E402

USER = "tour"
# Browse's openings to import (by slug), besides the two a new account has.
IMPORTS = ("italian", "ruy-lopez", "london", "najdorf", "caro-kann", "french", "kings-indian")
# The share of each study's positions that is known. The Queen's Gambit
# keeps many new ones: the practice sessions in the pictures are on it.
KNOWN = {
    "Italian Game": 1.0,
    "Ruy Lopez": 0.84,
    "London System": 0.74,
    "Queen's Gambit": 0.3,
    "Sicilian Defence: Najdorf Variation": 0.53,
    "Caro-Kann Defence": 0.28,
    "French Defence": 1.0,
    "King's Indian Defence": 0.83,
    "Queen's Gambit Declined": 0.34,
}


def main() -> None:
    random.seed(7)
    init_db()
    store.register_user_limited(USER, 0)
    with _connect() as conn:
        conn.execute("UPDATE studies SET name = replace(name, 'Example opening: ', '') WHERE owner = ?", (USER,))
    for slug in IMPORTS:
        if store.import_browse_opening(USER, slug) is None:
            raise SystemExit(f"Browse has no opening {slug!r}")
    now = datetime.now(timezone.utc)
    with _connect() as conn:
        for study in store.list_studies(USER):
            full = store.get_study(USER, study["id"])
            assert full is not None
            tree = full["tree"]
            start = full.get("startNodeId") or tree["rootId"]
            items = _walk_drill_items(tree, start, full["side"])
            level = KNOWN.get(study["name"], 0.5)
            # Known: answered right three times running, seen in the last day.
            for node_id in items[: round(len(items) * level)]:
                seen = now - timedelta(hours=random.uniform(1, 30))
                conn.execute(
                    "INSERT OR REPLACE INTO practice_state (owner, study_id, node_id, streak, tau_days, last_seen_at)"
                    " VALUES (?, ?, ?, ?, ?, ?)",
                    (USER, study["id"], node_id, 3 if random.random() < 0.85 else 2, 512.0, seen.isoformat()),
                )
            # The year's answers, for the calendar: more, and more regular, lately.
            for day in range(1, 330):
                keen = 0.25 + 0.6 * (1 - day / 330)
                if random.random() > keen:
                    continue
                for _ in range(int(random.expovariate(1 / (1.5 + 5 * keen * level))) + 1):
                    at = now - timedelta(days=day, minutes=random.uniform(0, 600))
                    conn.execute(
                        "INSERT INTO practice_log (owner, study_id, node_id, correct, answered_at) VALUES (?, ?, ?, ?, ?)",
                        (USER, study["id"], random.choice(items), int(random.random() < 0.86), at.isoformat()),
                    )
            # The month's Bullet runs.
            for _ in range(round(18 * level)):
                success = random.random() < 0.35 + 0.5 * level
                at = now - timedelta(days=random.uniform(0.1, 27))
                conn.execute(
                    "INSERT INTO bullet_runs (owner, study_id, success, reason, moves, time_ms, finished_at, selection)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?, 'explorer')",
                    (USER, study["id"], int(success), "finished" if success else "wrong",
                     random.randint(5, 14), random.randint(9000, 41000), at.isoformat()),
                )
    # The session cookie, as Starlette's SessionMiddleware signs it. (An
    # access token is needed for /api/me to call the account signed in.)
    session = base64.b64encode(json.dumps({"username": USER, "access_token": "x"}).encode())
    print(TimestampSigner(os.environ["SESSION_SECRET"]).sign(session).decode())


if __name__ == "__main__":
    main()
