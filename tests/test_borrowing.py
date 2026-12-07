import os
import unittest

os.environ["DATABASE_URL"] = "sqlite:///:memory:"
from app import ProblemDeck, app


def borrows_in_every_column(a, b):
    if not 10 <= a <= 1_000_000 or not 0 <= b < a:
        return False
    borrow = 0
    while a >= 10:
        borrow = int(a % 10 - borrow < b % 10)
        if not borrow:
            return False
        a //= 10
        b //= 10
    return a - borrow >= b


class PracticeTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_borrowing_deck_matches_exhaustive_search(self):
        deck = ProblemDeck(1, 250, borrowing=True)
        got = {deck.pair_at(i) for i in range(deck.size)}
        expected = {(a, b) for a in range(1, 251) for b in range(a)
                    if borrows_in_every_column(a, b)}
        self.assertEqual(got, expected)
        self.assertEqual(len(got), deck.size)
        self.assertNotIn((14, 3), got)
        self.assertNotIn((234, 117), got)  # Units borrow, tens do not.
        self.assertIn((234, 137), got)

    def test_large_ranges_use_bounded_batches(self):
        for mode in ["full", "adaptive", "weak", "borrowing"]:
            r = self.client.post("/api/session/start", json={
                "mode": mode, "min_a": 1, "max_a": 1_000_000, "session_size": 73,
            })
            self.assertEqual(r.status_code, 200)
            pairs = {(p["a"], p["b"]) for p in r.json["problems"]}
            self.assertEqual(len(pairs), 73)
            self.assertTrue(all(0 <= b < a <= 1_000_000 for a, b in pairs))
            if mode == "borrowing":
                self.assertTrue(all(borrows_in_every_column(a, b) for a, b in pairs))

    def test_maximum_exact_range_and_zero(self):
        deck = ProblemDeck(1_000_000, 1_000_000, borrowing=True)
        self.assertEqual(deck.pair_at(0), (1_000_000, 1))
        self.assertEqual(deck.pair_at(deck.size - 1), (1_000_000, 999_999))
        self.assertEqual(ProblemDeck(1, 1).pair_at(0), (1, 0))

    def test_narrow_count_mode_repeats_until_chosen_count(self):
        r = self.client.post("/api/session/start", json={
            "min_a": 1, "max_a": 1, "session_size": 7,
        })
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json["session_size"], 7)
        self.assertEqual({(p["a"], p["b"]) for p in r.json["problems"]}, {(1, 0)})
        saved = self.client.post("/api/session/complete", json={
            "results": [{"a": 1, "b": 0, "correct": True}],
        })
        self.assertEqual(saved.json["home"]["recent_sessions"][-1]["total_problems"], 1)

    def test_timed_mode_returns_refillable_batch(self):
        config = {"mode": "borrowing", "duration_seconds": 600, "max_a": 800}
        first = self.client.post("/api/session/start", json=config).json
        more = self.client.post("/api/session/start", json={**config, "batch_only": True}).json
        self.assertIsNone(first["session_size"])
        self.assertEqual(first["duration_seconds"], 600)
        self.assertIn("home", first)
        self.assertNotIn("home", more)
        self.assertEqual(len(more["problems"]), 100)

    def test_rejects_out_of_range_or_impossible_config(self):
        for config in [{"max_a": 1_000_001}, {"mode": "borrowing", "min_a": 1, "max_a": 9},
                       {"session_size": 0}, {"duration_seconds": 10801}]:
            self.assertEqual(self.client.post("/api/session/start", json=config).status_code, 400)


if __name__ == "__main__":
    unittest.main()
