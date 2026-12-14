import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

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


def complete_day(number, last=False):
    item = day(number)
    item["transport_plan"] = "地铁与步行"
    item["meals"] = [{"meal_type": "午餐", "time": "12:00", "place": "当地餐馆",
                      "description": "正餐估算", "cost": 60}]
    item["lodging"] = None if last else {"name": "经济型酒店", "area": "市中心",
        "description": "具体房源待查", "cost": 200}
    item["travel_legs"] = [{"phase": "返程" if last else "去程", "mode": "高铁",
        "from": "成都" if last else "上海", "to": "上海" if last else "成都",
        "description": "实际班次待查", "cost": 100, "duration_minutes": 180}]
    return item


class CopilotValidationTests(unittest.TestCase):
    def test_date_range_and_group_budget_reach_model(self):
        start = datetime.now(ZoneInfo("Asia/Shanghai")).date() + timedelta(days=4)
        end = start + timedelta(days=1)
        payload = {"origin": "上海", "destination": "成都", "start_date": start.isoformat(), "end_date": end.isoformat(),
                   "duration": 2, "party_size": 3, "budget": 1000, "preferences": "美食、博物馆",
                   "custom_requirements": "少走路"}
        with patch.object(server, "deepseek", return_value={"days": [complete_day(1), complete_day(2, last=True)], "summary": "轻松游"}) as mocked:
            result = server.generate(payload)
        prompt = mocked.call_args.args[0][1]["content"]
        self.assertIn("3人", prompt)
        self.assertIn("少走路", prompt)
        self.assertIn(start.isoformat(), prompt)
        self.assertEqual(result["checks"]["estimated_cost"], 600)
        with self.assertRaisesRegex(ValueError, "1–10 天"):
            server.trip_dates(start.isoformat(), (start + timedelta(days=10)).isoformat())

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
        with self.assertRaisesRegex(ValueError, "超过预算"):
            server.check_budget([server.clean_day(complete_day(1), 1)], 300)

    def test_complete_plan_requires_meals_and_stay(self):
        incomplete = complete_day(1)
        del incomplete["meals"]
        with self.assertRaisesRegex(ValueError, "餐"):
            server.clean_day(incomplete, 1, complete=True, overnight=True)
        incomplete = complete_day(1)
        incomplete["lodging"] = None
        with self.assertRaisesRegex(ValueError, "住宿"):
            server.clean_day(incomplete, 1, complete=True, overnight=True)

    def test_protected_day_in_natural_language(self):
        self.assertEqual(server.protected_days_in("保留第一天，第二天晚点出发", 3), {1})
        self.assertEqual(server.protected_days_in("保留12月21日，12月22日晚点出发", 3, "2026-12-21"), {1})
        self.assertEqual(server.referenced_days("12月22日晚点出发", 3, "2026-12-21"), {2})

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
