"""Server-owned place evidence. A language model is never a source of facts."""
from __future__ import annotations

import copy
import html
import json
import math
import os
import re
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import world

DATA = json.loads(Path(__file__).with_name("catalog").joinpath("places.json").read_text(encoding="utf-8"))
TTL = 21600
_cache = {}
_lock = threading.Lock()


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class CoverageError(ValueError):
    def __init__(self, city, count, days):
        self.details = {"code": "planning_coverage", "destination": city, "candidate_count": count,
                        "recommended_days": min(days, max(1, math.ceil(count / 2))),
                        "can_relax": bool(count),
                        "error": f"当前数据源仅覆盖{city}的 {count} 个候选地点，无法可靠安排 {days} 天紧凑行程。这不代表当地只有这些景点。请缩短日期，或明确接受自由活动；不会自动安排周边城市。"}
        super().__init__(self.details["error"])


def get_json(url):
    request = urllib.request.Request(url, headers={"User-Agent": "TripAgentCourse/1.0"})
    with urllib.request.urlopen(request, timeout=7) as response:
        return json.loads(response.read(2_000_000))


def amap_places(city):
    """Bounded city-limited POI discovery; no price inference from business.cost."""
    key_file = os.environ.get("TRIP_AGENT_AMAP_KEY_FILE", "")
    if not key_file:
        return [], "未配置高德 Web 服务 Key，使用有来源的人工地点库。"
    try:
        api_key = Path(key_file).read_text(encoding="utf-8").strip()
        query = urllib.parse.urlencode({"key": api_key, "keywords": "景点", "types": "110000", "region": city,
            "city_limit": "true", "page_size": 25, "page_num": 1, "show_fields": "business"})
        result = get_json("https://restapi.amap.com/v5/place/text?" + query)
        if not isinstance(result, dict) or result.get("status") != "1" or not isinstance(result.get("pois", []), list):
            return [], "高德查询失败；未把空结果当作当地没有景点。"
        found = []
        for poi in result.get("pois", []):
            if not isinstance(poi, dict):
                continue
            if city not in str(poi.get("cityname", "")) and city not in str(poi.get("adname", "")):
                continue
            if not poi.get("id") or not poi.get("name"):
                continue
            found.append({"id": "amap:" + poi["id"], "name": poi["name"], "aliases": [],
                "source": "https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch",
                "source_label": "高德地点检索（地点记录，不代表营业或有票）", "checked_at": now(),
                "ticket": None, "opening": "营业与预约状态待核实", "amap_id": poi["id"]})
        return found, "已查询高德市内地点记录；票价、营业和库存仍需独立核验。"
    except (OSError, ValueError):
        return [], "高德暂不可用，回退到有来源的人工地点库；没有生成替代地点。"


def context(city, days=None, policy="strict"):
    city = city.strip().removesuffix("市")
    if policy not in ("strict", "relaxed"):
        raise ValueError("行程节奏选项无效")
    with _lock:
        cached = _cache.get(("places", city))
    overview = None
    if cached and time.monotonic() - cached[0] < TTL:
        places, note = copy.deepcopy(cached[1])
        with _lock:
            cached_overview = _cache.get(("overview", city))
        if cached_overview and time.monotonic() - cached_overview[0] < TTL:
            overview = copy.deepcopy(cached_overview[1])
    else:
        places = copy.deepcopy(DATA.get(city, []))
        extra, note = amap_places(city)
        names = {n for p in places for n in [p["name"], *p.get("aliases", [])]}
        places.extend(p for p in extra if p["name"] not in names)
        if not places:
            foreign, foreign_note, overview = world.places_for(city)
            if foreign:
                places.extend(foreign)
                note = foreign_note
            elif not extra:
                note = foreign_note
            else:
                note = note + "；" + foreign_note
        with _lock:
            if len(_cache) > 128:
                _cache.clear()
            _cache[("places", city)] = (time.monotonic(), copy.deepcopy((places, note)))
            if overview is not None:
                _cache[("overview", city)] = (time.monotonic(), copy.deepcopy(overview))
    if days is not None and (not places or (days > math.ceil(len(places) / 2) and policy != "relaxed")):
        raise CoverageError(city, len(places), days)
    return {"city": city, "places": places, "note": note, "policy": policy, "overview": overview}


def prompt(ctx):
    return ("\n事实约束：景点只能从以下候选库选择，使用其规范名称，整个行程每个地点只能出现一次（别名也算同一个）。"
        "不得发明、扩展或使用同一园区的别名补足天数。餐饮和住宿只写区域/类型建议，不编造具体商户或房源。"
        + ("用户已明确接受慢节奏：候选不足时可使用 place='自由安排（不指定景点）', kind='free_time', cost=0；不可把它描述成真实景点。"
           if ctx["policy"] == "relaxed" else "用户未接受自由活动，不得用自由活动补齐日期。")
        + "开放提示需遵守；成都博物馆周一保守避开，法定节假日例外须另行核实。公布票价按所有人均为成人计算，不含优惠和体验。"
        + json.dumps([{k: p.get(k) for k in ("id", "name", "opening", "ticket")} for p in ctx["places"]], ensure_ascii=False))


def resolve(ctx, name):
    normalized = re.sub(r"[\s·（）()]+", "", name)
    for place in ctx["places"]:
        if normalized in [re.sub(r"[\s·（）()]+", "", n) for n in [place["name"], *place.get("aliases", [])]]:
            return place
    raise ValueError(f"地点「{name}」不在当前有来源的候选库中，请更换地点或补充数据源")


def normalize_free_day(raw, ctx):
    """An explicitly consented blank day is a valid rest day, not a missing POI."""
    if not isinstance(raw, dict) or ctx["policy"] != "relaxed":
        return raw
    activities = raw.get("activities")
    if not isinstance(activities, list) or not all(isinstance(a, dict) and a.get("place") == "自由安排（不指定景点）" and type(a.get("cost")) is int and a["cost"] == 0 for a in activities):
        return raw
    result = copy.deepcopy(raw)
    meals = []
    if not isinstance(raw.get("meals", []), list):
        return raw
    for meal in raw.get("meals", []):
        at = meal.get("time", "") if isinstance(meal, dict) else ""
        if re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", at):
            meals.append(int(at[:2]) * 60 + int(at[3:]))
    hour = next((h for h in (10, 14, 16, 20) if all(h * 60 + 60 <= m or h * 60 >= m + 60 for m in meals)), 10)
    result["activities"] = [{"time": f"{hour}:00", "place": "自由安排（不指定景点）", "kind": "free_time",
        "description": "用户已同意行程留白；当天未安排已核验景点，可休息或自行安排。", "cost": 0,
        "category": "自由活动", "duration_minutes": 60}]
    return result


def ground(days, ctx, party, start=None, price_days=None):
    """Validate the whole itinerary; only explicitly selected days get new prices."""
    seen = set()
    for day in days:
        for item in day["activities"]:
            if item.get("kind") == "free_time":
                if ctx["policy"] != "relaxed" or item["place"] != "自由安排（不指定景点）" or item["cost"] != 0:
                    raise ValueError("自由活动需要用户明确同意，且不得伪装成收费景点")
                continue
            place = resolve(ctx, item["place"])
            if item.get("place_id") and item["place_id"] != place["id"]:
                raise ValueError("地点编号与名称不匹配")
            if place["id"] in seen:
                raise ValueError(f"跨日期重复景点：{place['name']}；不能换别名重复安排")
            seen.add(place["id"])
            if start and place.get("closed_weekday") == (date.fromisoformat(start) + timedelta(days=day["day"] - 1)).weekday():
                raise ValueError(f"{place['name']} 当日通常闭馆，请换一天；节假日例外尚未核实")
            if price_days is None or day["day"] in price_days:
                ticket = ticket_fact(place)
                if ticket and ticket["status"] == "official_current":
                    item["cost"] = ticket["unit_price"] * party


def ticket_fact(place):
    ticket = place.get("ticket")
    if not ticket:
        return None
    with _lock:
        cached = _cache.get(("ticket", place["id"]))
    if cached and time.monotonic() - cached[0] < TTL:
        return copy.deepcopy(cached[1])
    result = dict(ticket, status="reference_snapshot", error="暂未实时核验，保留来源快照，不按实时价格承诺")
    # Only these two hard-coded official URLs may be fetched. Never fetch model/user URLs.
    patterns = {"cd-panda": r"成人票[：:\s]*([0-9]{1,3})\s*元", "cd-wuhou": r"全价门票\s*[￥¥]?\s*([0-9]{1,3})"}
    if place["id"] in patterns:
        try:
            request = urllib.request.Request(ticket["url"], headers={"User-Agent": "TripAgentCourse/1.0"})
            with urllib.request.urlopen(request, timeout=6) as response:
                page = response.read(2_000_000).decode("utf-8", errors="replace")
            plain = html.unescape(re.sub(r"<[^>]+>", " ", page))
            match = re.search(patterns[place["id"]], plain)
            if not match or not 1 <= int(match[1]) <= 1000:
                raise ValueError("官方网页结构变化，无法提取票价")
            result.update(unit_price=int(match[1]), status="official_current", checked_at=now(),
                          expires_at=(datetime.now(timezone.utc) + timedelta(seconds=TTL)).isoformat(timespec="seconds"), error="")
        except (OSError, ValueError):
            pass
    with _lock:
        _cache[("ticket", place["id"])] = (time.monotonic(), result)
    return copy.deepcopy(result)


def evidence(days, ctx, party, total):
    records, confirmed = [], 0
    for day in days:
        for index, activity in enumerate(day["activities"]):
            if activity.get("kind") == "free_time" and activity["place"] == "自由安排（不指定景点）" and activity["cost"] == 0:
                continue
            try:
                p = resolve(ctx, activity["place"])
            except ValueError:
                records.append({"day": day["day"], "index": index, "name": activity["place"], "status": "unverified"})
                continue
            ticket = ticket_fact(p)
            matching = bool(ticket and ticket["status"] == "official_current" and activity["cost"] == ticket["unit_price"] * party)
            if matching:
                confirmed += activity["cost"]
            links = world.links_for(p, ctx["city"])
            records.append({"day": day["day"], "index": index, "place_id": p["id"], "name": p["name"],
                "status": "sourced", "url": p["source"], "source_label": p["source_label"],
                "checked_at": p["checked_at"], "opening": p.get("opening", "营业情况待核实"),
                "coordinate_status": "人工参考坐标，待地图服务核验" if p.get("coordinates") else "无可靠坐标，未绘点",
                "ticket": ticket, "party_size": party, "planned_cost": activity["cost"], "price_matches": matching,
                "summary": p.get("summary", ""), "category": p.get("category", ""), "address": p.get("address", ""),
                "fee_note": p.get("fee_note", ""), "links": links, "primary_url": links[0]["url"] if links else p["source"]})
    return {"version": 1, "checked_at": now(), "activities": records, "coverage_note": ctx["note"],
        "overview": ctx.get("overview"),
        "budget": {"published_ticket_total": confirmed, "estimated_remainder": total - confirmed, "total": total},
        "notice": "官方公布票价不等于当日余票或成交价。暂按全员成人计算；其他费用为预算估算。刷新依据不会自动改动已保存的价格或受保护日期。"}


def warm_tickets(ctx):
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(ticket_fact, [p for p in ctx["places"] if p.get("ticket")]))
