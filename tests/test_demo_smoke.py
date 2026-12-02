#!/usr/bin/env python3
# Copyright (c) 2026 Roronoa & Haruka
# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

"""演示冒烟：起 demo/try.mjs（随机端口），网页表盘的 SSE 线挂上，POST 一记碰触，确认收到，再关掉。"""

from __future__ import annotations

import http.client
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TOKEN = "smoke-token"


class DemoSmokeTest(unittest.TestCase):
    def setUp(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not available")
        env = {**os.environ, "PORT": "0", "TOUCH_TOKEN": TOKEN, "TOUCH_DEMO_NO_OPEN": "1"}
        self.proc = subprocess.Popen(
            [node, str(ROOT / "demo" / "try.mjs")],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", env=env,
        )
        self.addCleanup(self._stop)
        self.lines: queue.Queue[str] = queue.Queue()
        threading.Thread(target=self._pump, daemon=True).start()
        self.output: list[str] = []
        self.port = None
        deadline = time.time() + 15
        while time.time() < deadline and self.port is None:
            line = self._next_line(deadline)
            match = re.search(r"http://127\.0\.0\.1:(\d+)/", line or "")
            if match:
                self.port = int(match.group(1))
        self.assertIsNotNone(self.port, "demo did not print its address:\n" + "".join(self.output))

    def _pump(self):
        for line in self.proc.stdout:
            self.lines.put(line)

    def _next_line(self, deadline: float) -> str | None:
        try:
            line = self.lines.get(timeout=max(0.05, deadline - time.time()))
        except queue.Empty:
            return None
        self.output.append(line)
        return line

    def _wait_for_log(self, needle: str, seconds: float = 10) -> bool:
        deadline = time.time() + seconds
        if any(needle in line for line in self.output):
            return True
        while time.time() < deadline:
            line = self._next_line(deadline)
            if line and needle in line:
                return True
        return False

    def _stop(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        if self.proc.stdout:
            self.proc.stdout.close()

    def _request(self, method: str, path: str, body: dict | None = None, auth: bool = True):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Content-Type": "application/json"}
        if auth:
            headers["Authorization"] = f"Bearer {TOKEN}"
        conn.request(method, path, body=json.dumps(body, ensure_ascii=False).encode() if body else None, headers=headers)
        resp = conn.getresponse()
        data = resp.read().decode("utf-8")
        conn.close()
        return resp.status, data

    def test_touch_reaches_the_web_watch_face(self):
        # 启动即自带一记欢迎碰触
        self.assertTrue(self._wait_for_log("[touch]"), "".join(self.output))

        # 页面可取、未带 token 的写请求被拒
        status, page = self._request("GET", "/", auth=False)
        self.assertEqual(status, 200)
        self.assertIn("一记碰触", page)
        status, _ = self._request("POST", "/touch", {"reason": "x"}, auth=False)
        self.assertEqual(status, 401)

        # 网页表盘的 SSE 线挂上
        sse = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        sse.request("GET", f"/events?token={TOKEN}")
        stream = sse.getresponse()
        self.assertEqual(stream.status, 200)
        self.assertIn("text/event-stream", stream.getheader("Content-Type"))
        self.assertEqual(stream.readline().decode().strip(), ": connected")

        # agent 碰一下，字段与 code/server 的协议一致
        status, data = self._request("POST", "/touch", {"pattern": "hug", "reason": "冒烟测试的一下", "source": "smoke"})
        self.assertEqual(status, 200)
        result = json.loads(data)
        self.assertEqual(result["ok"], True)
        self.assertEqual(result["pattern"], "hug")
        self.assertEqual(result["sse"], 1)
        self.assertEqual(result["apns"], 0)

        # 表盘那一端收到 haptic 事件
        event_name, payload = None, None
        for _ in range(10):
            line = stream.readline().decode("utf-8").strip()
            if line.startswith("event:"):
                event_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                payload = json.loads(line.split(":", 1)[1])
                break
        sse.close()
        self.assertEqual(event_name, "haptic")
        self.assertEqual(payload["reason"], "冒烟测试的一下")
        self.assertEqual(payload["source"], "smoke")

        # 时间轴记了这一笔，排在欢迎碰触前面
        status, data = self._request("GET", "/log")
        self.assertEqual(status, 200)
        log = json.loads(data)
        self.assertEqual(log[0]["reason"], "冒烟测试的一下")
        self.assertTrue(log[0]["delivered"])
        self.assertEqual(len(log), 2)

        # 终端里有收到碰触的日志
        self.assertTrue(self._wait_for_log("冒烟测试的一下"), "".join(self.output))


if __name__ == "__main__":
    unittest.main()
