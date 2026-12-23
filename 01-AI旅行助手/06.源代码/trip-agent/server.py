"""Same-origin HTTP adapter for Trip Agent. Run locally with Python 3.10+."""

import json
import os
import threading
import time
from collections import deque
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    from trip.agents import Supervisor
except ModuleNotFoundError as exc:
    if exc.name == "langgraph":
        raise SystemExit(
            "当前 Python 环境缺少 LangGraph。请按 README 安装 requirements.txt 后运行启动脚本。"
        ) from None
    raise
from trip.demo import Demo, sample
from trip.gateway import Gateway, GatewayError, MODEL, REPO, ROOT, compact, secret
from trip.memory import Conflict, MemoryManager, Unavailable
from trip.tools import route, weather
from trip.weather import guidance

PLANNING = {"/api/trips/generate", "/api/trips/revise", "/api/demo/generate", "/api/demo/revise"}
MEMORY = {"/api/memory/" + op for op in ("profile", "update", "learn", "confirm", "clear", "undo")}
SLOTS = threading.BoundedSemaphore(2)
LOCK = threading.Lock()
RECENT = deque()


def gateway():
    return Gateway(secret())


def memory_for(token):
    default = Path.home() / ".trip-agent" / "memory.sqlite3"
    path = Path(os.getenv("TRIP_AGENT_MEMORY_DB") or default).expanduser().resolve()
    if path.is_relative_to(REPO) or path.suffix.lower() not in (".sqlite", ".sqlite3", ".db"):
        raise Unavailable("请把 TRIP_AGENT_MEMORY_DB 指向仓库外的 SQLite 数据库文件")
    return MemoryManager(path, token)


def run(path, data, emit=None, token=None):
    if path in MEMORY:
        return memory_for(token).manage(path.rsplit("/", 1)[1], data)
    if path == "/api/weather/forecast":
        forecast = weather(data)
        return dict(forecast, guidance=guidance(data, forecast))
    if path == "/api/map/day":
        return route(data, gateway)
    demo = path.startswith("/api/demo/")
    revise = path.endswith("/revise")
    if demo and not revise:
        data = sample()
    memory = memory_for(token) if not demo and token is not None else None
    supervisor = Supervisor(Demo() if demo else gateway(), emit, memory=memory)
    result = supervisor.run(data, revise)
    if demo and not revise:
        result["trip"] = data
    return result


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "web"), **kwargs)

    def log_message(self, *args):
        pass

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def reply(self, code, result):
        body = compact(result).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/health":
            self.reply(
                200,
                dict(
                    ready=bool(secret()),
                    provider="Modelflare",
                    model=MODEL,
                    amap=bool(secret("amap")),
                    architecture="supervisor",
                    workflow="langgraph",
                    weather="Open-Meteo",
                ),
            )
        elif self.path.startswith("/api/"):
            self.reply(404, {"error": "接口不存在"})
        else:
            super().do_GET()

    def packet(self, kind, value):
        self.wfile.write((compact({"type": kind, "data": value}) + "\n").encode())
        self.wfile.flush()

    def do_POST(self):
        if self.path not in PLANNING | MEMORY | {"/api/map/day", "/api/weather/forecast"}:
            return self.reply(404, {"error": "接口不存在"})
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if host.split(":")[0] not in ("localhost", "127.0.0.1") or (
            origin and origin != "http://" + host
        ):
            return self.reply(403, {"error": "仅接受本机同源请求"})
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {"error": "请发送 JSON"})
        size = self.headers.get("Content-Length", "")
        if not size.isdigit() or len(size) > 7 or not 0 < int(size) <= 200_000:
            return self.reply(413, {"error": "请求过大或为空"})
        try:
            data = json.loads(self.rfile.read(int(size)))
            if not isinstance(data, dict):
                raise ValueError
        except (ValueError, RecursionError):
            return self.reply(400, {"error": "无法读取请求内容"})
        heavy = self.path in PLANNING or self.path == "/api/map/day"
        if heavy:
            with LOCK:
                now = time.monotonic()
                while RECENT and RECENT[0] < now - 60:
                    RECENT.popleft()
                if len(RECENT) >= 15:
                    return self.reply(429, {"error": "请求过于频繁，请稍后再试"})
                if not SLOTS.acquire(blocking=False):
                    return self.reply(503, {"error": "正在处理其他行程，请稍后重试"})
                RECENT.append(now)
        try:
            self.process(data)
        except (BrokenPipeError, ConnectionError):
            pass
        finally:
            if heavy:
                SLOTS.release()

    def process(self, data):
        stream = self.path in PLANNING and "application/x-ndjson" in self.headers.get("Accept", "")
        if stream:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
            self.send_header("Connection", "close")
            self.end_headers()
        try:
            result = run(
                self.path,
                data,
                (lambda entry: self.packet("progress", entry)) if stream else None,
                self.headers.get("X-Trip-Profile"),
            )
        except Conflict as exc:
            code, message = 409, str(exc)
        except Unavailable as exc:
            code, message = 503, str(exc)
        except ValueError as exc:
            code, message = 400, str(exc)
        except GatewayError as exc:
            code, message = 502, str(exc)
        except ConnectionError:
            raise
        except Exception as exc:
            print("Trip Agent:", type(exc).__name__, flush=True)
            code, message = 500, "行程处理失败，请稍后再试"
        else:
            return self.packet("result", result) if stream else self.reply(200, result)
        return self.packet("error", message) if stream else self.reply(code, {"error": message})


if __name__ == "__main__":
    port = int(os.getenv("TRIP_AGENT_PORT", "8765"))
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as app:
        print(f"Trip Agent http://127.0.0.1:{port}/  {MODEL}", flush=True)
        try:
            app.serve_forever()
        except KeyboardInterrupt:
            pass
