"""The practice rules against the cases the mobile app's copy of them is
held to as well (practice_cases.json, read by mobile/tests/practice.test.mjs
too), so that the two can't drift apart."""

import json
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from app import practice

CASES = json.loads((Path(__file__).parent / "practice_cases.json").read_text())
NOW = datetime.fromisoformat(CASES["now"])


class _Now(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW.astimezone(tz)


def _states(case: dict) -> dict[int, dict]:
    """The case's states as the store gives them."""
    return {
        int(node_id): {"streak": s["streak"], "tau_days": s["tauDays"], "last_seen_at": s["lastSeenAt"]}
        for node_id, s in case["states"].items()
    }


class SharedPracticeCases(unittest.TestCase):
    def setUp(self):
        clock = patch.object(practice, "datetime", _Now)
        clock.start()
        self.addCleanup(clock.stop)

    def test_cases(self):
        for case in CASES["cases"]:
            with self.subTest(case["name"]):
                items, states = case["items"], _states(case)
                for node_id in items:
                    expected = case["knowledge"][str(node_id)]
                    got = practice.knowledge(states.get(node_id))
                    if expected is None:
                        self.assertIsNone(got)
                    else:
                        self.assertAlmostEqual(got, expected, places=9)
                self.assertEqual([n for n in items if practice.is_due(states.get(n))], case["due"])
                self.assertEqual([n for n in items if n not in states], case["new"])
                aggregate = practice.study_knowledge(items, states)
                if case["studyKnowledge"] is None:
                    self.assertIsNone(aggregate)
                else:
                    self.assertAlmostEqual(aggregate, case["studyKnowledge"], places=9)
                self.assertEqual(practice.build_queue(items, states), (case["queue"], case["optional"]))

    def test_answers(self):
        for answer in CASES["answers"]:
            with self.subTest(answer):
                prev = answer["prev"] and {"streak": answer["prev"]["streak"], "tau_days": answer["prev"]["tauDays"]}
                after = answer["after"]
                self.assertEqual(practice.apply_answer(prev, answer["correct"]), (after["streak"], after["tauDays"]))


if __name__ == "__main__":
    unittest.main()
