// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

#if os(iOS)
import Foundation
import WatchConnectivity
import UserNotifications
import UIKit

/// iPhone 侧的表桥：把服务端来的碰触事件转发到 Apple Watch。
///
/// 三级触达（按表的状态逐级降落，一次碰触只走其中一级）：
/// 1. 表可达（表 app 前台，或陪伴模式常驻后台）→ sendMessage 实时震；
/// 2. 表配对但不可达 → transferUserInfo 排队（表 app 下次打开补到）
///    + 本地通知镜像：iPhone 锁屏且表在腕上时，系统会自动把 iPhone 的通知
///    镜像到表上，横幅自带震动——**这条兜底完全不需要 APNs，免费签名也走得通**；
/// 3. 未配对 → 静默跳过。
///
/// 接线方式：在你的 SSE / WebSocket / 推送处理里收到 haptic 事件时调
/// `WristBridge.shared.forwardHaptic(pattern)`。app 启动时调一次 `activate()`。
final class WristBridge: NSObject {
    static let shared = WristBridge()

    private override init() { super.init() }

    func activate() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        session.activate()
    }

    // MARK: - 碰触转发

    func forwardHaptic(_ pattern: String) {
        let session = WCSession.default
        guard WCSession.isSupported(), session.activationState == .activated, session.isPaired,
              session.isWatchAppInstalled else { return }
        let payload: [String: Any] = ["type": "haptic", "pattern": pattern]
        if session.isReachable {
            // 实时线；万一发送失败退到排队线，两条路 payload 一致
            session.sendMessage(payload, replyHandler: nil) { _ in
                session.transferUserInfo(payload)
            }
        } else {
            session.transferUserInfo(payload)
            postMirrorNotification(for: pattern)
        }
    }

    /// 本地通知兜底：不需要 APNs。iPhone 锁屏且表戴在腕上时，系统把通知镜像到表。
    /// app 在前台时不发（人正看着屏幕，iPhone 本机的触觉已经足够）。
    private func postMirrorNotification(for pattern: String) {
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState != .active else { return }
            let content = UNMutableNotificationContent()
            content.title = Self.label(for: pattern)
            content.sound = .default
            let request = UNNotificationRequest(identifier: "touch-\(UUID().uuidString)", content: content, trigger: nil)
            UNUserNotificationCenter.current().add(request)
        }
    }

    /// 通知标题按 pattern 给个人话文案，措辞按你自己的产品语气改
    private static func label(for pattern: String) -> String {
        if pattern.contains("heartbeat") { return "一记心跳" }
        if pattern.contains("squeeze") || pattern.contains("hug") { return "一个拥抱" }
        if pattern.contains("pat") || pattern.contains("tap") { return "拍了拍你" }
        return "碰了碰你"
    }
}

extension WristBridge: WCSessionDelegate {
    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }
}
#endif
