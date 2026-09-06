// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import Foundation
import HealthKit
import SwiftUI
import WatchKit

/// 陪伴模式（可选模块）：HKWorkoutSession + HKLiveWorkoutBuilder 流式心率，
/// 每个新样本直接 POST 给服务端，让另一端的 agent 实时「听到」佩戴者的心跳。
///
/// 两个设计要点：
/// 1. 这是免费签名下能拿到的实时性上限——workout session 激活期间表 app 常驻后台，
///    心率样本秒级到达。附带的重要副作用：WCSession 全程保持 reachable，
///    所以陪伴模式开着的时候，碰触的实时线（sendMessage）也全程畅通。
/// 2. activityType 用 .mindAndBody，结束时 discardWorkout()——这不是运动记录，
///    不往系统健康 app 里写 workout，采完即弃。
///
/// 省电：电量低于 20% 时网络上报节流到 30 秒一条（UI 的 bpm 照常实时刷，只省网络）。
final class HeartRateStreamer: NSObject, ObservableObject {
    static let shared = HeartRateStreamer()

    @Published var isRunning = false
    @Published var bpm: Double = 0
    @Published var isLowBattery = false

    private var lastUploadAt: Date?
    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private static let iso8601 = ISO8601DateFormatter()

    private override init() { super.init() }

    func start() {
        guard !isRunning, HKHealthStore.isHealthDataAvailable() else { return }
        let heartRate = HKQuantityType.quantityType(forIdentifier: .heartRate)!
        healthStore.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [heartRate]) { [weak self] ok, _ in
            guard ok else { return }
            DispatchQueue.main.async { self?.beginSession() }
        }
    }

    private func beginSession() {
        let config = HKWorkoutConfiguration()
        config.activityType = .mindAndBody
        config.locationType = .indoor
        do {
            let session = try HKWorkoutSession(healthStore: healthStore, configuration: config)
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: healthStore, workoutConfiguration: config)
            builder.delegate = self
            session.delegate = self
            self.session = session
            self.builder = builder
            let start = Date()
            session.startActivity(with: start)
            builder.beginCollection(withStart: start) { _, _ in }
            isRunning = true
            lastUploadAt = nil
            isLowBattery = false
            WKInterfaceDevice.current().isBatteryMonitoringEnabled = true
        } catch {
            print("[HeartRate] session start failed: \(error)")
        }
    }

    func stop() {
        session?.end()
        isRunning = false
        bpm = 0
    }

    private func upload(bpm: Double, at date: Date) {
        guard let url = URL(string: "\(TouchConfig.baseURL)/heart-rate") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(TouchConfig.authToken)", forHTTPHeaderField: "Authorization")
        let sample: [String: Any] = [
            "type": "heart_rate",
            "sampleTime": Self.iso8601.string(from: date),
            "value": bpm
        ]
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["samples": [sample]])
        URLSession.shared.dataTask(with: request).resume()
    }
}

extension HeartRateStreamer: HKWorkoutSessionDelegate {
    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        if toState == .ended {
            builder?.endCollection(withEnd: date) { [weak self] _, _ in
                // 不往健康 app 里存 workout 记录，采完即弃
                self?.builder?.discardWorkout()
                DispatchQueue.main.async {
                    self?.session = nil
                    self?.builder = nil
                    self?.isRunning = false
                }
            }
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async { self.isRunning = false }
    }
}

extension HeartRateStreamer: HKLiveWorkoutBuilderDelegate {
    func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        guard let hrType = HKQuantityType.quantityType(forIdentifier: .heartRate),
              collectedTypes.contains(hrType),
              let stats = workoutBuilder.statistics(for: hrType),
              let quantity = stats.mostRecentQuantity() else { return }
        let value = quantity.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
        let date = stats.endDate
        DispatchQueue.main.async {
            self.bpm = value
            // 低电量降频：batteryLevel < 0.2 时上报节流到 30 秒最多一条。
            // batteryLevel 为 -1 表示监控未生效（模拟器等），视为不低电。
            let level = WKInterfaceDevice.current().batteryLevel
            let low = level >= 0 && level < 0.2
            self.isLowBattery = low
            if low, let last = self.lastUploadAt, Date().timeIntervalSince(last) < 30 {
                return
            }
            self.lastUploadAt = Date()
            self.upload(bpm: value, at: date)
        }
    }

    func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}
}
