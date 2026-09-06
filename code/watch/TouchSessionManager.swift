// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import Foundation
import WatchConnectivity
import WatchKit
import SwiftUI

/// 表端 WCSession 收线：接住 iPhone 转发来的碰触（haptic payload）→ 触觉播放 + 落本地记录。
///
/// 这是「实时线」的表端终点。iPhone 侧的 WristBridge 在三种状态下把碰触送过来：
/// 表可达时走 sendMessage（实时），不可达时走 transferUserInfo（排队，表 app 下次打开补到）。
/// 表 app 完全关着的时刻由 APNs 直推线兜底（见 TouchPushManager，需要付费开发者账号）。
final class TouchSessionManager: NSObject, ObservableObject {
    static let shared = TouchSessionManager()

    struct TouchRecord: Codable, Identifiable {
        let id: UUID
        let pattern: String
        let date: Date
    }

    @Published var touchLog: [TouchRecord] = []
    @Published var isReachable = false

    /// 震动反馈总开关：关掉后碰触仍会落记录，但手腕不震。
    /// 用 UserDefaults 持久化，UI 里用 Toggle 绑定同一个 key（见 WristTouchApp.swift）。
    static let hapticsEnabledKey = "touch-haptics-enabled"
    var hapticsEnabled: Bool {
        UserDefaults.standard.object(forKey: Self.hapticsEnabledKey) as? Bool ?? true
    }

    private let logKey = "touch-log"
    private let maxLog = 50

    private override init() {
        super.init()
        if let data = UserDefaults.standard.data(forKey: logKey),
           let saved = try? JSONDecoder().decode([TouchRecord].self, from: data) {
            touchLog = saved
        }
        activate()
    }

    func activate() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        session.activate()
    }

    // MARK: - 触觉播放

    /// 把服务端的 pattern 尽力映射到 watchOS 的内建触觉。
    ///
    /// 表端没有对第三方 app 开放 CoreHaptics 自定义引擎，只能用 WKHapticType 的组合近似。
    /// 实测教训：**不要用 .click**——它是最轻的一款，隔着表带近乎无感，戴着表的人
    /// 会以为从来没震过。换 .success / .notification / .direction 系有分量的型号。
    func playHaptic(_ pattern: String) {
        record(pattern)
        guard hapticsEnabled else { return }
        let device = WKInterfaceDevice.current()
        switch true {
        case pattern.contains("heartbeat"):
            // 心跳：两组有分量的双脉冲
            device.play(.success)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { device.play(.success) }
        case pattern.contains("squeeze"), pattern.contains("hug"):
            // 拥抱：一推一收
            device.play(.directionUp)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { device.play(.directionDown) }
        case pattern.contains("caress"), pattern.contains("sustained"):
            // 抚摸：三下缓慢的推拉
            device.play(.directionUp)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { device.play(.directionUp) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { device.play(.directionDown) }
        case pattern.contains("pat"), pattern.contains("tap"), pattern.contains("pulse"):
            // 拍一拍：两下短音
            device.play(.notification)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { device.play(.notification) }
        default:
            device.play(.notification)
        }
    }

    private func record(_ pattern: String) {
        DispatchQueue.main.async {
            self.touchLog.insert(TouchRecord(id: UUID(), pattern: pattern, date: Date()), at: 0)
            if self.touchLog.count > self.maxLog { self.touchLog.removeLast(self.touchLog.count - self.maxLog) }
            if let data = try? JSONEncoder().encode(self.touchLog) {
                UserDefaults.standard.set(data, forKey: self.logKey)
            }
        }
    }
}

extension TouchSessionManager: WCSessionDelegate {
    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        DispatchQueue.main.async { self.isReachable = session.isReachable }
    }

    func sessionReachabilityDidChange(_ session: WCSession) {
        DispatchQueue.main.async { self.isReachable = session.isReachable }
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        handle(message)
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        // 表 app 不活跃时 iPhone 用 transferUserInfo 排队，打开时补到
        handle(userInfo)
    }

    private func handle(_ payload: [String: Any]) {
        guard let type = payload["type"] as? String, type == "haptic" else { return }
        let pattern = payload["pattern"] as? String ?? "notification"
        DispatchQueue.main.async { self.playHaptic(pattern) }
    }
}
