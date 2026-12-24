"""Regressions for invented extensions and ungrounded weather alternatives."""

from copy import deepcopy
from datetime import timedelta
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import facts
from trip import domain, weather
from trip.agents import Supervisor
from trip.demo import Demo, sample
from trip.gateway import GatewayError
from test_amap_cards import amap_row


class Scripted(Demo):
    model = "grounding-test"

    def __init__(self, *drafts):
        super().__init__()
        self.drafts = list(drafts)
        self.planners = 0

    def ask(self, role, task, state, *args):
        if role == "行程规划":
            index = min(self.planners, len(self.drafts) - 1)
            self.planners += 1
            return deepcopy(self.drafts[index])
        return deepcopy(super().ask(role, task, state, *args))


@patch("trip.tools.secret", return_value="")
class GroundingTests(unittest.TestCase):
    def setUp(self):
        self.trip = sample()
        self.catalog = facts.context("成都", allow_world=False)
        self.catalog["tickets"] = {}

    def test_invented_prefix_suffix_and_parentheses_do_not_borrow_sources(self, _):
        for name in ("人民公园虚构海底世界", "虚构人民公园", "人民公园（虚构海底世界）", "莫言旧居虚构星际水族馆"):
            city = "高密" if name.startswith("莫言") else "成都"
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "候选库"):
                facts.resolve(facts.context(city, allow_world=False), name)

    def test_bounded_visit_label_is_canonicalized_without_claiming_a_facility(self, _):
        days = [{"day": 1, "activities": [{"place": "成都人民公园漫步", "cost": 0}]}]
        facts.ground(days, self.catalog, 1)
        self.assertEqual(days[0]["activities"][0]["place"], "人民公园")
        row = amap_row(name="遇龙河景区", cityname="桂林市", adname="阳朔县")
        ctx = {"city": "阳朔", "places": [facts._amap_entry(row, "阳朔")], "policy": "strict", "tickets": {}}
        days[0]["activities"][0]["place"] = "遇龙河竹筏（阳朔段）"
        facts.ground(days, ctx, 1)
        self.assertEqual(days[0]["activities"][0]["place"], "遇龙河景区")
        with self.assertRaises(ValueError):
            facts.resolve(ctx, "遇龙河虚构天空之城竹筏（阳朔段）")

    def test_amap_cannot_reintroduce_invented_extensions_as_aliases(self, _):
        row = amap_row(name="人民公园", cityname="成都市", adname="青羊区")
        provider = SimpleNamespace(key="fixture", verify_place=lambda name: [row])
        ctx = {"city": "成都", "places": []}
        for name in ("人民公园虚构海底世界", "虚构人民公园"):
            self.assertIsNone(facts.amap_verify(ctx, provider, name))
        self.assertEqual(ctx["places"], [])
        self.assertEqual(facts.amap_verify(ctx, provider, "人民公园")["name"], "人民公园")

    def test_canonicalization_preserves_locked_aliases_and_deduplicates_visits(self, _):
        days = [{"day": 1, "activities": [{"place": "成都人民公园", "cost": 0}]},
                {"day": 2, "activities": [{"place": "宽窄巷子", "cost": 0}]}]
        before = deepcopy(days[0])
        facts.ground(days, self.catalog, 1, price_days={2}, preserve_legacy=True)
        self.assertEqual(days[0], before)
        days[1]["activities"][0]["place"] = "人民公园漫步"
        with self.assertRaisesRegex(ValueError, "跨日期重复"):
            facts.ground(days, self.catalog, 1, price_days={2}, preserve_legacy=True)

    def test_complete_workflow_rejects_fake_attraction_then_repairs_it(self, _):
        bad = {"days": Demo().days, "summary": "错误草案"}
        bad["days"][0]["activities"][0]["place"] = "人民公园虚构海底世界"
        good = {"days": Demo().days, "summary": "恢复真实景点"}
        model = Scripted(bad, good)
        result = Supervisor(model, forecast=lambda t: {"days": {}}, ticket_lookup=facts.snapshot).run(self.trip)
        self.assertEqual(model.planners, 2)
        self.assertEqual(result["days"][0]["activities"][0]["place"], "人民公园")
        self.assertNotIn("虚构", str(result["evidence"]))

    def ground_backup(self, day, **kwargs):
        weather.ground_backups([day], self.catalog, self.trip, {day["day"]}, **kwargs)

    def test_unknown_and_other_city_backups_fail_even_with_indoor_keywords(self, _):
        for name in ("高密虚构星际水族馆", "中国国家博物馆", "人民公园虚构海底世界"):
            day = deepcopy(Demo().days[0])
            day.update(weather_backup="改去室内", weather_backup_places=[name])
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "天气备选"):
                self.ground_backup(day)

    def test_structured_backup_rewrites_all_unverified_prose_and_attaches_sources(self, _):
        day = deepcopy(Demo().days[0])
        day.update(weather_backup="四川博物院之后去虚构水族馆，保证免票24小时开放。", weather_backup_places=["川博"])
        self.ground_backup(day)
        self.assertEqual(day["weather_backup_places"], ["四川博物院"])
        self.assertIn("人民公园", day["weather_backup"])
        for claim in ("虚构", "保证", "免票", "24小时"):
            self.assertNotIn(claim, day["weather_backup"])
        evidence = facts.evidence([day], self.catalog, 2, domain.total([day]), start_date=self.trip["start_date"])
        row = evidence["weather_backups"][0]
        self.assertEqual(row["status"], "sourced")
        self.assertEqual(row["places"][0]["url"], facts.resolve(self.catalog, "四川博物院")["source"])

    def test_legacy_backup_only_recovers_positive_sourced_venues(self, _):
        day = deepcopy(Demo().days[0])
        day["weather_backup"] = "改去四川博物院，另外去虚构海底世界"
        self.ground_backup(day)
        self.assertNotIn("虚构", day["weather_backup"])
        self.assertEqual(day["weather_backup_places"], ["四川博物院"])
        day.pop("weather_backup_places")
        day["weather_backup"] = "不要去四川博物院，改去虚构水族馆"
        with self.assertRaisesRegex(ValueError, "天气备选"):
            self.ground_backup(day)

    def test_outdoor_closed_and_out_of_town_backups_are_not_indoor_alternatives(self, _):
        day = deepcopy(Demo().days[0])
        day["weather_backup_places"] = ["人民公园"]
        with self.assertRaisesRegex(ValueError, "室内场馆依据"):
            self.ground_backup(day)
        day["weather_backup_places"] = ["成都博物馆"]
        monday = domain.today() + timedelta(days=(7 - domain.today().weekday()) % 7)
        trip = self.trip | {"start_date": monday.isoformat(), "end_date": (monday + timedelta(days=2)).isoformat()}
        with self.assertRaisesRegex(ValueError, "通常闭馆"):
            weather.ground_backups([day], self.catalog, trip, {1})
        place = deepcopy(facts.resolve(self.catalog, "成都博物馆"))
        place.update(id="fixture-jinsha", name="金沙遗址博物馆", aliases=[])
        self.catalog["places"].append(place)
        day["weather_backup_places"] = ["金沙遗址博物馆"]
        with self.assertRaisesRegex(ValueError, "公告闭馆期"):
            weather.ground_backups([day], self.catalog, self.trip | {"start_date": "2026-12-25", "end_date": "2026-12-27"}, {1})

    def test_protected_legacy_backup_is_unchanged_and_unverified(self, _):
        days = deepcopy(Demo().days)
        days[0]["weather_backup"] = "去高密虚构星际水族馆"
        before = deepcopy(days[0])
        weather.ground_backups(days, self.catalog, self.trip, {2})
        self.assertEqual(days[0], before)
        self.assertEqual(weather.backup_sources(days, self.catalog)[0]["status"], "unverified")

    def test_refresh_does_not_trust_client_backup_places_or_prose(self, _):
        day = deepcopy(Demo().days[0])
        day.update(weather_backup="去虚构水族馆", weather_backup_places=["四川博物院"])
        before = deepcopy(day)
        row = facts.evidence([day], self.catalog, 2, domain.total([day]))["weather_backups"][0]
        self.assertEqual(row["status"], "unverified")
        self.assertEqual(day, before)

    def test_complete_workflow_rejects_unverified_backup_and_accepts_repair(self, _):
        bad = {"days": Demo().days, "summary": "错误备选"}
        bad["days"][0]["weather_backup"] = "雷暴时改去高密虚构星际水族馆，室内游览"
        good = deepcopy(bad)
        good["days"][0]["weather_backup_places"] = ["四川博物院"]
        forecast = lambda t: {"days": {t["start_date"]: {"code": 95, "rain": 95}}}
        model = Scripted(bad, good)
        result = Supervisor(model, forecast=forecast, ticket_lookup=facts.snapshot).run(self.trip)
        self.assertEqual(model.planners, 2)
        self.assertNotIn("虚构", result["days"][0]["weather_backup"])
        self.assertEqual(result["checks"]["weather_backup_sources"][0]["status"], "sourced")
        self.assertTrue(result["checks"]["weather_exposure"][0]["has_backup"])

    def test_persistent_fake_backup_fails_with_bounded_retries(self, _):
        bad = {"days": Demo().days, "summary": "无效备选"}
        bad["days"][0]["weather_backup"] = "室内游览高密虚构星际水族馆"
        model = Scripted(bad)
        with self.assertRaisesRegex(GatewayError, "天气备选"):
            Supervisor(model, forecast=lambda t: {"days": {}}, ticket_lookup=facts.snapshot).run(self.trip)
        self.assertLessEqual(model.planners, 3)

    def test_refresh_rejects_conflicting_place_id(self, _):
        day = deepcopy(Demo().days[0])
        day["activities"][0]["place_id"] = "cd-panda"
        row = facts.evidence([day], self.catalog, 2, domain.total([day]))["activities"][0]
        self.assertEqual(row["status"], "unverified")
        self.assertNotIn("url", row)

    def test_pinned_alias_survives_canonicalization_in_revision(self, _):
        days = deepcopy(Demo().days)
        days[0]["activities"][0]["place"] = "成都人民公园"
        updated = deepcopy(days[0])
        updated["activities"][0]["time"] = "14:40"
        model = Scripted({"updates": [updated], "summary": "晚十分钟"})
        result = Supervisor(model, forecast=lambda t: {"days": {}}).run(
            {"trip": self.trip | {"days": days}, "instruction": "第一天保留成都人民公园，晚十分钟出发"},
            True,
        )
        self.assertEqual(result["days"][0]["activities"][0]["place"], "人民公园")
        self.assertEqual(model.planners, 1)

    def test_activity_prefix_does_not_turn_into_an_indoor_backup(self, _):
        day = deepcopy(Demo().days[1])
        day["activities"][1]["weather_backup"] = "改去虚构水族馆"
        cleaned = domain.clean_day(day, 2, 3)
        with self.assertRaisesRegex(ValueError, "天气备选"):
            self.ground_backup(cleaned)

    def test_backup_place_schema_rejects_missing_or_unbounded_names(self, _):
        for invalid in ([], "四川博物院", ["四川博物院"] * 4, [123], ["a" * 91]):
            with self.subTest(value=invalid), self.assertRaisesRegex(ValueError, "天气备选"):
                domain.clean_day(Demo().days[0] | {"weather_backup_places": invalid}, 1, 3)
