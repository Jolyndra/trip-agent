"""The compiled LangGraph is shared. Runtime.context is one Supervisor per HTTP request."""

from operator import or_
from typing import Annotated

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime
from typing_extensions import TypedDict

from . import domain, weather
from .gateway import GatewayError


class PlanningState(TypedDict, total=False):
    trip: dict
    current_days: list
    previous_total: int
    revision: dict
    brief: str
    roles: list[str]
    weather: dict
    weather_guide: dict
    outdoor_places: dict[int, list[str]]
    indoor_priority_dates: list[str]
    advice: Annotated[dict, or_]
    attempt: int
    draft: dict | None
    proposal: dict
    issue: str
    feedback: dict
    result: dict


def select(state, *keys):
    """Keep graph bookkeeping, unrelated requests and past rejected drafts out of role inputs."""
    return {k: state[k] for k in keys if k in state}


TRIP = ("trip", "revision", "current_days", "previous_total")
BRIEF = (*TRIP, "brief", "weather_guide", "indoor_priority_dates")


def prepare(state: PlanningState, runtime: Runtime):
    runtime.context.prepare(state)
    return {}


def needs(state: PlanningState, runtime: Runtime):
    brief, roles = runtime.context.analyze(select(state, *TRIP))
    return {"brief": brief, "roles": roles}


def weather_analysis(state: PlanningState, runtime: Runtime):
    team = runtime.context
    team.report("weather", "active", "查询目的地逐日预报")
    try:
        forecast = team.forecast(state["trip"])
    except OSError:
        forecast = {"status": "unavailable", "days": {}}
    guide = weather.guidance(state["trip"], forecast)
    incomplete = any(info["level"] == "unknown" for info in guide.values())
    team.report("weather", "warning" if incomplete else "done", weather.summary(guide))
    return {
        "weather": forecast,
        "weather_guide": guide,
        "indoor_priority_dates": [date for date, info in guide.items() if info["indoor"]],
    }


def dispatch(state: PlanningState, runtime: Runtime):
    runtime.context.announce(state["roles"])
    return {}


def specialist(role):
    def consult(state: PlanningState, runtime: Runtime):
        advice = runtime.context.consult(role, select(state, *BRIEF, "weather"))
        return {"advice": {role: advice}}

    return consult


def compose(state: PlanningState, runtime: Runtime):
    attempt = state.get("attempt", 0) + 1
    context = select(state, *BRIEF, "weather", "feedback")
    context["advice"] = {role: state["advice"][role] for role in state["roles"]}
    try:
        draft = runtime.context.draft(context)
        return {"draft": draft, "attempt": attempt, "issue": ""}
    except ValueError as exc:
        return {"draft": None, "attempt": attempt, "issue": str(exc)[:450]}


def rules(state: PlanningState, runtime: Runtime):
    team = runtime.context
    try:
        proposal = domain.review(state["draft"], state)
        team.report(
            "rules",
            "done",
            f"日期、活动和预算检查通过，全员估算 {proposal['checks']['estimated_cost']} 元",
        )
        return {"proposal": proposal}
    except ValueError as exc:
        return {"issue": str(exc)[:450]}


def weather_review(state: PlanningState, runtime: Runtime):
    team = runtime.context
    proposal = state["proposal"]
    places = weather.outdoor_places(proposal["days"])
    try:
        exposed = weather.review(proposal, state, places, demo=team.model.model == "demo")
    except ValueError as exc:
        return {"issue": str(exc)[:450]}
    if exposed:
        affected = "、".join(f"第{item['day']}天" for item in exposed)
        team.report("weather", "warning", f"{affected}有受天气影响的露天项目，请核对备选方案")
    return {
        "proposal": dict(proposal, checks=dict(proposal["checks"], weather_exposure=exposed)),
        "outdoor_places": places,
    }


def audit(state: PlanningState, runtime: Runtime):
    context = select(state, "trip", "revision", "current_days", "weather", "weather_guide", "proposal")
    try:
        runtime.context.audit(context)
        return {}
    except ValueError as exc:
        return {"issue": str(exc)[:450]}


def repair(state: PlanningState, runtime: Runtime):
    issue = state["issue"]
    runtime.context.report("supervisor", "warning", "需要修正 · " + issue)
    if state["attempt"] >= 2:
        raise GatewayError("两次规划均未通过审查：" + issue)
    return {"feedback": {"issue": issue, "previous_draft": state["draft"]}}


def finish(state: PlanningState, runtime: Runtime):
    result = runtime.context.finish(state)
    return {"result": result}


def build_workflow(supervisor_type, specialists):
    graph = StateGraph(PlanningState, context_schema=supervisor_type)
    for node in (
        prepare,
        needs,
        weather_analysis,
        dispatch,
        compose,
        rules,
        weather_review,
        audit,
        repair,
        finish,
    ):
        graph.add_node(node)
    graph.add_edge(START, "prepare")
    graph.add_edge("prepare", "needs")
    graph.add_edge("prepare", "weather_analysis")
    graph.add_edge(["needs", "weather_analysis"], "dispatch")

    # All selected roles finish in the same superstep. Their keyed updates merge
    # before compose runs once. A simple revision can skip every specialist.
    for role in specialists:
        graph.add_node(role, specialist(role))
        graph.add_edge(role, "compose")
    graph.add_conditional_edges(
        "dispatch", lambda s: s["roles"] or ["compose"], [*specialists, "compose"]
    )

    for source, target in (
        ("compose", "rules"),
        ("rules", "weather_review"),
        ("weather_review", "audit"),
        ("audit", "finish"),
    ):
        graph.add_conditional_edges(
            source, lambda s: "error" if s["issue"] else "ok", {"error": "repair", "ok": target}
        )
    graph.add_edge("repair", "compose")
    graph.add_edge("finish", END)
    return graph.compile(name="trip_planner")
