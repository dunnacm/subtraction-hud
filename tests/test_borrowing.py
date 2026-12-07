import os
import unittest

os.environ["DATABASE_URL"] = "sqlite:///:memory:"
from app import app, build_borrowing_pool


class BorrowingTest(unittest.TestCase):
    def test_deck_is_exhaustive(self):
        pool = build_borrowing_pool()
        self.assertEqual(len(pool), 2025)
        self.assertEqual(len(set(pool)), 2025)
        self.assertEqual(sum(b < 10 for _, b in pool), 405)
        self.assertEqual(sum(b >= 10 for _, b in pool), 1620)
        self.assertIn((34, 7), pool)
        self.assertIn((34, 17), pool)
        self.assertIn((90, 89), pool)
        self.assertNotIn((14, 3), pool)
        self.assertNotIn((34, 24), pool)
        self.assertNotIn((34, 37), pool)
        self.assertTrue(all(10 <= a <= 99 and 1 <= b < a and a % 10 < b % 10 for a, b in pool))

    def test_borrowing_ignores_original_deck_range(self):
        response = app.test_client().post("/api/session/start", json={
            "mode": "borrowing", "min_a": 1, "max_a": 20, "session_size": 2025,
        })
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual((data["mode"], data["min_a"], data["max_a"]), ("borrowing", 10, 99))
        self.assertEqual({(p["a"], p["b"]) for p in data["problems"]}, set(build_borrowing_pool()))

    def test_original_full_deck_is_unchanged(self):
        data = app.test_client().post("/api/session/start", json={"mode": "full"}).get_json()
        self.assertEqual(data["mode"], "full")
        self.assertEqual(len(data["problems"]), 190)


if __name__ == "__main__":
    unittest.main()
