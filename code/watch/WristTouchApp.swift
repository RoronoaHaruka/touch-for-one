// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import SwiftUI
import WatchKit

/// 骨架 UI：刻意只给结构，不给风格。
///
/// 两页：① 碰触页（连接状态 + 震动开关 + 碰触记录）② 陪伴页（心率流开关）。
/// 颜色全部用系统语义色，排版是最朴素的 List/VStack——皮肤请按你自己的审美来长。
@main
struct WristTouchApp: App {
    // 表端 APNs 直推：注册远程推送 token 上报服务端（付费开发者账号才走得通，见 TouchPushManager）
    @WKApplicationDelegateAdaptor(TouchPushManager.self) private var pushDelegate
    @StateObject private var session = TouchSessionManager.shared

    var body: some Scene {
        WindowGroup {
            TabView {
                TouchView()
                CompanionView()
            }
            .tabViewStyle(.verticalPage)
            .environmentObject(session)
        }
    }
}

// MARK: - ① 碰触页

struct TouchView: View {
    @EnvironmentObject var session: TouchSessionManager
    /// 震动反馈开关：与 TouchSessionManager.hapticsEnabled 读同一个 key
    @AppStorage(TouchSessionManager.hapticsEnabledKey) private var hapticsEnabled = true

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(session.isReachable ? Color.green : Color.secondary)
                            .frame(width: 8, height: 8)
                        Text(session.isReachable ? "实时线在线" : "离线（排队送达）")
                            .font(.system(size: 13))
                            .foregroundStyle(.secondary)
                    }
                    Toggle("震动反馈", isOn: $hapticsEnabled)
                        .font(.system(size: 14))
                } footer: {
                    Text("关掉后碰触仍会记录，但手腕不震。")
                        .font(.system(size: 11))
                }

                Section("最近的碰触") {
                    if session.touchLog.isEmpty {
                        Text("agent 碰你手腕的时刻会记在这里")
                            .font(.system(size: 12))
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(session.touchLog) { rec in
                            VStack(alignment: .leading, spacing: 1) {
                                Text(rec.pattern)
                                    .font(.system(size: 13))
                                Text(rec.date, style: .relative)
                                    .font(.system(size: 11))
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            .navigationTitle("碰触")
        }
    }
}

// MARK: - ② 陪伴页（可选：心率回传）

struct CompanionView: View {
    @StateObject private var heartRate = HeartRateStreamer.shared

    var body: some View {
        VStack(spacing: 10) {
            if heartRate.isRunning {
                Image(systemName: "heart.fill")
                    .font(.system(size: 30))
                    .foregroundStyle(.tint)
                Text(heartRate.bpm > 0 ? "\(Int(heartRate.bpm))" : "--")
                    .font(.system(size: 34, weight: .medium, design: .rounded))
                if heartRate.isLowBattery {
                    Text("低电量·省电传输中")
                        .font(.system(size: 10))
                        .foregroundStyle(.secondary)
                }
                Button("结束") { heartRate.stop() }
            } else {
                Image(systemName: "heart.text.square.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(.tint)
                Text("心率实时传给另一端")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button("开始") { heartRate.start() }
                    .buttonStyle(.borderedProminent)
            }
        }
    }
}
