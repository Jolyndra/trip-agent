import unittest
from unittest.mock import patch

import server


def day(number, first="09:00", cost=20):
    return {
        "day": number,
        "title": f"第 {number} 天",
        "transport_cost": 20,
        "activities": [
            {"time": first, "place": f"地点 {number}A", "description": "城市漫步", "cost": cost,
             "category": "体验", "duration_minutes": 60},
            {"time": "13:00", "place": f"地点 {number}B", "description": "参观展览", "cost": 0,
             "category": "景点", "duration_minutes": 90},
        ],
    }


class CopilotValidationTests(unittest.TestCase):
    def test_time_conflict_is_rejected(self):
        item = day(1)
        item["activities"][1]["time"] = "09:30"
        with self.assertRaisesRegex(ValueError, "时间冲突"):
            server.clean_day(item, 1)

    def test_budget_cap_is_enforced(self):
        with self.assertRaisesRegex(ValueError, "超过预算"):
            server.check_budget([day(1, cost=120)], 100)
        with self.assertRaisesRegex(ValueError, "增加"):
            server.check_budget([day(1, cost=80)], 500, maximum=50)

    def test_protected_day_in_natural_language(self):
        self.assertEqual(server.protected_days_in("保留第一天，第二天晚点出发", 3), {1})

    def test_revise_retries_and_preserves_locked_day(self):
        original = [day(1), day(2)]
        wrong = {"updates": [day(1, "10:00")], "summary": "错误修改"}
        proposed = {"updates": [day(2, "10:30")], "summary": "第二天晚点出发"}
        payload = {"trip": {"destination": "成都", "duration": 2, "budget": 500, "days": original},
                   "instruction": "保留第一天，第二天晚点出发", "protected_days": [1], "keep_cost": True}
        with patch.object(server, "deepseek", side_effect=[wrong, proposed]) as mocked:
            result = server.revise(payload)
        self.assertEqual(mocked.call_count, 2)
        self.assertEqual(result["changed_days"], [2])
        self.assertEqual(result["days"][0], server.clean_day(original[0], 1))
        self.assertTrue(result["checks"]["protected_days_unchanged"])
        self.assertTrue(result["checks"]["cost_not_increased"])


if __name__ == "__main__":
    unittest.main()
