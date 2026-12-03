# 高德地图 Key 平台说明与配置

> 2026-12-04 · 起因：拿到「Android 平台」Key 后确认它不能用于 WebView 的 JS API。
> 本文说明三种 Key 的分工、当前配置状态、以及各自怎么配；配错平台时高德会**静默返回 10009**，
> 地图白屏但控制台不报错，排查一次要很久，所以单独成文。

## 1. 平台分工（高德控制台一张 Key 只属于一个平台）

| 平台 | 用在哪 | 本项目的配置项 | 现状 |
| --- | --- | --- | --- |
| **Web端(JS API)** | WebView / 浏览器里渲染地图（AmapView、路线图、选点抽屉） | `NEXT_PUBLIC_AMAP_JS_KEY` + `NEXT_PUBLIC_AMAP_SECURITY_CODE`（构建期注入） | **未配置** → 线上走离线示意图 |
| **Web服务** | 服务端代理检索/逆地理（`/api/map/search`、`/api/map/regeo`） | `AMAP_WEB_KEY`（仅服务端） | 未配置 → 选点走本地城市表 |
| **Android 平台** | 原生 SDK（定位/原生地图插件，需接入 `com.amap.api:*`） | `AMAP_ANDROID_KEY` → 构建期注入 AndroidManifest `com.amap.api.v2.apikey` | **已配置**（`901c…b7a2`，与包名 `com.tiantu.app` + 签名 SHA1 绑定） |
| **iOS 平台** | iOS 原生 SDK | 暂无（项目未接 iOS 原生地图） | 未配置 |

关键区别：**Android Key 不等于 Web Key**。WebView 里的地图是 JS API，请求带的是浏览器 UA 和
域名来源，高德按 Web 平台校验；用 Android Key 会返回 `USERKEY_PLAT_NOMATCH`（infocode 10009）。

实测（2026-12-04）：

```bash
node scripts/check-amap-key.cjs 901c49abb2b5d9b3226902db11b797a2
# 接口返回: {"status":"0","info":"USERKEY_PLAT_NOMATCH","infocode":"10009"}
# ⚠️  平台不匹配 → 这个 Key 不是「Web服务」类型
```

## 2. 当前已完成的配置

1. `android/app/src/main/AndroidManifest.xml` 写入：
   ```xml
   <meta-data android:name="com.amap.api.v2.apikey" android:value="${amapApiKey}" />
   ```
2. `android/app/build.gradle` 的 `defaultConfig` 注入占位符：
   ```gradle
   manifestPlaceholders = [amapApiKey: (project.findProperty('AMAP_ANDROID_KEY') ?: System.getenv('AMAP_ANDROID_KEY') ?: '')]
   ```
   构建时通过 `$env:AMAP_ANDROID_KEY`（或 `-PAMAP_ANDROID_KEY=`）传入；未传时为空串，不启用原生 SDK。
3. 已验证合并后的清单：`com.amap.api.v2.apikey = 901c49ab…b7a2`。
4. `.env.example` 补齐三种 Key 的说明与占位。

> 说明：当前 App 尚未接入高德原生 SDK（地图渲染走 WebView + JS API，离线时走自有地图产物），
> 因此这条 meta-data 目前是「为原生能力预留」；接入原生定位/地图插件后即可直接生效。

## 3. 要让线上/App 出现真实高德地图，还需要两把 Key

### 3.1 Web端(JS API) Key（地图渲染必需）

1. 高德控制台 → 应用管理 → 我的应用 → 添加 Key，**服务平台选「Web端(JS API)」**；
2. 绑定域名白名单：`travel-notes.yuanabd.cn`、`localhost`（开发）；
3. 同时生成**安全密钥**（JS API 2.0 必需）；
4. 写入服务器 `.env`（构建期注入，改完要重建镜像）：
   ```bash
   NEXT_PUBLIC_AMAP_JS_KEY="<Web端 JS API Key>"
   NEXT_PUBLIC_AMAP_SECURITY_CODE="<安全密钥>"
   sudo docker compose build app && sudo docker compose up -d app
   ```
5. 生效后：旅行/计划地图切到高德实时图；选点抽屉可点地图取点；路线图显示编号点位 + 折线。

### 3.2 Web服务 Key（服务端检索/逆地理）

- 服务平台选「Web服务」；写入 `AMAP_WEB_KEY`（不进前端包）；
- 生效后 `/api/map/search`、`/api/map/regeo` 可用，选点抽屉的远端搜索/逆地理打开。

## 4. 诊断命令

```bash
# 判断一把 Key 属于哪个平台（无需配置，直接探 Web 服务接口）
node scripts/check-amap-key.cjs <key>
```

- `status=1` → Web服务 Key，可直接给服务端用；
- `infocode=10009` → 平台不匹配（Android/iOS/JS API Key），按上表配到对应位置；
- `10001/10003/10005/10044` → 无效/配额/IP 白名单/服务未开通。

## 5. 降级链（配不配 Key 都能用）

| 条件 | 表现 |
| --- | --- |
| 有 JS Key + 在线 | 高德实时地图（编号点位、路线、选点） |
| 无 Key / 离线 / 开关关闭 | 自有中国地图产物：城市级编号点位、路线图、3D 打卡旗与庆祝特效 |
| 服务端无 Web服务 Key | 本地城市表兜底（0 配额、离线可用）；远端搜索不可用 |

降级是**同一套 UI 组件**（`TripRouteMap` 自动选 `AmapView` 或 `TripOfflineMap`），不会出现两套交互。
