"""Role definitions, shared-memory contracts and bounded supervision."""

from datetime import timedelta
from threading import Lock
from time import monotonic

from . import domain, tools
from .gateway import GatewayError, BadAnswer
from .memory import Conflict, Unavailable
from .workflow import build_workflow

NAMES = {
    "supervisor": "主控",
    "memory": "旅行记忆",
    "needs": "需求分析",
    "sights": "景点",
    "food": "美食",
    "hotel": "住宿",
    "transport": "交通",
    "weather": "天气分析",
    "planner": "行程规划",
    "rules": "规则校验",
    "reviewer": "行程审查",
}
SPECIALISTS = {
    "sights": "按天推荐相邻景点、建议停留时长、按 weather_guide 提供具体室内备选地点和全员费用。",
    "food": "按行程区域推荐餐食、餐馆或街区，恶劣天气优先室内餐厅并减少露天排队，考虑饮食禁忌和全员费用。",
    "hotel": "逐晚建议适合人数的房间数、住宿区域、酒店类型和全员每晚费用。雨雪天优先便于换乘、少走露天路段的区域。房源待核实。",
    "transport": "建议往返方式、全员费用、时长和市内衔接。结合天气减少受影响的步行、骑行与水上路段，考虑同城、抵离时间和用户步行能力。",
}
NEEDS = """提取需求并决定需要哪些专业同事。只提出分工，不改变预算、天数或保护条件。
生成时覆盖景点、美食、住宿（有过夜）、交通。修改时只选需要的专业，纯时间移动可选空数组。
返回 {"brief":"一句话说明本次重点","specialists":["sights","food","hotel","transport"]}。"""
PLAN = """汇总各专业建议、天气和当前行程，写一份可执行的行程。用户本轮明确指令优先于历史偏好。
依据 weather_guide 逐日规划。unknown 表示未知，不推测天气。高温避开正午，雨雪、大风优先室内，交通留出余量。
受天气影响的日程请在该日附加 weather_backup 字符串，写出具体可替换的室内场所、替换哪一项和费用差异。
备选不重复计费。alert 日若保留露天活动必须给出室内备选。修改时保留未涉及的备选，不动锁定日。预留通勤时间，活动不重叠，餐饮与活动分开。
全程费用不得超过预算，所有费用均为全员整数估算，不能重复计费。每天1–6个活动，每项30–240分钟，1–3餐。
除最后一天外每天有住宿，最后一天 lodging 为 null。跨城首日去程与末日返程各一段，
from、to 必须用输入的城市原文，其他日期及同城 travel_legs=[]。时间用24小时 HH:MM。
单日完整结构如下
{"day":1,"title":"城市初见","transport_cost":40,"transport_plan":"地铁",
"activities":[{"time":"14:00","place":"地点","description":"介绍","category":"景点","cost":0,"duration_minutes":90}],
"meals":[{"time":"12:00","meal_type":"午餐","place":"地点","description":"介绍","cost":60}],
"lodging":{"area":"片区","name":"酒店类型","description":"建议","cost":300},
"travel_legs":[{"phase":"去程","mode":"高铁","from":"出发地","to":"目的地","description":"建议","cost":300,"duration_minutes":120}]}
新建时按顺序完整输出 {"summary":"简要说明","days":[全部单日对象]}，day从1连续编号。
修改时仅输出 {"summary":"简要说明","updates":[改变的单日完整对象]}。只改 revision.allowed_days 内必要日期，
保持未涉及的内容，keep_cost 为真时不增加全程总费用。feedback 为上轮问题，修正后再次按上述格式输出。"""
AUDIT = """独立审查合并后的完整计划。核对硬性要求、预算、旅行节奏、交通衔接和天气冲突。
逐日对照 weather_guide 和 proposal.checks.weather_exposure，核对受影响的露天项目是否有可行的室内替代及时间余量。
只检查可修改的部分，天气未知时不要猜测。仅对明确违反用户要求或明显不可执行的方案要求返工。缺乏实时库存、价格、天气均不作为拒绝理由。
若有修改要求，重点核对本次更改是否满足，勿要求修改锁定日。
输出 {"ok":true,"note":"一句话说明通过结果或明确给出修正意见"}。"""


class Supervisor:
    """One instance per request. A fresh context is sent to each model role."""

    def __init__(self, model, emit=None, forecast=None, memory=None):
        self.model = model
        self.memory = memory
        self.recall = None
        self.emit = emit
        self.forecast = forecast or tools.weather
        self.trace = []
        self.lock = Lock()

    def report(self, role, status, message):
        entry = dict(agent=role, name=NAMES[role], status=status, message=message)
        with self.lock:
            self.trace.append(entry)
            if self.emit:
                self.emit(entry)

    def ask(self, role, task, state, *args):
        hints = self.recall.context(role) if self.recall else {}
        if hints:
            task += (
                "\nuser_profile 是过去的旅行偏好，仅作默认参考。优先遵循本次要求、预算、日期保护和当前行程。"
                "不要根据历史偏好扩大修改范围，不要在摘要中复述画像。"
            )
            state = dict(state, user_profile=hints)
        return self.model.ask(NAMES[role], task, state, *args)

    def analyze(self, state):
        self.report("needs", "active", "识别出行需求和修改范围")
        result = self.ask("needs", NEEDS, state)
        brief = domain.text(result.get("brief"), 300, "需求摘要")
        roles = result.get("specialists")
        if not isinstance(roles, list) or not all(isinstance(k, str) and k in SPECIALISTS for k in roles):
            raise BadAnswer("专业分工格式错误")
        selected = set(roles) if "revision" in state else set(SPECIALISTS)
        if state["trip"]["duration"] == 1:
            selected.discard("hotel")
        self.report("needs", "done", brief)
        return brief, [k for k in SPECIALISTS if k in selected]

    def consult(self, role, state):
        city = self.city
        self.report(role, "active", "整理专业建议")
        task = (
            SPECIALISTS[role]
            + """如有合适的工具，可调用最多两次，地点搜索只发送公开地名或类别。
请勿编造搜索结果。用不超过600字的中文给规划师建议，输出 {"advice":"..."}。"""
        )
        schemas = city.schemas(role)
        if role in ("sights", "transport"):
            schemas.append(
                tools.function(
                    "day_weather", "按行程天数查询该日目的地详细预报。", day="从1开始的日期编号，例如 2"
                )
            )

        def execute(name, args):
            if name == "day_weather":
                try:
                    n = int(args["day"])
                    if not 1 <= n <= state["trip"]["duration"]:
                        raise ValueError
                    date = domain.parse_date(state["trip"]["start_date"]) + timedelta(days=n - 1)
                    self.report(role, "tool", f"核对第 {n} 天预报")
                    return {
                        "date": date.isoformat(),
                        "forecast": state["weather"]["days"].get(date.isoformat()),
                    }
                except (ValueError, KeyError, TypeError):
                    return {"error": "日期编号无效"}
            return city.call(role, name, args)

        request = {k: v for k, v in state.items() if k != "weather"}
        try:
            result = self.ask(role, task, request, schemas, execute)
            advice = domain.text(result.get("advice"), 1600, "专业建议")
        except ValueError as exc:
            raise BadAnswer(NAMES[role] + "建议格式不符合要求") from exc
        self.report(role, "done", advice[:90])
        return advice

    def prepare(self, state):
        trip = state["trip"]
        revise = "revision" in state
        self.report("supervisor", "active", "正在准备局部修改" if revise else "开始规划全程")
        if self.memory:
            self.recall = self.memory.recall(trip, state["revision"]["instruction"] if revise else "")
            self.report("memory", "done", f"本次参考 {len(self.recall.hints)} 条历史偏好")
        self.city = tools.CityTools(trip["destination"], self.report)

    def announce(self, roles):
        self.report(
            "supervisor",
            "done",
            "分派给" + "、".join(NAMES[r] for r in roles) if roles else "直接调整现有日程",
        )

    def draft(self, context):
        self.report(
            "planner",
            "active",
            "根据审查意见重新安排" if "feedback" in context else "合并专业建议和天气安排",
        )
        return self.ask("planner", PLAN, context)

    def audit(self, context):
        self.report("reviewer", "active", "独立复核出行要求、时间和天气衔接")
        audit = self.ask("reviewer", AUDIT, context)
        note = domain.text(audit.get("note"), 450, "审查意见")
        if audit.get("ok") is not True:
            raise BadAnswer(note)
        self.report("reviewer", "done", note)

    def finish(self, state):
        revise = "revision" in state
        result = state["proposal"].copy()
        if self.recall and self.recall.candidates:
            count = len(self.recall.candidates)
            if revise:
                # The browser will commit only after the user accepts this proposal.
                result["memory_preview"] = self.recall.preview()
                self.report("memory", "done", f"识别到 {count} 条长期偏好，等待确认")
            else:
                try:
                    self.memory.commit_generation(self.recall)
                    self.report("memory", "done", f"已保存 {count} 条长期偏好")
                except (Conflict, Unavailable) as exc:
                    result["memory_warning"] = str(exc)
                    self.report("memory", "warning", str(exc))
        self.report("supervisor", "done", "修改建议待确认" if revise else "行程已通过审查")
        return dict(
            result,
            model=self.model.model,
            calls=self.model.calls,
            elapsed_s=round(monotonic() - self.started, 3),
            usage=self.model.usage if isinstance(getattr(self.model, "usage", None), dict) else {},
            trace=self.trace,
            weather=state["weather"],
            weather_guide=state["weather_guide"],
            outdoor_places=state["outdoor_places"],
        )

    def run(self, data, revise=False):
        self.started = monotonic()
        trip_data = data.get("trip") if revise else data
        trip = domain.read_trip(trip_data, existing=revise)
        state = {"trip": trip}
        if revise:
            state["current_days"] = domain.normalize(trip_data.get("days"), trip["duration"])
            state["revision"] = domain.scope(data, trip)
            state["previous_total"] = domain.total(state["current_days"])
        try:
            return WORKFLOW.invoke(
                state, context=self, config={"max_concurrency": 4, "recursion_limit": 20}
            )["result"]
        except BadAnswer as exc:
            raise GatewayError("模型输出异常，请重试：" + str(exc)) from None


WORKFLOW = build_workflow(Supervisor, SPECIALISTS)
