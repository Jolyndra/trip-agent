"""Normalize AMap data at the service boundary. A POI is not a booking or a quote."""

from __future__ import annotations

import math
import re
from datetime import date
from decimal import Decimal, InvalidOperation


def coord(value):
    """Canonical GCJ-02 longitude,latitude. Never mix these with the manual WGS84 records."""
    if not isinstance(value, str) or len(value) > 42:
        return None
    try:
        x, y = map(float, value.split(","))
    except ValueError:
        return None
    if 70 <= x <= 140 and 0 < y < 56:
        return f"{x:.6f},{y:.6f}"
    return None


def distance(a, b):
    """Approximate straight-line distance in metres, only used to rank candidates."""
    x, y = map(float, a.split(","))
    xx, yy = map(float, b.split(","))
    return round(math.hypot((x - xx) * math.cos(math.radians((y + yy) / 2)), y - yy) * 111195)


def amount(value, maximum=100000):
    try:
        n = Decimal(str(value))
        if n.is_finite() and 0 < n <= maximum and n == n.quantize(Decimal("0.01")):
            return int(n) if int(n) == n else float(n)
    except (InvalidOperation, ValueError):
        pass
    return None


def short(value, limit=100):
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def in_city(row, city):
    city = city.removesuffix("市")
    return any(
        isinstance(row.get(k), str) and row[k].removesuffix("市") == city
        for k in ("cityname", "adname")
    )


def poi(row, city, role, checked_at):
    if not isinstance(row, dict) or not in_city(row, city):
        return None
    ident = short(row.get("id"))
    name = short(row.get("name"))
    location = coord(row.get("location"))
    category = short(row.get("typecode"))
    prefix = {"food": "05", "hotel": "10"}.get(role)
    if (
        not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", ident)
        or not 1 <= len(name) <= 90
        or not location
        or (prefix and not category.startswith(prefix))
    ):
        return None
    info = row.get("business") or {}
    if not isinstance(info, dict):
        info = {}
    navi = row.get("navi")
    entrance = coord(navi.get("entr_location")) if isinstance(navi, dict) else None
    result = dict(
        id=ident,
        name=name,
        location=location,
        role=role,
        city=city.removesuffix("市"),
        address=short(row.get("address"), 140),
        district=short(row.get("adname"), 32),
        rating=amount(info.get("rating"), 5),
        checked_at=checked_at,
    )
    if entrance and distance(location, entrance) < 500:
        result["entrance"] = entrance
    if role == "food":
        result.update(
            per_person=amount(info.get("cost"), 5000),
            hours=short(info.get("opentime_week"), 180),
            cuisine=short(info.get("keytag") or info.get("rectag"), 32),
            tag=" ".join(short(info.get(key), 80) for key in ("rectag", "keytag", "tag")),
        )
    return result


def entrance(record):
    return record.get("entrance") or record["location"]


def hours_at(hours, on, start, length=60):
    """True/False only when a regular weekly schedule can actually be interpreted."""
    if not hours:
        return None
    days = "一二三四五六日"
    weekday = date.fromisoformat(on).weekday()
    results = []
    for part in re.split(r"[;；]", hours.replace("周天", "周日").replace("星期", "周")):
        if re.search(
            r"除外|节假日|暂停|特殊|法定|\d{4}-\d{2}-\d{2}|\d{2}-\d{2}至\d{2}-\d{2}", part
        ):
            return None
        if "周末" in part and weekday < 5:
            continue
        if "工作日" in part and weekday >= 5:
            continue
        interval = re.search(r"周([一二三四五六日])\s*[至到~-]\s*周?([一二三四五六日])", part)
        if interval:
            a, b = (days.index(x) for x in interval.groups())
            if (weekday - a) % 7 > (b - a) % 7:
                continue
        elif "周" in part and "周末" not in part and ("周" + days[weekday]) not in part:
            continue
        if re.search("闭店|休息|全天关闭|不营业", part):
            results.append(False)
            continue
        if "24小时" in part or "全天营业" in part:
            return True
        for a, b, c, d in re.findall(r"(\d\d?):(\d\d)\s*[-~至–]\s*(\d\d?):(\d\d)", part):
            if (
                int(a) > 23
                or int(c) > 24
                or int(b) > 59
                or int(d) > 59
                or (int(c) == 24 and int(d) != 0)
            ):
                return None
            opening = int(a) * 60 + int(b)
            close = int(c) * 60 + int(d)
            if close < opening:
                close += 1440
            results.append(opening <= start and start + length <= close)
    return any(results) if results else None
