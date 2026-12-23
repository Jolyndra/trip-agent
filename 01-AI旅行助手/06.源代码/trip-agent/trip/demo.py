"""A labelled, deterministic Chengdu example for exercising the UI without a key."""

import json
import re
from copy import deepcopy
from datetime import timedelta
from pathlib import Path

from .domain import clock, today


def sample():
    start = today() + timedelta(days=7)
    return dict(
        origin="上海",
        destination="成都",
        party_size=2,
        duration=3,
        budget=5000,
        start_date=start.isoformat(),
        end_date=(start + timedelta(days=2)).isoformat(),
        preferences="美食、博物馆、慢节奏",
        custom_requirements="优先公共交通",
    )


def change(state):
    instruction = state["revision"]["instruction"]
    updates = []
    originals = {day["day"]: day for day in state["current_days"]}
    for n in state["revision"]["allowed_days"]:
        day = deepcopy(originals[n])
        activities = day["activities"]
        if re.search("晚点|晚起|晚出发|轻松|不早起", instruction):
            first = activities[0]
            start = clock(first["time"])
            stop = clock(activities[1]["time"]) if len(activities) > 1 else 1440
            for meal in day["meals"]:
                if clock(meal["time"]) > start:
                    stop = min(stop, clock(meal["time"]))
            new_start = min(start + 60, stop - 30)
            if new_start > start:
                first["time"] = f"{new_start // 60:02d}:{new_start % 60:02d}"
                first["duration_minutes"] = min(first["duration_minutes"], stop - new_start)
                day["title"] = re.sub("早起打卡|清晨出发|早起出发", "悠闲游览", day["title"])
                first["description"] = (
                    "出发时间已推迟，游览约"
                    + str(first["duration_minutes"])
                    + "分钟，请重新核对开放时间和接驳。"
                )
        if re.search("少走|减少步行|减少活动|轻松|少安排", instruction) and len(activities) > 1:
            activities.pop()
        if re.search("省钱|降低预算|便宜|减少预算", instruction):
            day["transport_cost"] = round(day["transport_cost"] * 0.7)
            day["transport_plan"] = "改乘公交或地铁，优先使用公共交通"
        if "博物馆" in instruction and not any("博物馆" in a["place"] for a in activities):
            activities[0].update(
                place=state["trip"]["destination"].removesuffix("市") + "博物馆",
                category="博物馆",
                description="参观展览，需核对预约与开放时间",
                cost=0,
            )
        if day != originals[n]:
            updates.append(day)
    if not updates:
        raise ValueError("示例可尝试晚点出发、减少步行、降低预算或增加博物馆")
    return dict(updates=updates, summary="按示例规则调整指定日期，确认后保存")


class Demo:
    """Return example contributions by role. Never make a paid model call."""

    model, calls = "demo", 0

    def __init__(self):
        self.days = json.loads(Path(__file__).with_name("chengdu.json").read_text(encoding="utf-8"))

    def ask(self, role, task, state, *args):
        if role == "需求分析":
            if "revision" in state:
                return dict(brief="保留锁定日，按本地规则试改行程", specialists=[])
            return dict(
                brief="两人上海出发，三天两晚，偏好美食与博物馆",
                specialists=["sights", "food", "hotel", "transport"],
            )
        if role == "行程规划":
            return (
                change(state)
                if "revision" in state
                else dict(days=self.days, summary="两人三天，茶馆、熊猫与成都街巷")
            )
        if role == "行程审查":
            return {"ok": True, "note": "示例仅执行程序校验，未调用在线模型"}
        advice = {
            "景点": "人民公园、熊猫基地、成都博物馆和武侯祠",
            "美食": "市区面馆、川菜与火锅，按两人合计估算",
            "住宿": "春熙路附近经济型酒店，两晚",
            "交通": "预留往返交通，市内优先乘地铁和公交",
        }
        return {"advice": advice[role]}
