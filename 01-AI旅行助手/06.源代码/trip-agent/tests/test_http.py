"""Run requests against the same handlers used by the browser. No vendor access."""

import json
import os
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import server
from trip.demo import Demo, sample


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.thread = threading.Thread(target=cls.app.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.app.shutdown()
        cls.app.server_close()
        cls.thread.join()

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name) / "memory.sqlite3"
        env = patch.dict(os.environ, TRIP_AGENT_MEMORY_DB=str(self.db))
        env.start()
        self.addCleanup(env.stop)
        with server.LOCK:
            server.RECENT.clear()
        for target, options in [
            ("server.secret", {"return_value": ""}),
            ("trip.tools.secret", {"return_value": ""}),
            ("trip.tools.get", {"side_effect": OSError}),
        ]:
            stub = patch(target, **options)
            stub.start()
            self.addCleanup(stub.stop)

    def call(self, method, path, payload=None, **headers):
        connection = HTTPConnection(*self.app.server_address, timeout=4)
        try:
            connection.request(
                method,
                path,
                body=json.dumps(payload) if payload is not None else None,
                headers={"Content-Type": "application/json", **headers},
            )
            response = connection.getresponse()
            return response.status, response.read().decode()
        finally:
            connection.close()

    def test_health_and_missing_key(self):
        code, result = self.call("GET", "/api/health")
        self.assertEqual(code, 200)
        self.assertFalse(json.loads(result)["ready"])
        self.assertEqual(json.loads(result)["workflow"], "langgraph")
        code, result = self.call("POST", "/api/trips/generate", {})
        self.assertEqual(code, 502)
        self.assertIn("密钥", result)

    def test_demo_then_streamed_proposal(self):
        code, result = self.call("POST", "/api/demo/generate", {})
        self.assertEqual(code, 200)
        data = json.loads(result)
        self.assertIn("人民公园", data["outdoor_places"]["1"])
        self.assertEqual(len(data["weather_guide"]), 3)
        proposal = {
            "trip": data["trip"] | {"days": data["days"]},
            "instruction": "第二天晚点出发",
            "protected_days": [1],
            "keep_cost": True,
        }
        code, result = self.call("POST", "/api/demo/revise", proposal, Accept="application/x-ndjson")
        packets = [json.loads(line) for line in result.splitlines()]
        self.assertEqual(packets[0]["type"], "progress")
        self.assertEqual(packets[-1]["type"], "result")
        final = packets[-1]["data"]
        self.assertEqual(final["changed_days"], [2])
        self.assertEqual(final["days"][0], data["days"][0])
        self.assertEqual(final["days"][1]["activities"][0]["time"], "10:00")
        self.assertEqual(final["checks"]["estimated_cost"], 4200)

    def test_streamed_error_is_terminal(self):
        _, result = self.call("POST", "/api/trips/generate", {}, Accept="application/x-ndjson")
        self.assertEqual(json.loads(result)["type"], "error")

    def test_origin_and_static_root(self):
        self.assertEqual(
            self.call("POST", "/api/demo/generate", {}, Origin="https://example.test")[0], 403
        )
        self.assertEqual(self.call("GET", "/server.py")[0], 404)
        self.assertEqual(self.call("GET", "/")[0], 200)
        self.assertEqual(self.call("POST", "/api/demo/generate", [1])[0], 400)

    def test_demo_map_never_uses_model(self):
        with patch("server.gateway", side_effect=AssertionError):
            status, _ = self.call(
                "POST",
                "/api/map/day",
                {"destination": "成都", "demo": True, "activities": [{"place": "临时地点"}]},
            )
            self.assertEqual(status, 400)

    def test_memory_opt_in_and_isolation(self):
        url = "/api/memory/profile"
        headers = {"X-Trip-Profile": "1" * 32}
        self.assertEqual(self.call("POST", url, {})[0], 400)
        self.assertEqual(self.call("POST", url, {}, Origin="https://example.org", **headers)[0], 403)
        self.assertEqual(self.call("POST", "/api/demo/generate", {}, **headers)[0], 200)
        with patch("server.gateway", side_effect=Demo):
            self.assertEqual(self.call("POST", "/api/trips/generate", sample())[0], 200)
        self.assertFalse(self.db.exists())
        status, body = self.call(
            "POST", "/api/memory/learn", {"version": "0", "text": "喜欢摄影"}, **headers
        )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["items"]["photo"]["value"], "喜欢")
        _, second = self.call("POST", url, {}, **{"X-Trip-Profile": "2" * 32})
        self.assertEqual(json.loads(second)["items"], {})
        self.assertEqual(self.call("POST", "/api/memory/clear", {"version": "0"}, **headers)[0], 409)
        self.assertEqual(self.call("GET", "/memory.sqlite3")[0], 404)

    @patch("server.gateway", side_effect=Demo)
    def test_stream_generation_preview_confirm_undo(self, _):
        headers = {"X-Trip-Profile": "3" * 32}

        def post(path, data):
            status, body = self.call("POST", "/api/memory/" + path, data, **headers)
            self.assertEqual(status, 200)
            return json.loads(body)

        trip = sample() | {"custom_requirements": "我喜欢摄影"}
        status, stream = self.call(
            "POST", "/api/trips/generate", trip, Accept="application/x-ndjson", **headers
        )
        self.assertEqual(status, 200)
        final = json.loads(stream.splitlines()[-1])
        self.assertEqual(final["type"], "result")
        self.assertNotIn(headers["X-Trip-Profile"], stream)
        generated = post("profile", {})
        self.assertEqual(list(generated["items"]), ["photo"])
        instruction = "第二天晚点出发。以后我不吃辣。"
        data = {"trip": trip | {"days": final["data"]["days"]}, "instruction": instruction}
        status, body = self.call("POST", "/api/trips/revise", data, **headers)
        self.assertEqual(status, 200)
        preview = json.loads(body)["memory_preview"]
        self.assertEqual(preview["version"], generated["version"])
        self.assertEqual(post("profile", {}), generated)
        confirmed = post("confirm", dict(version=preview["version"], text=instruction))
        self.assertEqual(confirmed["items"]["spice"]["source"], "revision")
        self.assertEqual(post("undo", dict(version=confirmed["version"]))["items"], generated["items"])
