"""Narrow tool interfaces. The model cannot choose hosts, credentials, cities or dates."""

import math
import re
import threading
import time
from itertools import pairwise
from urllib.parse import urlencode
from urllib.request import Request

from .domain import parse_date, rows, text, today
from .gateway import GatewayError, read_json, secret, valid_amap_key
from .weather import DAILY, unpack_daily

_CACHE = {}
_LOCK = threading.Lock()
_AMAP_LOCK = threading.Lock()
_AMAP_NEXT = {}


def amap_get(kind, url, **params):
    # Space departures independently for the two Web Service APIs, across all HTTP workers.
    with _AMAP_LOCK:
        now = time.monotonic()
        when = max(now, _AMAP_NEXT.get(kind, 0))
        _AMAP_NEXT[kind] = when + 0.35
    if when > now:
        time.sleep(when - now)
    return get(url, **params)


# WGS84 example locations from the original Chengdu demo.
CHENGDU = {
    "人民公园": (30.6614, 104.0574),
    "宽窄巷子": (30.6656, 104.0538),
    "成都大熊猫繁育研究基地": (30.7387, 104.1444),
    "成都博物馆": (30.666, 104.0618),
    "春熙路": (30.6578, 104.08),
    "武侯祠": (30.6458, 104.0485),
    "锦里": (30.6483, 104.0482),
}
POI_TYPES = {"sights": "110000|140100", "food": "050000", "hotel": "100000", "transport": "150000"}
LOOKUP_ERROR = (OSError, ValueError, TypeError, IndexError, KeyError, AttributeError)


def get(url, **params):
    request = Request(url + "?" + urlencode(params), headers={"User-Agent": "TripAgent/2.0"})
    return read_json(request, timeout=7)


def weather(trip):
    city = text(trip.get("destination"), 40, "目的地")
    start = parse_date(trip.get("start_date"))
    end = parse_date(trip.get("end_date"))
    if not 0 <= (end - start).days <= 9:
        raise ValueError("天气预报范围应为 1–10 天")
    result = {"source": "Open-Meteo", "status": "out_of_range", "days": {}}
    if (start - today()).days >= 16 or end < today():
        return result
    with _LOCK:
        timestamp, days = _CACHE.get(city, (0, None))
    if days is None or time.monotonic() - timestamp > 1800:
        try:
            hits = get(
                "https://geocoding-api.open-meteo.com/v1/search",
                name=city,
                count=1,
                language="zh",
                format="json",
            ).get("results")
            if not hits:
                return dict(result, status="location_not_found")
            data = get(
                "https://api.open-meteo.com/v1/forecast",
                latitude=hits[0]["latitude"],
                longitude=hits[0]["longitude"],
                timezone="auto",
                forecast_days=16,
                daily=",".join(DAILY.values()),
            )["daily"]
            days = unpack_daily(data)
            if not days:
                return dict(result, status="unavailable")
        except LOOKUP_ERROR:
            return dict(result, status="unavailable")
        with _LOCK:
            if len(_CACHE) >= 128:
                _CACHE.pop(next(iter(_CACHE)))
            _CACHE[city] = time.monotonic(), days
    selected = {k: v for k, v in days.items() if start.isoformat() <= k <= end.isoformat()}
    status = (
        "ok"
        if len(selected) == (end - start).days + 1
        else "partial"
        if selected
        else "out_of_range"
    )
    return dict(result, status=status, days=selected)


def function(name, description, **args):
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": list(args),
                "properties": {k: {"type": "string", "description": v} for k, v in args.items()},
            },
        },
    }


class CityTools:
    def __init__(self, city, report, enabled=True):
        key = secret("amap") if enabled else ""
        self.key, self.city, self.report = key if valid_amap_key(key) else "", city, report
        self.issue = "高德密钥格式异常，地点与时间需另行核实" if key and not self.key else ""
        self._lock = threading.Lock()
        self._cache = {}
        self._known = {}
        self._blocked = set()
        self.counts = {"search": 0, "walk": 0, "cache_hits": 0}
        self._lookups = set()

    def schemas(self, role):
        tools = []
        if self.key and role in POI_TYPES:
            tools.append(
                function(
                    "find_places",
                    "按当前专业在目的地查找地点，不返回价格库存。",
                    keyword="一个搜索关键词，最多40字",
                )
            )
        if self.key and role == "transport":
            tools.append(
                function(
                    "walk_between",
                    "估算目的地两处地点间的步行距离与时间。",
                    start="出发地点名称",
                    end="抵达地点名称",
                )
            )
        return tools

    def _fetch(self, kind, url, **params):
        # A per-run cache prevents repeated POI/route charges without retaining trip history.
        cache_key = (kind, tuple(sorted(params.items())))
        with self._lock:
            if cache_key in self._cache:
                self.counts["cache_hits"] += 1
                return self._cache[cache_key]
            if kind in self._blocked or self.counts[kind] >= {"search": 6, "walk": 2}[kind]:
                raise ValueError("本次高德查询额度已用完")
            self.counts[kind] += 1
            try:
                result = amap_get(kind, url, key=self.key, **params)
            except OSError:
                self._blocked.add(kind)
                self.issue = "高德服务未连接，相关地点信息待核实"
                raise
            if result.get("status", "1") != "1":
                self._blocked.add(kind)
                self.issue = {
                    "10001": "高德密钥认证失败（10001），请检查 Web 服务 Key",
                    "10003": "高德查询额度已用完",
                    "10009": "高德密钥与接口平台不匹配",
                }.get(result.get("infocode"), "高德服务未返回可用结果")
                raise ValueError("高德服务暂不可用")
            self._cache[cache_key] = result
            return result

    def _search(self, keyword, role=None):
        args = dict(
            keywords=text(keyword, 40, "关键词"),
            region=self.city,
            city_limit="true",
            page_size=4,
            show_fields="business",
        )
        if role:
            args["types"] = POI_TYPES[role]
        response = self._fetch("search", "https://restapi.amap.com/v5/place/text", **args)
        if response.get("status") != "1":
            raise ValueError("地点服务暂不可用")
        places = response["pois"][:4]
        for poi in places:
            if isinstance(poi, dict) and isinstance(poi.get("name"), str):
                with self._lock:
                    self._known[poi["name"]] = poi.get("business")
        return places

    def hours(self, place, date):
        """Only use exact matches. Today's opening hours are never projected to a future date."""
        if not self.key or not re.search(
            "馆|基地|乐园|公园|寺|景区|故居|动物园|遗址|宫|院|塔", place
        ):
            return None
        if (
            place not in self._known
            and place not in self._lookups
            and len(self._lookups) < 3
            and len(place) <= 40
        ):
            self._lookups.add(place)
            try:
                self._search(place)
            except LOOKUP_ERROR:
                return None
        business = self._known.get(place)
        if not isinstance(business, dict):
            return None
        current = date == today().isoformat()
        raw = business.get("opentime_today") if current else business.get("opentime_week")
        if isinstance(raw, str) and raw.strip() and raw.strip() not in ("[]", "暂无"):
            prefix = "今日营业时间" if current else "常规营业时间"
            return dict(
                source="高德地图", status="reference", hours=prefix + " " + raw.strip()[:180]
            )
        return None

    def call(self, role, name, args):
        if name not in {tool["function"]["name"] for tool in self.schemas(role)}:
            raise ValueError("该角色无权调用此工具")
        try:
            if name == "find_places":
                places = self._search(args["keyword"], role)
                result = {
                    "places": [
                        {k: str(p.get(k, ""))[:100] for k in ("name", "adname", "address")}
                        for p in places
                    ]
                }
            else:
                a, b = (self._search(args[key])[0] for key in ("start", "end"))
                walk = self._fetch(
                    "walk",
                    "https://restapi.amap.com/v5/direction/walking",
                    origin=a["location"],
                    destination=b["location"],
                    show_fields="cost",
                )
                path = walk["route"]["paths"][0]
                result = {
                    "from": a["name"],
                    "to": b["name"],
                    "meters": int(path["distance"]),
                    "seconds": int(path["cost"]["duration"]),
                }
            if name == "find_places" and not result["places"]:
                self.report(role, "warning", "高德地点没有匹配项，请核实")
                return {"status": "empty", "source": "高德地图", "places": []}
            self.report(
                role, "tool", "已查询高德地点" if name == "find_places" else "已查询高德步行路线"
            )
            return dict(result, source="高德地图")
        except LOOKUP_ERROR:
            self.report(role, "warning", "高德查询未完成，采用待核实建议")
            return {"status": "unavailable", "source": "高德地图"}


def route(data, gateway_factory):
    city = text(data.get("destination"), 40, "目的地")
    places = [text(a.get("place"), 90, "地点") for a in rows(data.get("activities"), 1, 6, "活动")]
    if city in ("成都", "成都市") and all(n in CHENGDU for n in places):
        coords = [CHENGDU[n] for n in places]
        source = "内置成都示例坐标"
    elif data.get("demo"):
        raise ValueError("该地点没有内置坐标，请点击活动旁的地图链接核对")
    else:
        result = gateway_factory().ask(
            "地图定位助手",
            '按顺序返回 WGS84 近似中心点 {"points":[{"lat":30.1,"lon":104.1}]}。无法确定则返回空列表。',
            {"city": city, "places": places},
        )
        try:
            coords = [
                (float(p["lat"]), float(p["lon"]))
                for p in rows(result.get("points"), len(places), len(places), "坐标")
            ]
            if not all(-85 <= lat <= 85 and -180 <= lon <= 180 for lat, lon in coords):
                raise ValueError
        except (ValueError, TypeError, KeyError, OverflowError):
            raise GatewayError("无法确认这些地点的坐标，请核对地点名称") from None
        source = "模型估算坐标"
    for (y, x), (lat, lon) in pairwise(coords):
        if math.hypot(lat - y, (lon - x) * math.cos(math.radians(lat))) * 111 > 100:
            raise ValueError("地点相距过远，请核对地点后重试")
    points = [dict(name=n, lat=y, lon=x) for n, (y, x) in zip(places, coords, strict=True)]
    result = dict(
        points=points,
        path=coords,
        source=source,
        kind="sequence",
        distance_km=None,
        duration_min=None,
    )
    if len(coords) > 1:
        pairs = ";".join(f"{x:.6f},{y:.6f}" for y, x in coords)
        try:
            route_data = get(
                "https://routing.openstreetmap.de/routed-foot/route/v1/driving/" + pairs,
                overview="simplified",
                geometries="geojson",
                steps="false",
            )
            road = route_data["routes"][0]
            path = [[lat, lon] for lon, lat in road["geometry"]["coordinates"]]
            snaps = route_data["waypoints"]
            if (
                route_data["code"] == "Ok"
                and len(snaps) == len(places)
                and all(p["distance"] < 1500 for p in snaps)
                and 2 <= len(path) <= 5000
                and 0 <= road["distance"] < 200000
            ):
                result.update(
                    path=path,
                    kind="walking",
                    distance_km=round(road["distance"] / 1000, 1),
                    duration_min=round(road["duration"] / 60),
                )
        except LOOKUP_ERROR:
            pass
    return result
