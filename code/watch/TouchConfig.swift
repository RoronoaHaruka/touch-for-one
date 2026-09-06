// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

import Foundation

/// 服务端配置：换成你自己的地址和令牌。
///
/// 正式工程里请不要把真实 token 硬编码进源码（尤其是会进版本库的文件），
/// 建议走 xcconfig / 构建注入 / 首次启动配对流程。这里为骨架演示从简。
///
/// 注意：watchOS app target 与 iOS app target 是两个独立编译单元，
/// 如果不共享源文件，两边各放一份同样的配置。
enum TouchConfig {
    /// 你的碰触服务端（见 code/server/touch-server.example.mjs）
    static let baseURL = "https://your-server.example.com"
    /// 服务端校验用的 Bearer token
    static let authToken = "REPLACE_WITH_YOUR_TOKEN"
}
