# 甜途 iOS App 上线方案（2026-12）

> 状态：方案稿 · 不改代码｜2026-12-10
> 项目：F:\CodeFiles\Travel-Notes（Capacitor 8 + Next.js 16 静态壳 + 自有服务端）
> 当前线上：Android 1.31.3 / build 117；仓库尚无 ios/ 工程。
> 目标：把现有 Android 能力迁移到 iPhone，满足 Apple 审核、国内 APP 备案与隐私合规，完成 TestFlight → App Store 首发。

---

## 0. 结论

iOS 不是“再打一个包”，真正的门槛是四件事：

1. Apple 审核：4.2（Web 壳）、5.1.1（隐私/账号删除）、1.2（UGC 举报/屏蔽）、3.1.1（未来付费）；
2. 国内合规：APP 备案补 iOS，隐私政策/用户协议/SDK 清单可公网访问；
3. iOS 原生适配：安全区、键盘、返回手势、照片选择、APNs、WKWebView Cookie/CORS；
4. 签名与发布链路：没有 Mac 就用云 Mac/CI，证书、Provisioning、TestFlight、审核。

建议 iPhone 优先、iPad 暂不支持；预计 6–8 周。

---

## 1. 现状盘点

### 1.1 可直接复用

| 能力 | 现状 |
| --- | --- |
| Web/业务代码 | Next.js 静态导出到 www/，Capacitor 复用 |
| 移动端 UI | 已有 --m-* token、safe-area、底部 dock、移动端页面树 |
| 离线 | SQLite + 同步队列 |
| 相机/相册 | @capacitor/camera |
| 本地通知 | @capacitor/local-notifications |
| 推送 | FCM/APNs 服务端 + @capacitor/push-notifications + 代理 |
| 隐私锁 | 本地 PIN 锁 PrivacyLockGate |
| 备案 | 已有 App ICP：赣ICP备2024031528号-4A（lib/icp.ts） |
| UGC 后端 | Report、UserBlock、后台审核、举报 API |
| 地图 | 高德 JS API（WKWebView 内运行），无需单独 iOS SDK |

### 1.2 iOS 缺口

| 缺口 | 影响 | 优先级 |
| --- | --- | --- |
| 无 ios/ 工程、无 @capacitor/ios | 无法构建 | P0 |
| 无隐私政策/用户协议 | 无法提交 | P0 |
| 无账号注销 | 违反 5.1.1(v)，直接拒 | P0 |
| UGC 举报/屏蔽只有后端无入口 | 违反 1.2 | P0 |
| 无 Info.plist 权限文案 | 相机/相册/通知崩溃或拒审 | P0 |
| 无隐私清单 PrivacyInfo.xcprivacy | 2024 起要求 | P0 |
| 无 APNs/GoogleService-Info.plist/entitlement | 推送不可用 | P1 |
| 无 iOS 签名/CI | 无法上 TestFlight | P0 |
| 无 App Store 素材 | 无法提交 | P1 |
| Android OTA 不能用于 iOS | JS 改动必须审核 | 认知前提 |

---

## 2. 上线策略

### 2.1 产品策略

- iPhone 优先：TARGETED_DEVICE_FAMILY = 1，暂不做 iPad。
- 最低系统建议 iOS 16+，按提交时 App Store 最新 Xcode/SDK 要求构建。
- 竖屏为主，UISupportedInterfaceOrientations 只保留 Portrait。
- 不接第三方登录，避免触发 Sign in with Apple。
- 不做 ATT：无广告/跨 App 追踪，隐私清单 NSPrivacyTracking=false。
- 不做应用内付费；未来会员/付费行程必须走 IAP，不能放外部支付链接。

### 2.2 发布策略

- iOS 没有 Android 式 OTA：www/ 里 JS/UI 改动必须重新提审；服务端数据/内容可热更。
- TestFlight 内测 → 外部测试 → 审核 → 手动发布。
- 上线后开启 Phased Release（7 天分期）。

---

## 3. 前置条件

### 3.1 Apple 账号与主体

- Apple Developer Program（个人 $99/年；公司需 D-U-N-S、营业执照）。
- 开发者主体与 APP 备案主体一致。
- App Store Connect 创建 App：Bundle ID com.tiantu.app，名称甜途，主语言简体中文，类别 Travel。
- 准备审核联系人、演示账号、隐私/支持 URL。

### 3.2 国内合规

- APP 备案：现有 赣ICP备2024031528号-4A 需确认是否覆盖 iOS 平台/Bundle ID；在腾讯云备案系统补充 iOS。
- 隐私政策公网可访问，覆盖：收集信息、用途、共享方（高德、FCM/APNs、存储/CDN）、期限、删除/注销、未成年人、联系方式。
- 用户协议：注册页必须勾选同意。
- SDK 清单：高德、Firebase/FCM、Capacitor 插件、对象存储等，列名称/提供方/用途/收集信息。
- UGC 合规：旅行圈含用户内容，建议法务确认是否需要 ICP 许可证/网络文化经营许可证。
- 数据出境：FCM/Google 涉及境外，隐私政策披露并评估；可考虑国内 TPNS/极光替代。

### 3.3 审核前必须有

1. 账号注销：App 内发起，删除/匿名化数据，退出空间，清理媒体和推送 token。
2. 举报内容/用户：帖子、评论、用户主页都有入口。
3. 屏蔽用户：Feed/评论不再出现。
4. 内容过滤 + 人工审核：后台下架 + 关键词过滤 + 24h 处理承诺。
5. 隐私政策/用户协议/联系我们：App 内和 App Store 都可访问。
6. 演示账号：审核员可登录，含 2–3 条真实记录/计划/公开帖子。

---

## 4. iOS 技术接入

### 4.1 工程初始化

在 macOS 或云 Mac：

    npm install @capacitor/ios@^8
    npx cap add ios
    npx cap sync ios
    npx cap open ios

Xcode 设置：Bundle Identifier com.tiantu.app、Display Name 甜途、Version 与 Android 同步、Team、自动签名或 fastlane match。

构建 Web 资源：

    NEXT_PUBLIC_API_BASE=https://travel-notes.yuanabd.cn     NEXT_PUBLIC_NATIVE_PUSH_ENABLED=1     node scripts/build-mobile.cjs
    npx cap sync ios

iOS 需要 GoogleService-Info.plist（Firebase iOS App），不能复用 Android 的 google-services.json。

### 4.2 Info.plist 权限文案

| Key | 文案示例 | 用途 |
| --- | --- | --- |
| NSCameraUsageDescription | 用于拍摄旅行照片并上传到你的旅行记录 | 相机 |
| NSPhotoLibraryUsageDescription | 用于从相册选择旅行照片 | 相册读取 |
| NSPhotoLibraryAddUsageDescription | 用于把旅行照片保存到相册 | 保存图片 |
| NSLocationWhenInUseUsageDescription | 用于在地图上定位你附近的地点（仅使用期间） | 如启用我的位置 |
| NSFaceIDUsageDescription | 用于快速解锁隐私锁 | 如改 Face ID |
| NSUserTrackingUsageDescription | 不添加 | 不做追踪 |

其他：UIBackgroundModes 加 remote-notification；ITSAppUsesNonExemptEncryption 设 NO（仅 HTTPS/系统加密，法务确认）；CFBundleLocalizations zh-Hans。

### 4.3 推送（APNs/FCM）

1. Firebase 添加 iOS App，Bundle ID com.tiantu.app；
2. 下载 GoogleService-Info.plist 放入 Xcode 工程；
3. Firebase 上传 APNs Key（.p8）；
4. Xcode Capabilities 开启 Push Notifications + Background Modes → Remote notifications；
5. Provisioning 需要 aps-environment entitlement；
6. 服务端已有 FCM HTTP v1 + 代理，可直接复用；
7. 通知权限、点击深链、前台展示策略单独测。

### 4.4 WKWebView 与接口

- iOS 壳 origin 是 capacitor://localhost；现有 CORS 已放行，但要实测 Cookie：SameSite=None+Secure、WKWebView 第三方 Cookie 限制、ATS。
- NEXT_PUBLIC_API_BASE 必须 HTTPS；高德瓦片/CDN 必须 HTTPS。
- 静态资源全部本地 www/，首屏不依赖网络。
- 外链用系统 Safari View 或 window.open，不在 WebView 内打开。

### 4.5 离线与数据库

- @capacitor-community/sqlite iOS 配置：当前 iosIsEncryption=false；如开启加密需 Keychain + 迁移。
- 首次安装建表、升级迁移、老数据兼容；冷启动读本地 → 后台同步。
- 离线媒体队列、失败重试、账号切换要测。
- iOS 沙盒路径与 Android 不同，不要写死。

### 4.6 隐私清单

App target 加 PrivacyInfo.xcprivacy：
- NSPrivacyTracking=false；
- NSPrivacyCollectedDataTypes：账号、照片、用户内容、标识符、诊断；
- NSPrivacyAccessedAPITypes：UserDefaults、文件时间戳、磁盘空间、系统启动时间等（按实际使用）；
- 检查 Capacitor 插件/高德/Firebase 自带隐私清单。

### 4.7 工程配置

- capacitor.config.ts 增加 ios 段：contentInset、scrollEnabled、backgroundColor、limitsNavigationsToAppBoundDomains（如用）。
- AppIcon 1024×1024 无 alpha；启动屏品牌底色防白闪；iOS 18 深色/着色图标可选。
- 状态栏深色页面文字反色；刘海/灵动岛安全区。

---

## 5. iOS UI/UX 适配清单

### 5.1 全局

- viewport-fit=cover（已有）+ env(safe-area-inset-*) 全页面实测。
- 底部 dock/tab 与 Home Indicator 不重叠，点击区 ≥44pt。
- 顶部返回/标题不被灵动岛/刘海遮挡。
- 页面滚动到底不被底部固定栏遮挡。
- 键盘弹出时输入框/按钮不被遮挡（Keyboard 插件 + useKeyboardInset）。
- 输入框 font-size >= 16px，避免聚焦缩放。
- 禁用页面级横向滚动；计划时间轴/相册横滑与 iOS 边缘返回手势不冲突。
- -webkit-tap-highlight-color: transparent，按压反馈统一。
- 深色模式（系统 + App 内切换）；prefers-reduced-motion；VoiceOver。

### 5.2 关键页面

| 页面 | iOS 重点 |
| --- | --- |
| 首页 | 底部 dock 安全区、票据/卡片阴影性能 |
| 旅行详情 | 四 tab、照片查看器全屏手势、键盘 |
| 旅行计划 | 时间轴横滑/拖拽 vs 边缘返回；地图全屏 |
| 地图选点 | 底部面板与键盘、地图控件、POI 列表滚动 |
| 旅行圈 | 举报/屏蔽入口、图片长按菜单、评论键盘 |
| 新建旅行 | 日期选择器、相册/相机权限、草稿恢复 |
| 设置 | 账号注销、隐私政策、推送开关、缓存清理 |

### 5.3 照片/相机

- 使用 PHPicker，不申请全库权限。
- HEIC 显示/上传兼容；大图压缩、EXIF 方向、失败重试。
- 保存到相册申请 Add 权限；相机被拒后引导去设置。

### 5.4 手势与返回

- iOS 边缘右滑返回与计划横滑/相册冲突：
  - A 关闭 WebView allowsBackForwardNavigationGestures，只用 App 内返回；
  - B 横滑组件只在非边缘区域响应。
- 全屏地图/相册/弹层先关弹层再返回。
- 测 iPhone SE/15/16 Pro Max。

### 5.5 性能

- WKWebView 冷启动、首屏时间。
- 本地静态资源、图片 CDN、懒加载。
- 长列表/地图 marker 数量、内存峰值。
- 低电量/旧机型降级。

---

## 6. App Store 审核合规

### 6.1 关键 Guideline

| Guideline | 要求 | 本项目动作 |
| --- | --- | --- |
| 4.2 Minimum Functionality | 不能只是网站套壳 | 强调离线 SQLite、相机、推送、本地通知、隐私锁；审核备注；如拒审加原生分享/Widget |
| 5.1.1 Privacy | 权限说明、隐私政策、数据最小化 | Info.plist 文案、隐私政策、SDK 清单、隐私标签 |
| 5.1.1(v) Account Deletion | 可注销账号 | App 内注销 + 后端删除/匿名化 |
| 1.2 UGC | 过滤、举报、屏蔽、联系、24h | 用户端举报/屏蔽 + 后台审核 + 协议 |
| 3.1.1 In-App Purchase | 数字商品用 IAP | 当前无付费；未来必须 IAP |
| 2.1 App Completeness | 无占位、无崩溃、演示账号 | 审核账号 + 真实数据 |
| 2.3 Metadata | 截图/描述真实 | 不用 Android 截图；不用绝对化用语 |
| 3.3.2 Updates | 不热更新代码 | iOS JS 改动重新提审 |
| 5.1.2 Data Use | 不滥用数据 | 隐私政策/权限一致 |

### 6.2 App 隐私标签

| 数据类型 | 收集 | 关联用户 | 用途 |
| --- | --- | --- | --- |
| 联系信息（用户名/邮箱） | 是 | 是 | 账号 |
| 用户内容（照片/记录/评论） | 是 | 是 | App 功能 |
| 标识符（用户 ID/推送 token） | 是 | 是 | 账号/推送 |
| 位置（如启用） | 视功能 | 是 | 地图 |
| 使用数据 | 如有统计 | 视情况 | 分析 |
| 诊断 | 如有 | 否/是 | 稳定性 |

不做跨 App 追踪，用于追踪你的数据选否；高德/Firebase 数据收集要在隐私政策和标签体现。

### 6.3 中国区额外要求

- App Store Connect 中国区需要 ICP/APP 备案号；确认现有备案覆盖 iOS。
- App 内展示备案号（复用 IcpLicense）。
- 隐私政策中文、公网可访问。
- UGC/社交可能需额外资质，提前法务评估。
- 未成年人保护/实名/防沉迷按监管评估。

### 6.4 审核备注模板

    甜途是一款旅行记录 + 旅行计划 App。
    - 演示账号：demo / <password>
    - 主要功能：创建旅行计划、地图选点、旅行记录、照片上传、旅行圈。
    - 原生能力：离线 SQLite 本地记录与同步、相机/相册、本地通知、APNs 推送、隐私锁。
    - UGC：每条内容可举报，用户可屏蔽；后台 24h 内处理。
    - 账号注销：设置 → 账号与安全 → 注销账号。
    - 无内购、无广告、无第三方登录。

---

## 7. 构建、签名与 TestFlight

### 7.1 签名

- Xcode 自动签名（个人/小团队最快）。
- fastlane match（团队/CI 推荐）：证书/profile 私有 Git 仓库；CI 只读 deploy key。
- App Store Connect API Key（CI 上传）：Issuer ID、Key ID、.p8，不放账号密码。

### 7.2 CI（无 Mac）

GitHub Actions macos-15（或更新）：
1. checkout；
2. Node 22；
3. npm ci；
4. node scripts/build-mobile.cjs（NEXT_PUBLIC_API_BASE、NEXT_PUBLIC_NATIVE_PUSH_ENABLED=1）；
5. npx cap sync ios；
6. 安装证书/Provisioning（base64 secrets + keychain）；
7. xcodebuild archive；
8. xcodebuild -exportArchive（app-store）；
9. xcrun altool --upload-app 或 Transporter；
10. 上传 dSYM 到崩溃平台。

### 7.3 TestFlight

- Internal：团队 5 人内快速验证；
- External：Apple Beta 审核，准备审核账号和说明；
- 收集崩溃/登录/相机/推送/离线/地图问题；
- 通过后提交 App Review。

### 7.4 版本

- CFBundleShortVersionString 与 Android/package 同步（如 1.31.3）。
- CFBundleVersion 单调递增。
- 服务端 API 保持向后兼容，至少支持当前 App Store 版本。
- iOS 不能改 www/ 热修，紧急问题只能发新版。

---

## 8. App Store 素材

| 项 | 要求 |
| --- | --- |
| App 名称 | 甜途（30 字符内，确认商标可用） |
| 副标题 | 旅行计划与旅行记录 |
| 关键词 | 旅行,行程,计划,地图,游记,记录,相册 |
| 描述 | 突出计划→地图→记录→公开闭环，不夸大 |
| 截图 | iPhone 6.9 必需；6.5/6.7 如支持；5.5 如支持；不用 Android 截图 |
| 预览视频 | 可选 15–30 秒 |
| 图标 | 1024×1024 无 alpha |
| 隐私政策 URL | https://travel-notes.yuanabd.cn/privacy（需新建） |
| 支持 URL | https://travel-notes.yuanabd.cn/support（需新建） |
| 营销 URL | 可选 |
| 年龄分级 | 含 UGC，如实填（通常 12+） |
| 版权 | 甜途 |

截图顺序：首页/记录；计划+地图；地图选点/景区列表；旅行圈；详情相册/花销。

---

## 9. 发布、回滚与运营

- TestFlight 通过 → 提交审核 → 手动发布。
- 发布后 7 天 Phased Release。
- 监控：Crash Organizer/第三方崩溃、服务端错误、登录/上传失败、推送到达率。
- 回滚：App Store 不能回旧版，只能下架当前版本 + 发修复版；服务端保持兼容，必要时远程开关关功能；不要依赖 iOS 热更新。
- Android/iOS 共用服务端：API 变更兼容两端，数据库迁移先向后兼容，地图/推送/上传分别回归。

---

## 10. 分期计划

### P0 合规与可审核（2–3 周）

- Apple Developer / App Store Connect / Bundle ID；
- APP 备案补 iOS；
- 隐私政策、用户协议、支持页；
- 账号注销（API + 设置入口 + 数据清理）；
- UGC 举报/屏蔽用户入口；
- 注册页协议勾选；
- 隐私清单、Info.plist 权限文案；
- 审核演示账号与数据。

验收：法务/产品确认可提交；5.1.1/1.2 项都有入口。

### P1 iOS 壳与原生（1–2 周）

- @capacitor/ios + ios/ 工程；
- 签名/Provisioning；
- 相机/相册、SQLite 离线、本地通知；
- APNs/FCM（GoogleService-Info.plist、entitlement）；
- CORS/Cookie/ATS 联调；
- 启动屏/图标；
- TestFlight Internal。

验收：真机安装，登录/记录/上传/推送/离线可用。

### P2 iOS UI 适配（2 周）

- 安全区/底部 dock/键盘/手势；
- 地图选点、计划时间轴、相册查看器；
- 深色模式、动态字体、VoiceOver；
- 性能/内存/旧机型；
- iPhone SE/15/16 Pro Max 回归。

验收：无遮挡、无手势冲突、无键盘遮挡；截图可用。

### P3 外部测试/审核/发布（1–2 周）

- 外部测试；
- 素材/隐私标签；
- 提交审核、处理拒审；
- 手动发布 + 分期。

验收：App Store 上线，崩溃率/登录成功率达标。

---

## 11. 风险

| 风险 | 概率 | 应对 |
| --- | --- | --- |
| 4.2 Web 壳被拒 | 中高 | 强调离线/相机/推送/隐私锁；准备原生增强；审核备注 |
| UGC 1.2 被拒 | 高 | 举报/屏蔽/协议/审核先补齐 |
| 账号注销缺失被拒 | 高 | P0 必做 |
| APP 备案未覆盖 iOS | 中 | 腾讯云备案系统更新 |
| 隐私标签/SDK 不一致 | 中 | 按实际 SDK 清单填写 |
| WKWebView Cookie/CORS 登录失败 | 中 | 真机抓包，检查 SameSite/ATS/CORS |
| iOS 手势冲突 | 中 | 关闭返回手势/边缘隔离 |
| 照片 HEIC/上传失败 | 中 | 转 JPEG、压缩、重试 |
| 审核周期不可控 | 中 | 预留 2 周，先 TestFlight |
| 国内 UGC 资质 | 中 | 法务评估 ICP 许可证/文化经营许可 |
| 热更新违规 | 中 | iOS 不做 JS 热更 |

---

## 12. 新会话启动包

### 12.1 开场 Prompt

    项目：Travel-Notes（甜途），路径 F:\CodeFiles\Travel-Notes。
    当前线上 Android 1.31.3/build 117；iOS 尚未接入。
    请严格按照 docs/design/iOS-APP上线方案.md 执行 iOS 上线，不改 Android 现有行为。
    先做 P0：账号注销、隐私政策/用户协议/支持页、UGC 举报/屏蔽入口、隐私清单、
    Info.plist 权限文案、APP 备案核对；每完成一项跑 typecheck/lint/单测并提交。
    之后做 P1：@capacitor/ios、ios/ 工程、签名、APNs/FCM、TestFlight。
    UI 适配遵循方案第 5 节：安全区、键盘、边缘手势、照片、深色模式、VoiceOver。

### 12.2 第一轮读的文件

- docs/design/iOS-APP上线方案.md
- capacitor.config.ts
- package.json
- scripts/build-mobile.cjs
- app/layout.tsx
- lib/icp.ts
- lib/modules/offline/
- components/offline/PrivacyLockGate.tsx
- app/me/settings/page.tsx
- lib/modules/social/social.service.ts
- proxy.ts / lib/request-utils.ts

### 12.3 第一轮验收命令

    npm run typecheck
    npm run lint
    npm test
    node scripts/build-mobile.cjs
    npx cap sync ios

### 12.4 Definition of Done

- P0 合规项全部有入口、有后端、有测试；
- TestFlight Internal 真机跑通登录/计划/地图/记录/上传/推送/离线；
- App Store 隐私标签、截图、审核备注齐全；
- 提交审核并通过；
- 手动发布 + Phased Release；
- 服务端兼容当前 Android 版本。

---

## 附录：关键代码位置

- 无 ios/ 工程：仓库根目录；
- 无隐私/协议页：app/ 下无 privacy/terms；
- 无账号注销：app/api/ 无相关路由；
- UGC 后端：lib/modules/social/social.service.ts（reportPost、blockUser）；
- UGC 后台：app/admin/social/page.tsx；
- 备案：lib/icp.ts、components/IcpLicense.tsx；
- 权限/壳配置：capacitor.config.ts；
- 移动静态构建：scripts/build-mobile.cjs；
- CORS/Cookie：proxy.ts、lib/request-utils.ts、lib/auth-middleware.ts。
