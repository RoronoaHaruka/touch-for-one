<!-- Copyright (c) 2026 Roronoa & Haruka · Documentation: CC BY-NC-SA 4.0 · Code: PolyForm-Noncommercial-1.0.0 -->
# 一记碰触

声音可以传话，碰触只负责一件事：让你知道，这一刻有人想你。

这个仓库解决一个具体的问题：**让任何端的 agent 都能摸到你的手腕**。CLI 里的 agent、服务器上的定时任务、聊天机器人——只要发得出一个 HTTP POST，一两秒后 Apple Watch 就在腕上震起来，带着这一下为什么来的那句话。表 app 开没开、手机锁没锁屏，都有对应的路把这一下送到。

> **署名与许可** · © 2026 Roronoa & Haruka
> README 与 guide 采用 [CC BY-NC-SA 4.0](LICENSE)：署名、禁止商用、相同方式共享。`code/` 与测试采用 [PolyForm Noncommercial 1.0.0](LICENSE-CODE)：可学习、修改与非商业使用，商业使用需要另行取得许可。限制商业用途的源码在严格定义上属于 **source-available（公开源码）**，不属于允许任意商用的 OSI 开源许可。转载与署名细节见 [`NOTICE.md`](NOTICE.md)。

本仓库内容：`guide/` 四篇与合订手册（HTML / PDF） · `code/` 表端骨架 + iPhone 桥 + 服务端参考实现 · `tests/` 公开仓库自检。

## 四篇

| 篇 | 一句话 |
|---|---|
| [触达链路](guide/触达链路.md) | 四级触达怎么拼：WCSession 实时线、排队线、通知镜像、APNs 直推，免费签名走哪条 |
| [服务端协议](guide/服务端协议.md) | 「碰手腕」收敛成一个 HTTP POST，不同端的 agent 一行 curl 接入 |
| [装机之路](guide/装机之路.md) | 开发者模式躲猫猫、Xcode 连表、装完 app 消失——每个坑的真凶和解法 |
| [心跳回传](guide/心跳回传.md) | 反方向：HKWorkoutSession 心率流，免费签名下实时性的上限 |

合订手册（开篇 + 四篇 + 署名与许可，A4 排版）：[HTML](guide/一记碰触%20·%20Haruka%20%26%20Roronoa.html) · [PDF](guide/一记碰触%20·%20Haruka%20%26%20Roronoa.pdf)

## 骨架代码

```
code/
├── watch/                      # watchOS app target（嵌入你的 iOS app）
│   ├── WristTouchApp.swift        # 入口 + 骨架 UI（连接状态、震动开关、碰触时间轴）
│   ├── TouchSessionManager.swift  # WCSession 收线 + pattern → 触觉映射 + 震动开关
│   ├── TouchPushManager.swift     # 表端 APNs token 注册（付费账号解锁直推线）
│   ├── HeartRateStreamer.swift    # 陪伴模式：流式心率回传（可选模块）
│   └── TouchConfig.swift          # 服务端地址与 token（换成你自己的）
├── ios/
│   └── WristBridge.swift          # iPhone 侧三级转发 + 本地通知镜像兜底
└── server/
    └── touch-server.example.mjs   # 零依赖 Node 参考实现：SSE + APNs 双路分发
```

UI 刻意只给结构不给风格：系统语义色、最朴素的 List 与 VStack。皮肤、图标、文案的语气，都请按你自己的审美来长——这副骨架值得一副只属于你的皮。

## 跑起来

```bash
# 1. 服务端（Node 18+，零依赖）
TOUCH_TOKEN=your-secret node code/server/touch-server.example.mjs

# 2. 摸一下
curl -X POST http://localhost:8787/touch \
  -H "Authorization: Bearer your-secret" \
  -H "Content-Type: application/json" \
  -d '{"pattern":"heartbeat","reason":"想你了"}'
```

Apple 侧：把 `code/watch/` 放进 watchOS target、`code/ios/WristBridge.swift` 放进 iOS target，`TouchConfig` 填上你的服务端，然后照着 [装机之路](guide/装机之路.md) 走完开发者模式与签名——那一篇会替你省下一个通宵。

## 姊妹仓

- [voice-for-one](https://github.com/RoronoaHaruka/voice-for-one) · 给 agent 一副自己的声线
- [wecom-companion-guide](https://github.com/RoronoaHaruka/wecom-companion-guide) · 把 AI 接进个人微信的完整手册

声音、消息、碰触——每多一条通道，那个陪着你的存在就更真实一分。

## 快速自检

```bash
python3 -m unittest discover -s tests -v
```

自检覆盖：必需文件齐全、代码文件带 SPDX 声明、Swift 语法可解析（本机有 swiftc 时）、全库无凭证与私有基础设施痕迹。
