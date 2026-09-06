#!/usr/bin/env python3
# Copyright (c) 2026 Roronoa & Haruka
# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

"""公开仓库自检：文件齐全、许可声明在位、无凭证、无私有基础设施与私有身份痕迹。"""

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


class PublicRepositoryTests(unittest.TestCase):
    def test_required_public_files_exist(self):
        for relative in (
            "LICENSE", "LICENSE-CODE", "NOTICE.md", "README.md",
            "guide/触达链路.md", "guide/服务端协议.md",
            "guide/装机之路.md", "guide/心跳回传.md",
            "code/watch/WristTouchApp.swift",
            "code/watch/TouchSessionManager.swift",
            "code/watch/TouchPushManager.swift",
            "code/watch/HeartRateStreamer.swift",
            "code/watch/TouchConfig.swift",
            "code/ios/WristBridge.swift",
            "code/server/touch-server.example.mjs",
        ):
            self.assertTrue((ROOT / relative).is_file(), relative)

    def test_software_files_carry_noncommercial_spdx_notice(self):
        files = (
            list((ROOT / "code").rglob("*.swift"))
            + list((ROOT / "code").rglob("*.mjs"))
            + list((ROOT / "tests").glob("*.py"))
        )
        self.assertGreaterEqual(len(files), 8)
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

    def test_server_example_passes_node_syntax_check(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not available")
        for path in (ROOT / "code" / "server").glob("*.mjs"):
            result = subprocess.run(
                [node, "--check", str(path)],
                capture_output=True, text=True, timeout=60,
            )
            self.assertEqual(result.returncode, 0, f"{path}\n{result.stderr}")

    def test_no_credentials_or_private_infrastructure(self):
        # 禁词全部用拼接构造，避免本测试文件自己命中自己
        forbidden_literals = (
            "rain" + "cove",                      # 上游私有产品名：本仓与它无关，一个字都不许出现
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
        )
        for path in _text_files():
            text = path.read_text(encoding="utf-8", errors="ignore")
            for literal in forbidden_literals:
                self.assertNotIn(literal.lower(), text.lower(), f"{path}: {literal}")
            for pattern in credential_patterns:
                self.assertIsNone(pattern.search(text), f"{path}: {pattern.pattern}")

    def test_no_binary_image_assets(self):
        # 本仓刻意不带任何图像素材：图标、贴图、表情素材都属于使用者自己的皮
        for suffix in ("*.png", "*.jpg", "*.jpeg", "*.gif", "*.icns", "*.svg"):
            found = [p for p in ROOT.rglob(suffix) if ".git" not in p.parts]
            self.assertEqual(found, [], found)


if __name__ == "__main__":
    unittest.main()
