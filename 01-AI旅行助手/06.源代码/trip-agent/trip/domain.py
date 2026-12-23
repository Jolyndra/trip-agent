"""Validation and merge rules. Model suggestions are always treated as untrusted."""

import re
from datetime import date, datetime, timedelta, timezone

SHANGHAI = timezone(timedelta(hours=8))


def today():
    return datetime.now(SHANGHAI).date()


def text(value, limit, name, optional=False):
    if not isinstance(value, str) or len(value) > limit or (not optional and not value.strip()):
        raise ValueError(f"{name}应为{'0' if optional else '1'}–{limit}个字符")
    return value.strip()


def number(value, low, high, name):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{name}应为 {low}–{high} 的整数")
    return value


def rows(value, low, high, name):
    if (
        not isinstance(value, list)
        or not low <= len(value) <= high
        or any(not isinstance(item, dict) for item in value)
    ):
        raise ValueError(f"{name}应包含 {low}–{high} 项")
    return value


def parse_date(value):
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() == value:
            return parsed
    except (ValueError, TypeError):
        pass
    raise ValueError("日期应为 YYYY-MM-DD")


def read_trip(data, *, existing=False):
    if not isinstance(data, dict):
        raise ValueError("行程格式不正确")
    start = parse_date(data.get("start_date"))
    duration = number(data.get("duration"), 1, 10, "旅行天数")
    if not existing and not today() <= start <= today() + timedelta(days=365):
        raise ValueError("出发日期应在今天至一年内")
    if start.year < 1900 or start.year > 9998:
        raise ValueError("出发年份超出范围")
    end = start + timedelta(days=duration - 1)
    if (not existing or "end_date" in data) and parse_date(data.get("end_date")) != end:
        raise ValueError("日期范围与旅行天数不一致")
    return dict(
        origin=text(data.get("origin"), 40, "出发地"),
        destination=text(data.get("destination"), 40, "目的地"),
        start_date=start.isoformat(),
        end_date=end.isoformat(),
        duration=duration,
        party_size=number(data.get("party_size"), 1, 12, "出行人数"),
        budget=number(data.get("budget"), 100, 100000, "预算"),
        preferences=text(data.get("preferences", ""), 200, "偏好", True),
        custom_requirements=text(data.get("custom_requirements", ""), 300, "自定义要求", True),
    )


def scope(data, trip):
    """Resolve explicit locks and targets before asking any agent."""
    count = trip["duration"]
    start = parse_date(trip["start_date"])
    instruction = text(data.get("instruction"), 300, "修改要求")
    locks = data.get("protected_days", [])
    if (
        not isinstance(locks, list)
        or len(locks) > count
        or type(data.get("keep_cost", False)) is not bool
    ):
        raise ValueError("保护条件格式错误")
    locked = {number(n, 1, count, "保护日期") for n in locks}
    targets = set()
    for part in re.split(r"[，,。；;！\n]|但是|然后", instruction):
        # "第二天晚出发且费用保持不变" limits cost, not edits to the day.
        part = re.sub(r"(?:花费|费用|成本|预算|总价)(?:保持)?不变", "", part)
        found = set()
        for raw in re.findall(r"第\s*(\d+|[一二三四五六七八九十])\s*天", part):
            n = int(raw) if raw.isdigit() else "零一二三四五六七八九十".index(raw)
            found.add(number(n, 1, count, "指定日期"))
        for token in re.findall(r"\d{4}-\d{2}-\d{2}|(?<!\d)\d{1,2}月\d{1,2}日", part):
            for i in range(count):
                day = start + timedelta(days=i)
                if token == day.isoformat() or re.fullmatch(rf"0?{day.month}月0?{day.day}日", token):
                    found.add(i + 1)
                    break
            else:
                raise ValueError("指定日期不在行程中")
        if re.search(r"保留|不变|不要改|别改|不修改|不动|锁定", part):
            locked.update(found)
        else:
            targets.update(found)
    allowed = (targets or set(range(1, count + 1))) - locked
    if not allowed:
        raise ValueError("目标日期已被保护，请先解除保护")
    keep = data.get("keep_cost", False) or bool(
        re.search(
            r"(?:花费|费用|成本|预算|总价)(?:(?:不|不能|不得|不要)增加|(?:保持)?不变)|不增加(?:花费|费用|成本|预算)",
            instruction,
        )
    )
    history = rows(data.get("conversation", []), 0, 12, "对话记录")
    memory = [
        {
            "role": "user" if item.get("role") == "user" else "agent",
            "text": text(item.get("text"), 500, "对话内容"),
        }
        for item in history[-6:]
    ]
    return dict(
        instruction=instruction,
        allowed_days=sorted(allowed),
        protected_days=sorted(locked),
        keep_cost=keep,
        conversation=memory,
    )


def clock(value):
    if not isinstance(value, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
        raise ValueError("时间应为 HH:MM")
    return int(value[:2]) * 60 + int(value[-2:])


def clean_day(raw, n, count):
    if not isinstance(raw, dict):
        raise ValueError("每日行程格式错误")
    number(raw.get("day"), n, n, "日期编号")
    label = f"第{n}天"

    def cost(item):
        return number(item.get("cost"), 0, 100000, label + "费用")

    def fields(item, *names):
        return {
            key: text(item.get(key), 240 if key == "description" else 90, label + key) for key in names
        }

    activities = []
    for item in rows(raw.get("activities"), 1, 6, label + "活动"):
        activities.append(
            dict(
                **fields(item, "time", "place", "description", "category"),
                cost=cost(item),
                duration_minutes=number(item.get("duration_minutes"), 30, 240, label + "活动时长"),
            )
        )
    activities.sort(key=lambda a: clock(a["time"]))
    finish = 0
    for item in activities:
        at = clock(item["time"])
        if at < finish:
            raise ValueError(label + "活动时间冲突")
        finish = at + item["duration_minutes"]
        if finish > 1440:
            raise ValueError(label + "活动超过当日结束时间")
    if len({a["place"] for a in activities}) != len(activities):
        raise ValueError(label + "活动地点重复")

    meals = []
    for item in rows(raw.get("meals"), 1, 3, label + "餐饮"):
        clock(item.get("time"))
        meals.append(dict(**fields(item, "meal_type", "time", "place", "description"), cost=cost(item)))
    if len({m["meal_type"] for m in meals}) != len(meals):
        raise ValueError(label + "餐别重复")
    stay = raw.get("lodging")
    if n < count:
        if not isinstance(stay, dict):
            raise ValueError(label + "缺少过夜住宿")
        stay = dict(**fields(stay, "name", "area", "description"), cost=cost(stay))
    elif stay is not None:
        raise ValueError("返程日不应安排住宿")
    legs = []
    for item in rows(raw.get("travel_legs"), 0, 2, label + "往返交通"):
        legs.append(
            dict(
                **fields(item, "phase", "mode", "from", "to", "description"),
                cost=cost(item),
                duration_minutes=number(item.get("duration_minutes"), 1, 3000, label + "交通时长"),
            )
        )
    day = dict(
        day=n,
        title=text(raw.get("title"), 90, "每日标题"),
        activities=activities,
        meals=meals,
        lodging=stay,
        travel_legs=legs,
        transport_plan=text(raw.get("transport_plan"), 240, "交通计划"),
        transport_cost=number(raw.get("transport_cost"), 0, 100000, label + "市内交通"),
    )
    if raw.get("weather_backup"):
        day["weather_backup"] = text(raw["weather_backup"], 240, label + "天气备选")
    return day


def normalize(days, count):
    return [clean_day(item, i, count) for i, item in enumerate(rows(days, count, count, "行程天数"), 1)]


def total(days):
    return sum(
        d["transport_cost"]
        + (d["lodging"] or {}).get("cost", 0)
        + sum(a["cost"] for k in ("activities", "meals", "travel_legs") for a in d[k])
        for d in days
    )


def review(draft, state):
    trip = state["trip"]
    count = trip["duration"]
    old = state.get("current_days")
    limits = state.get("revision", {})
    if old:
        days = old.copy()
        seen = set()
        for change in rows(draft.get("updates"), 1, count, "修改日期"):
            n = number(change.get("day"), 1, count, "指定日期")
            if n in seen or n not in limits["allowed_days"]:
                raise ValueError("出现重复、未指定或受保护日期")
            days[n - 1] = clean_day(change, n, count)
            seen.add(n)
        changed = [i for i in sorted(seen) if days[i - 1] != old[i - 1]]
        if not changed:
            raise ValueError("修改前后内容没有变化")
    else:
        days = normalize(draft.get("days"), count)
        changed = list(range(1, count + 1))
    origin, destination = trip["origin"], trip["destination"]
    required = (
        []
        if origin == destination
        else [(1, "去程", origin, destination), (count, "返程", destination, origin)]
    )
    actual = [
        (day["day"], leg["phase"], leg["from"], leg["to"]) for day in days for leg in day["travel_legs"]
    ]
    if sorted(actual) != sorted(required):
        raise ValueError("跨城行程首日去程、末日返程各一段，起止城市与输入完全一致；同城留空")
    price = total(days)
    if price > trip["budget"]:
        raise ValueError(f"全员估算 {price} 元超过预算 {trip['budget']} 元")
    if limits.get("keep_cost") and price > total(old):
        raise ValueError(f"全程费用不能增加，原估算 {total(old)} 元，现估算 {price} 元")
    return dict(
        days=days,
        changed_days=changed,
        summary=text(draft.get("summary"), 350, "规划说明"),
        checks=dict(
            estimated_cost=price,
            budget=trip["budget"],
            within_budget=True,
            previous_estimated_cost=total(old) if old else None,
            cost_not_increased=not old or price <= total(old),
            protected_days=limits.get("protected_days", []),
            protected_days_unchanged=True,
        ),
    )
