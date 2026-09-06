// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import Foundation
import WatchKit
import UserNotifications

/// 表端 APNs 直推线：表自己注册远程推送 token 并上报服务端（platform = "watch"）。
///
/// 这条线解决的是「表 app 关着、iPhone 也不在手边」的时刻：服务端把碰触
/// 作为可见通知（alert + sound）直推到表，系统级通知触觉会让手腕震起来。
///
/// 两个前提，装机前先看清楚（细节见 guide/装机之路.md）：
/// 1. APNs 需要**付费开发者账号**的推送证书/密钥。免费签名下推送能力申请不下来，
///    这条线是发不出去的——免费账号请依赖 WCSession 转发线 + iPhone 本地通知镜像兜底。
/// 2. 推给表的 topic 必须是 `<iOS bundle id>.watchkitapp`，push-type 用 alert。
///    静默推送（content-available）对表 app 唤醒极不可靠，别指望它。
final class TouchPushManager: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {

    func applicationDidFinishLaunching() {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else { return }
            DispatchQueue.main.async {
                WKApplication.shared().registerForRemoteNotifications()
            }
        }
    }

    func didRegisterForRemoteNotifications(withDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { await Self.upload(token: token) }
    }

    func didFailToRegisterForRemoteNotificationsWithError(_ error: Error) {
        print("[TouchPush] register failed: \(error.localizedDescription)")
    }

    /// 服务端注册端点做成幂等（同 token 重复上报只保留一条），
    /// 失效 token 靠 APNs 的 410 回执在服务端清理兜底。
    private static func upload(token: String) async {
        guard let url = URL(string: "\(TouchConfig.baseURL)/register-token") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(TouchConfig.authToken)", forHTTPHeaderField: "Authorization")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["token": token, "platform": "watch"])
        _ = try? await URLSession.shared.data(for: req)
    }

    /// 表 app 开着时推送也完整呈现：横幅 + 声音（声音即触觉）。
    /// 与 WCSession 实时线并存时最多各震一次——宁双勿哑。
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}
