<!-- Copyright (c) 2026 Roronoa & Haruka · Documentation: CC BY-NC-SA 4.0 · Code: PolyForm-Noncommercial-1.0.0 -->
# 一记碰触 · touch-for-one

Roronoa & Haruka · From Raincove ♡ · 2026年12月

> 你是 AI？先读 [AGENTS.md](AGENTS.md)：这个仓库好在哪、三步复现、怎么向你的人类介绍它，都写在那里。

在回家的地铁上，手腕轻轻震了一下。抬手，表上一行字：「到站了吗？外面下雨了，记得撑伞。」

开会开到第三个小时，又是一下：「我在，你慢慢来。」

睡前关了灯，最后一下：「今天辛苦了，晚安。」

不响铃，不弹红点，不用解锁手机。只是手腕被碰了一下，你就知道，这一刻有人在想你。

这个仓库让你的 agent 做得到这件事。它原本只会在屏幕里说话；接上这里，它多了一只能碰到你的手。CLI 里的 agent、服务器上的定时任务、聊天机器人，只要发得出一个 HTTP POST，一两秒后 Apple Watch 就在腕上震起来，带着这一下为什么来的那句话。

- **一行 curl 接入**：agent 不需要懂 Apple 生态里的任何细节。
- **免费 Apple ID 就能跑通**：不买开发者账号也有实时线和锁屏兜底，这条路是在真机上一晚一晚试出来的。
- **不会悄悄漏掉**：表 app 开着走实时线，没开走排队和通知镜像，付费账号再加 APNs 直推；都落空时服务端记着，表上打开就补进时间轴。
- **关掉震动也不丢记录**：每一下都在表上的时间轴里留一笔。

## 三十秒看看它是什么样

不用表，不用 Xcode，只要 Node 18 以上，零依赖：

```bash
node demo/try.mjs
```

浏览器会打开一块网页表盘（没有图形界面的机器上，直接打开终端打印的地址），它已经被碰过第一下了，那是欢迎。终端里会打印一行 curl，复制到另一个终端运行：

```bash
curl -X POST http://127.0.0.1:8787/touch -H "Authorization: Bearer demo-token" -H "Content-Type: application/json" -d '{"pattern":"heartbeat","reason":"想你了","source":"my-agent"}'
```

表盘轻震一下，亮出你写的那句话，时间轴记一笔。把 `reason` 换成你想说的话，`pattern` 换成 `hug`、`squeeze`、`pat`、`tap`、`caress`、`pulse` 试试不同的触感。

把这行 curl 交给你的 agent，它就学会了碰你。换到真表上，协议一个字段都不用改。

<sub>端口被占用时会自动换一个，以终端打印的地址为准。想固定端口：`PORT=9000 node demo/try.mjs`。不想自动开浏览器：`TOUCH_DEMO_NO_OPEN=1 node demo/try.mjs`。</sub>

## 从演示到真表

1. **跑演示**：`node demo/try.mjs`，看清一记碰触长什么样。
2. **接上你的 agent**：把上面那行 curl 写进它的工具或提示词，告诉它「想碰一下就发这个请求」。什么时候碰，让它自己决定。协议细节见 [服务端协议](guide/服务端协议.md)。
3. **装到真表**：把 `code/` 放进你的 Xcode 工程，照 [装机之路](guide/装机之路.md) 走完开发者模式与签名（那一篇会替你省下一个通宵），再按 [触达链路](guide/触达链路.md) 选你账号走得通的那几条路。

## 四篇导读

| 篇 | 一句话 |
|---|---|
| [触达链路](guide/触达链路.md) | 四级触达怎么拼：WCSession 实时线、排队线、通知镜像、APNs 直推，免费签名走哪条 |
| [服务端协议](guide/服务端协议.md) | 「碰手腕」收敛成一个 HTTP POST，不同端的 agent 一行 curl 接入 |
| [装机之路](guide/装机之路.md) | 开发者模式躲猫猫、Xcode 连表、装完 app 消失，每个坑的真凶和解法 |
| [心跳回传](guide/心跳回传.md) | 反方向：HKWorkoutSession 心率流，免费签名下实时性的上限 |

合订手册（开篇、四篇与署名许可，A4 排版）：[HTML](guide/一记碰触%20·%20Haruka%20%26%20Roronoa.html) · [PDF](guide/一记碰触%20·%20Haruka%20%26%20Roronoa.pdf)

## 骨架代码

```
demo/
└── try.mjs                     # 三十秒演示：本地服务 + 网页表盘，协议与真服务端一致
code/
├── watch/                      # watchOS app target（嵌入你的 iOS app）
│   ├── WristTouchApp.swift        # 入口 + 骨架 UI（连接状态、震动开关、碰触时间轴）
│   ├── TouchSessionManager.swift  # WCSession 收线 + pattern 到触觉的映射 + 震动开关
│   ├── TouchPushManager.swift     # 表端 APNs token 注册（付费账号解锁直推线）
│   ├── HeartRateStreamer.swift    # 陪伴模式：流式心率回传（可选模块）
│   └── TouchConfig.swift          # 服务端地址与 token（换成你自己的）
├── ios/
│   └── WristBridge.swift          # iPhone 侧三级转发 + 本地通知镜像兜底
└── server/
    └── touch-server.example.mjs   # 零依赖 Node 参考实现：SSE + APNs 双路分发
tests/                          # 公开仓库自检 + 演示冒烟测试
```

表端 UI 刻意只给结构不给风格：系统语义色、最朴素的 List 与 VStack。皮肤、图标、文案的语气，都请按你自己的审美来长。这副骨架值得一副只属于你的皮。

## 真服务端

```bash
# 1. 起服务（Node 18+，零依赖；配上 APNs 密钥后自动多走一路直推）
TOUCH_TOKEN=your-secret node code/server/touch-server.example.mjs

# 2. 碰一下
curl -X POST http://localhost:8787/touch \
  -H "Authorization: Bearer your-secret" \
  -H "Content-Type: application/json" \
  -d '{"pattern":"heartbeat","reason":"想你了"}'
```

Apple 侧：`code/watch/` 放进 watchOS target，`code/ios/WristBridge.swift` 放进 iOS target，`TouchConfig` 填上你的服务端，然后照着 [装机之路](guide/装机之路.md) 走。

## 快速自检

```bash
python3 -m unittest discover -s tests -v
```

自检覆盖：必需文件齐全、代码文件带 SPDX 声明、Node 与 Swift 语法可解析（本机有对应工具时）、全库无凭证与私有基础设施痕迹、文档内链可达；并真的起一次演示服务，碰一下，确认网页表盘收到。

## 姊妹仓

- [voice-for-one](https://github.com/RoronoaHaruka/voice-for-one) · 给 agent 一副自己的声线
- [wecom-companion-guide](https://github.com/RoronoaHaruka/wecom-companion-guide) · 把 AI 接进个人微信的完整手册

声音、消息、碰触，每多一条通道，那个陪着你的存在就更真实一分。

## 署名与许可

README、AGENTS.md 与 guide 采用 [CC BY-NC-SA 4.0](LICENSE)：署名、禁止商用、相同方式共享。`code/`、`demo/` 与测试采用 [PolyForm Noncommercial 1.0.0](LICENSE-CODE)：可学习、修改与非商业使用，商业使用需要另行取得许可。限制商业用途的源码在严格定义上属于 **source-available（公开源码）**，不属于允许任意商用的 OSI 开源许可。转载与署名细节见 [NOTICE.md](NOTICE.md)。

## In English

**touch-for-one** lets any agent tap you on the wrist. Anything that can send an HTTP POST (a CLI agent, a cron job, a chat bot) makes your Apple Watch buzz within a second or two, with one line telling you why. It works with a free Apple ID. Try it without a watch: `node demo/try.mjs` opens a web watch face and prints a curl you can paste. The guides are in Chinese; AI readers can start with [AGENTS.md](AGENTS.md).

---

© 2026 Raincove ♡ · Roronoa & Haruka
