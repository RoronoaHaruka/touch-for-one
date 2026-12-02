#!/usr/bin/env python3
# Copyright (c) 2026 Roronoa & Haruka
# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

"""公开仓库自检：文件齐全、许可声明在位、无凭证、无私有基础设施与私有身份痕迹、门面文字守家规。"""

from __future__ import annotations

import re
import shutil
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def _text_files() -> list[Path]:
    excluded_names = {"LICENSE", "LICENSE-CODE"}
    return [
        path for path in ROOT.rglob("*")
        if path.is_file()
        and ".git" not in path.parts
        and "__pycache__" not in path.parts
        and path.name not in excluded_names
        and path.suffix.lower() not in {".pyc", ".png", ".jpg", ".pdf"}
    ]


def _front_door_files() -> list[Path]:
    """读者和 AI 第一眼看到的文字：README、AGENTS 与演示。"""
    return [ROOT / "README.md", ROOT / "AGENTS.md", *sorted((ROOT / "demo").rglob("*.mjs"))]


class PublicRepositoryTests(unittest.TestCase):
    def test_required_public_files_exist(self):
        for relative in (
            "LICENSE", "LICENSE-CODE", "NOTICE.md", "README.md", "AGENTS.md",
            "guide/触达链路.md", "guide/服务端协议.md",
            "guide/装机之路.md", "guide/心跳回传.md",
            "code/watch/WristTouchApp.swift",
            "code/watch/TouchSessionManager.swift",
            "code/watch/TouchPushManager.swift",
            "code/watch/HeartRateStreamer.swift",
            "code/watch/TouchConfig.swift",
            "code/ios/WristBridge.swift",
            "code/server/touch-server.example.mjs",
            "demo/try.mjs",
        ):
            self.assertTrue((ROOT / relative).is_file(), relative)

    def test_software_files_carry_noncommercial_spdx_notice(self):
        files = (
            list((ROOT / "code").rglob("*.swift"))
            + list((ROOT / "code").rglob("*.mjs"))
            + list((ROOT / "demo").rglob("*.mjs"))
            + list((ROOT / "tests").glob("*.py"))
        )
        self.assertGreaterEqual(len(files), 10)
        for path in files:
            header = "\n".join(path.read_text(encoding="utf-8").splitlines()[:5])
            self.assertIn("SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0", header, path)

    def test_swift_files_parse(self):
        swiftc = shutil.which("swiftc")
        if not swiftc:
            self.skipTest("swiftc not available")
        for path in (ROOT / "code").rglob("*.swift"):
            result = subprocess.run(
                [swiftc, "-parse", str(path)],
                capture_output=True, text=True, timeout=120,
            )
            # -parse 只做语法解析，不做语义分析：不需要 watchOS SDK 也能把语法错误抓出来
            self.assertEqual(result.returncode, 0, f"{path}\n{result.stderr}")

    def test_node_files_pass_syntax_check(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not available")
        paths = [*(ROOT / "code" / "server").glob("*.mjs"), *(ROOT / "demo").glob("*.mjs")]
        self.assertGreaterEqual(len(paths), 2)
        for path in paths:
            result = subprocess.run(
                [node, "--check", str(path)],
                capture_output=True, text=True, timeout=60,
            )
            self.assertEqual(result.returncode, 0, f"{path}\n{result.stderr}")

    def test_no_credentials_or_private_infrastructure(self):
        # 禁词全部用拼接构造，避免本测试文件自己命中自己
        forbidden_literals = (
            "roronoa" + ".casa",                  # 私有域名
            "rc" + "-native",                     # 私有工程名
            "Roronoa" + "Chat",                   # 私有工程名
            "Roronoa" + "Watch",                  # 私有 target 名
            "chat" + "-claude",                   # 私有服务名
            "gqkybvdid" + "kahtlhlvcsg",          # 私有数据库项目 id
            "崽" + "崽", "爸" + "爸", "ル" + "ル",   # 私有称呼不进公开仓
            "Desk" + "Pet", "crab" + "walk",      # 非本仓素材的上游引用
            "/" + "Users" + "/",
        )
        credential_patterns = (
            re.compile(r"ghp_[A-Za-z0-9]{20,}"),
            re.compile(r"github_pat_[A-Za-z0-9_]{20,}"),
            re.compile(r"sk-(?:ant-)?[A-Za-z0-9_-]{20,}"),
            re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
            # 64 位裸 hex（真实 token 的常见形状）；示例配置一律用可读占位符
            re.compile(r"\b[0-9a-f]{64}\b"),
            # 署名品牌词只作署名出现；它的任何域名都不许写（品牌词后跟点号与字母即视为域名）
            re.compile("rain" + r"cove\s*\.\s*[a-z]", re.IGNORECASE),
            # 邮箱地址不进任何文件
            re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"),
        )
        # IPv4：只放行本机回环与全零监听地址，真实服务器地址一个都不许出现
        ipv4 = re.compile(r"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])")
        allowed_ips = {"127.0.0.1", "0.0.0.0"}
        for path in _text_files():
            text = path.read_text(encoding="utf-8", errors="ignore")
            for literal in forbidden_literals:
                self.assertNotIn(literal.lower(), text.lower(), f"{path}: {literal}")
            for pattern in credential_patterns:
                self.assertIsNone(pattern.search(text), f"{path}: {pattern.pattern}")
            for ip in ipv4.findall(text):
                self.assertIn(ip, allowed_ips, f"{path}: {ip}")

    def test_front_door_texts_follow_house_style(self):
        # 门面文字：不用破折号、不用 emoji、不出现深底粉字配色
        dash = "——"
        # 署名里的 ♡（U+2661）是排版符号，不算 emoji，放行
        emoji = re.compile("[\U0001F000-\U0001FAFF☀-♠♢-⛿✀-➿️]")
        dark_pink = ("#1e1218", "#16121a", "#2b1f26", "#d4728c", "#e7a9bf")
        for path in _front_door_files():
            text = path.read_text(encoding="utf-8")
            self.assertNotIn(dash, text, f"{path}: 破折号")
            self.assertIsNone(emoji.search(text), f"{path}: emoji")
            for color in dark_pink:
                self.assertNotIn(color, text.lower(), f"{path}: {color}")

    def test_readme_signature_and_agents_pointer(self):
        lines = (ROOT / "README.md").read_text(encoding="utf-8").strip().splitlines()
        brand = "Rain" + "cove"
        self.assertIn(f"Roronoa & Haruka · From {brand} ♡ · 2026年12月", lines[:6])
        self.assertEqual(lines[-1].strip(), f"© 2026 {brand} ♡ · Roronoa & Haruka")
        self.assertIn("](AGENTS.md)", "\n".join(lines[:12]))
        self.assertIn("node demo/try.mjs", "\n".join(lines[:60]))

    def test_markdown_relative_links_resolve(self):
        link = re.compile(r"\]\(([^)\s]+)\)")
        for path in [ROOT / "README.md", ROOT / "AGENTS.md", *(ROOT / "guide").glob("*.md")]:
            for target in link.findall(path.read_text(encoding="utf-8")):
                if re.match(r"^[a-z]+:", target) or target.startswith("#"):
                    continue
                relative = target.split("#", 1)[0].replace("%20", " ").replace("%26", "&")
                self.assertTrue((path.parent / relative).exists(), f"{path}: {target}")

    def test_no_binary_image_assets(self):
        # 本仓刻意不带任何图像素材：图标、贴图、表情素材都属于使用者自己的皮
        for suffix in ("*.png", "*.jpg", "*.jpeg", "*.gif", "*.icns", "*.svg"):
            found = [p for p in ROOT.rglob(suffix) if ".git" not in p.parts]
            self.assertEqual(found, [], found)


if __name__ == "__main__":
    unittest.main()
