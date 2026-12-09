import sqlite3
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from starlette.requests import Request

from app import practice, store


class PracticeAttemptTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = patch.object(store.db, "DB_PATH", Path(directory.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)
        store.init_db()
        self.study = store.create_study(
            "alice", "Test", store._tree_from_moves(["e4"]), {}, "white"
        )
        self.at = datetime.now(UTC).isoformat()

    def record(self, correct=True, grade=practice.apply_answer):
        return store.record_practice_attempt("alice", self.study["id"], 1, correct, self.at, grade)

    def test_route_records_state_and_activity(self):
        request = Request({"type": "http", "session": {"username": "alice"}})
        result = practice.record_attempt(
            self.study["id"], practice.AttemptIn(nodeId=1, correct=True), request
        )
        self.assertEqual((result["streak"], result["tauDays"]), (1, 1.0))
        self.assertAlmostEqual(result["knowledge"], 1 / 3, places=4)
        self.assertEqual(store.get_practice_states("alice", self.study["id"])[1]["streak"], 1)
        self.assertEqual(store.practice_totals("alice"), {self.study["id"]: {"answers": 1}})

    def test_an_answer_sent_late_does_not_undo_a_later_one(self):
        request = Request({"type": "http", "session": {"username": "alice"}})
        now = datetime.now(UTC)
        answer = lambda correct, at: practice.record_attempt(  # noqa: E731
            self.study["id"], practice.AttemptIn(nodeId=1, correct=correct, answeredAt=at), request
        )
        # Yesterday on the laptop, and an hour ago: right both times.
        answer(True, now - timedelta(days=1))
        recent = answer(True, now - timedelta(hours=1))
        self.assertEqual(recent["streak"], 2)
        # An answer made later counts from when it was made, not from now.
        self.assertLess(recent["knowledge"], 2 / 3)
        self.assertGreater(recent["knowledge"], 0.6)
        # The phone, back online, sends a wrong answer from two days ago.
        late = answer(False, now - timedelta(days=2))
        self.assertEqual((late["streak"], late["tauDays"]), (2, 2.0))
        state = store.get_practice_states("alice", self.study["id"])[1]
        self.assertEqual(state["streak"], 2)
        self.assertEqual(datetime.fromisoformat(state["last_seen_at"]), now - timedelta(hours=1))
        # It still counts as practice done that day.
        self.assertEqual(store.practice_totals("alice"), {self.study["id"]: {"answers": 3}})

    def test_an_answer_or_a_run_sent_twice_counts_once(self):
        request = Request({"type": "http", "session": {"username": "alice"}})
        attempt = practice.AttemptIn(nodeId=1, correct=True, eventId="3f2b8c1e-0000-4000-8000-000000000001")
        first = practice.record_attempt(self.study["id"], attempt, request)
        again = practice.record_attempt(self.study["id"], attempt, request)
        self.assertEqual((first["streak"], again["streak"]), (1, 1))
        self.assertEqual(store.practice_totals("alice"), {self.study["id"]: {"answers": 1}})
        # Another answer, with another id or with none, counts.
        other = practice.AttemptIn(nodeId=1, correct=True, eventId="3f2b8c1e-0000-4000-8000-000000000002")
        self.assertEqual(practice.record_attempt(self.study["id"], other, request)["streak"], 2)
        plain = practice.AttemptIn(nodeId=1, correct=True)
        self.assertEqual(practice.record_attempt(self.study["id"], plain, request)["streak"], 3)
        self.assertEqual(practice.record_attempt(self.study["id"], plain, request)["tauDays"], 8.0)
        # The same id from another account is another answer.
        store.register_user("bob")
        bobs = store.create_study("bob", "Test", store._tree_from_moves(["e4"]), {}, "white")
        bob = Request({"type": "http", "session": {"username": "bob"}})
        self.assertEqual(practice.record_attempt(bobs["id"], attempt, bob)["streak"], 1)

        run = practice.BulletRunIn(success=True, reason="finished", moves=3, timeMs=9000, eventId="3f2b8c1e-0000-4000-8000-000000000003")
        practice.record_bullet_run(self.study["id"], run, request)
        stats = practice.record_bullet_run(self.study["id"], run, request)
        self.assertEqual((stats["runs"], stats["successes"]), (1, 1))
        plain_run = practice.BulletRunIn(success=False, reason="time", moves=1, timeMs=60000)
        practice.record_bullet_run(self.study["id"], plain_run, request)
        self.assertEqual(practice.record_bullet_run(self.study["id"], plain_run, request)["runs"], 3)

    def test_queue_says_when_it_is_only_optional_review(self):
        request = Request({"type": "http", "session": {"username": "alice"}})
        queue = practice.practice_queue(self.study["id"], request)
        self.assertEqual(queue, {"nodeIds": [1], "optional": False, "items": [1], "states": {}})
        self.record()
        queue = practice.practice_queue(self.study["id"], request)
        self.assertEqual(
            queue,
            {
                "nodeIds": [1],
                "optional": True,
                "items": [1],
                "states": {"1": {"streak": 1, "tauDays": 1.0, "lastSeenAt": self.at}},
            },
        )

    def test_optional_review_puts_the_soonest_due_first(self):
        # 1.e4 e5 2.Nf3: White's moves 1 and 3, both practised, neither due.
        study = store.create_study("alice", "Review", store._tree_from_moves(["e4", "e5", "Nf3"]), {}, "white")
        now = datetime.now(UTC)
        # 1: seen 3 days ago, stable (32 days): due in about 4 days.
        # 3: seen 1 day ago, less stable (8 days): due in about 18 hours.
        for node_id, days_ago, tau in ((1, 3, 32.0), (3, 1, 8.0)):
            at = (now - timedelta(days=days_ago)).isoformat()
            store.record_practice_attempt("alice", study["id"], node_id, True, at, lambda prev, correct, tau=tau: (2, tau))
        request = Request({"type": "http", "session": {"username": "alice"}})
        queue = practice.practice_queue(study["id"], request)
        self.assertTrue(queue["optional"])
        self.assertEqual(queue["nodeIds"], [3, 1])

    def test_queue_from_a_variation(self):
        # 1.e4 e5 2.Nf3, and 1...c5 2.Nf3 (nodes 4, 5): White's moves are 1, 3 and 5.
        tree = store._tree_from_moves(["e4", "e5", "Nf3"])
        tree["nodes"][4] = {"id": 4, "san": "c5", "parentId": 1, "children": [5]}
        tree["nodes"][5] = {"id": 5, "san": "Nf3", "parentId": 4, "children": []}
        tree["nodes"][1]["children"].append(4)
        tree["nextId"] = 6
        request = Request({"type": "http", "session": {"username": "alice"}})

        study = store.create_study("alice", "Variations", tree, {}, "white")
        self.assertEqual(practice.practice_queue(study["id"], request)["items"], [1, 3, 5])
        sicilian = practice.practice_queue(study["id"], request, from_node_id=4)
        self.assertEqual((sicilian["items"], sicilian["nodeIds"]), ([5], [5]))
        with self.assertRaises(practice.HTTPException):
            practice.practice_queue(study["id"], request, from_node_id=999)

        # A line's knowledge: its positions only (5, the Sicilian's Nf3).
        store.record_practice_attempt("alice", study["id"], 5, True, self.at, practice.apply_answer)
        # (Knowledge fades a little with the seconds since: approximately.)
        line = practice.practice_knowledge(study["id"], request, from_node_id=4)
        self.assertEqual(line["positions"], 1)
        self.assertAlmostEqual(line["knowledge"], 1 / 3, places=5)
        whole = practice.practice_knowledge(study["id"], request)
        self.assertEqual(whole["positions"], 3)
        self.assertAlmostEqual(whole["knowledge"], 1 / 9, places=5)

        # Before the study's starting point: not part of what it practises.
        started = store.create_study("alice", "From c5", tree, {}, "white", start_node_id=4)
        with self.assertRaises(practice.HTTPException):
            practice.practice_queue(started["id"], request, from_node_id=2)
        self.assertEqual(practice.practice_queue(started["id"], request, from_node_id=4)["items"], [5])

    def test_drill_items_are_found_once_per_tree(self):
        # 1.e4 e5 2.Nf3: White's moves 1 and 3.
        tree = store._tree_from_moves(["e4", "e5", "Nf3"])
        study = store.create_study("alice", "Cached", tree, {}, "white")
        request = Request({"type": "http", "session": {"username": "alice"}})
        with patch.object(practice, "_walk_drill_items", wraps=practice._walk_drill_items) as walk:
            for _ in range(3):
                self.assertEqual(practice.practice_queue(study["id"], request)["items"], [1, 3])
                practice.practice_summary_all(request)
            self.assertEqual(sum(call.args[0] == study["tree"] for call in walk.call_args_list), 1)
            # A changed tree is found again: 2...Nc6 3.Bb5 adds White's move 5.
            tree["nodes"][3]["children"] = [4]
            tree["nodes"][4] = {"id": 4, "san": "Nc6", "parentId": 3, "children": [5]}
            tree["nodes"][5] = {"id": 5, "san": "Bb5", "parentId": 4, "children": []}
            tree["nextId"] = 6
            store.update_study("alice", study["id"], "Cached", tree, {}, "white")
            self.assertEqual(practice.practice_queue(study["id"], request)["items"], [1, 3, 5])
            # ...and from the reply on, the line's own.
            self.assertEqual(practice.practice_queue(study["id"], request, from_node_id=4)["items"], [5])

    def test_concurrent_answers_grade_latest_committed_state(self):
        self.record()
        self.record()
        barrier = threading.Barrier(2)

        def slow_grade(prev, correct):
            # Keep the read/grade/write window open so an unlocked read would
            # allow both answers to grade the same previous state.
            time.sleep(0.1)
            return practice.apply_answer(prev, correct)

        def answer():
            barrier.wait(timeout=5)
            return self.record(grade=slow_grade)

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: answer(), range(2)))

        self.assertEqual(sorted((r["streak"], r["tau_days"]) for r in results), [(3, 4.0), (3, 8.0)])
        state = store.get_practice_states("alice", self.study["id"])[1]
        self.assertEqual(state["tau_days"], 8.0)
        self.assertEqual(store.practice_totals("alice"), {self.study["id"]: {"answers": 4}})

    def test_log_failure_rolls_back_state(self):
        for existing in (False, True):
            with self.subTest(existing=existing):
                if existing:
                    self.record()
                before = store.get_practice_states("alice", self.study["id"])
                totals = store.practice_totals("alice")
                with store._connect() as conn:
                    conn.execute("""
                        CREATE TRIGGER fail_practice_log BEFORE INSERT ON practice_log
                        BEGIN SELECT RAISE(ABORT, 'log failed'); END
                    """)
                with self.assertRaisesRegex(sqlite3.IntegrityError, "log failed"):
                    self.record(correct=False)
                self.assertEqual(store.get_practice_states("alice", self.study["id"]), before)
                self.assertEqual(store.practice_totals("alice"), totals)
                with store._connect() as conn:
                    conn.execute("DROP TRIGGER fail_practice_log")


if __name__ == "__main__":
    unittest.main()
