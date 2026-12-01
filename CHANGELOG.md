## [1.30.22] - 2026-12-01

> **体验优化一轮**：数据看板聚合下沉（首屏请求 22→3）、计划支持拖拽排序/滑天/快速添加/预算执行对比、
> 新页面无障碍与暗色回归清扫。已发版为 **1.30.22 / build 86**。

### Performance

- **看板聚合下沉**：`/api/dashboard` 新增 `totalExpenseCents / budgetCents / expenseCount / travelDays / monthly / previous`，
  服务端 2 条 SQL 完成；看板删除前端 N+1（逐本拉 `/api/travels/:id/expenses`）。首屏 `/expenses` 请求 **19 → 0**，API 总数 **22 → 3**，
  数字口径不变（¥2,906 / 4 笔 / 39 天 / 预算 ¥22,800，与 MySQL 手算一致）。聚合失败只丢聚合块、其余统计照常。

### Added

- **计划拖拽排序**：长按/抓手拖动重排，跨天拖到 Day 芯片即落到该天末尾；乐观更新 + 失败回滚 + 409 提示；键盘 ↑↓/←→ 可达。
  修复 move 接口 sortOrder「裸序号」撞号问题（改为目标天内最终插入位置，先插位再重排）。
- **左右滑切天**：横向滑动切换 Day（阈值 + 方向锁，不抢纵向滚动），tab 联动；与拖拽互斥。
- **快速添加**：天底部「＋ 快速添加一项」→ 时间段（上午/中午/下午/晚上，按当天行程推断）+ 模板（交通/餐饮/景点/住宿/自由活动），
  一键预填并打开编辑器。
- **预算执行对比**：Hero 显示「预算 ¥2,600 · 已排 ¥2,480 · 差 ¥120」+ 进度条，超支变红提示。
- 旅程海报/列表显示「N 天」（`/api/travels` 新增 `endDate` / `dayCount`）。

### Fixed

- 首页暗色 hero「打开旅程」对比度 1.68:1 → 4.81/7.4；首页「重要日子」卡 3.29/3.57 → 4.88/10.43；
  旅行圈照片点赞/收藏胶囊 3.64 → 5.9（新 `.m2-media-chip`）；看板暗色页脚 1.79/2.13 → 14.55/7.12（Footer 补字色，所有桌面页同修）。
- 首页嵌套两个 `<main>`；`/me`、`/circle` 缺 `main` → landmark/skip-link 告警清零。
- 我的页未读红点用未定义的 `var(--danger)` 静默失效 → `--m-danger`。
- 相册「当前口令 / 取自纪念日记录」显示本地日历日（此前显示 UTC 日期，差一天）。
- 协同文档未 seed 时 REST 写回未更新本地快照，导致「↑↓ 一秒后弹回去 / 新块看似不在行程里」。

### Verified

- tsc 0 · eslint 0 error · app vitest **1313 passed**（新增 70 例）· realtime 31 passed；
- axe 14 次扫描 **0 violation**（修前 4 条 serious）· 390/360/320/768 × 亮暗 42 格 0 横向溢出 · Tab 遮挡 0；
- Playwright 计划二次进入回归 5 轮通过；设计 token 检查由回退转为收敛并已收紧基线（288 处 / 合计 341 处）。

## [1.30.21] - 2026-12-01

> **线上严重 bug 修复 + 六处体验重做**：空间→计划二次进入失败、相册密码锁打不开两个线上 bug 根治；计划补全预算/交通/票务；
> 碎碎念绑空间并可点赞留言；旅行圈筛选与旅程页海报重做；数据看板推倒重来；首页入口合一、我的页精简。已发版为 **1.30.21 / build 85**。

### Fixed

- **空间 →「一起计划的旅行」二次进入失败（严重）**：`/space/plans` 列表与详情共用同一 pathname（详情靠 `?plan=`），
  App Router 不重挂载页面、旧代码只读一次 query → URL 变了页面不变，返回后再点进不去、只能刷新。
  现在 slug/planId 每帧从地址栏派生（pushState/popstate 订阅），换计划用 `key={planId}` 重建详情与协同连接；
  计划列表加 SWR 快照，返回立即可见旧列表。实测连续「进↔退」5 轮 5/5。
- **相册密码锁设置后打不开**：①失败退避锁在校验之前，输错一次（含逃生口）就锁 60s 且正确口令也 429 → 改为先校验、正确即清计数；
  ②兜底口令按 UTC 日期取，与纪念日卡片显示的本地日历日差一天 → 改为本地日历日并兼容旧写法；
  ③原生壳 Cookie 改 `SameSite=None; Secure`，解锁请求带会话 Cookie。清 cookie 重来 3 轮均能进。
- 碎碎念卡片页顶部返回键被系统状态栏盖住点不到：补 `m-safe-top`（返回键 top=58）。
- 碎碎念不带标签发布必 400（`tags=null`）。

### Added

- **计划补全预算与票务**：发起/编辑计划可填出发地、交通方式（飞机/高铁/火车/自驾/混合）与预算分项（交通/住宿/餐饮/门票）；
  交通块可填航班号或车次、出发/到达站、座位、票价（新增 `SpacePlanItem.detail` JSON 列）；
  详情显示票面摘要，转旅行记录时写入`票务：…`/`票价：¥…`与出发地交通方式。
- **碎碎念绑定空间 + 社交**：发布可选空间（默认当前空间）；同空间成员可见，登录用户可进详情、点赞、留言；
  新增 `/moments/detail?id=`、`GET /api/moments/:id`、`GET|POST /api/moments/:id/comments`、`MomentComment` 表。

### Changed

- **旅行圈筛选重做**：来源胶囊滑块（全部用户/我关注的）+ 排序药丸（推荐/最新/热门）+ 同行关系横滑 chips，吸顶不再失效
  （根因是 `.m-mobile-page` 的 `overflow-x:hidden` 让页面容器变成滚动容器，改 `overflow-x: clip`）。
- **旅程页「电影沉浸海报」**：4:5 竖版海报 + 16:9 剧照，封面全幅 + 渐变 + 衬线标题 + 票根角标，只展示最近 3 篇，其余收进「更多旅途」。
- **数据看板推倒重做**：概览玻璃卡（旅行/城市/天数/照片/花费）、近 12 个月出发节奏、年×月热力、城市分布、类型环形、最近动态；
  统一数据口径、移除 570KB 地图依赖、骨架/空态/暗色齐备。
- **首页四入口合一**：记忆笔/传照片/记花销/新旅程 → 一个「继续记录 / 开始记录」入口（有未归档直接进那条旅行）。
- **我的页精简**：去掉票据快捷区的「空间」入口，删除右上角三横线半屏抽屉，记录/设置入口改为页内常驻两段列表。

### Verified

- 二次进入 5/5、相册解锁 3/3；跨用户碎碎念 HTTP（同空间可见/留言、非成员 404/403）；计划票务转换后旅行详情可见；
- tsc 0 · eslint 0 error · app vitest **1243 passed** · realtime vitest **31 passed** · 390×844 亮/暗截图 + axe 0 violation（看板）。

## [1.30.20] - 2026-11-30

> **计划模块收尾 + 日期选择效率 + 票据抽屉遮罩**：补齐 P2 遗留（旧计划生成骨架、块照片上传、跨天排序归一、暗色转换卡），
> 日期选择器支持点年份/月份快速跳转，票据「调整票面」抽屉遮罩加深不再透景。已发版为 **1.30.20 / build 84**。

### Added

- **旧计划生成日程骨架**：没有天/块的老计划出现「生成日程骨架」按钮，按计划日期 + 规划输入调用引擎补空
  （已排好的天不覆盖、缺失的天补齐、空天补块）；无日期时按钮禁用并提示先补日期。
- **计划块照片上传**：块编辑器新增上传入口（图片 ≤12MB，服务端 Magic Number 校验 + 重编码去 EXIF），
  上传后自动挂到该块；原来的「从相册选择」保留。

### Changed

- **日期选择器**：点顶部「年份」→ 12 年/页面板（1900–2100，左右翻页），点「月份」→ 12 个月面板；
  纪念日/相册锁、旅行新建与编辑共享同一改进；原区间选择逻辑、键盘与 aria 不变。
- **暗色计划转换卡**：从暗玫瑰棕改为紫调夜色 + 樱花粉微光，暗色文字对比度 9.66:1 / 7.11:1。
- **票据「调整票面」抽屉**：遮罩加深（0.74 + 12px 模糊，暗色 0.84），不再透出下层页面；其它抽屉保持原样。

### Fixed

- 跨天移动块后其它块 sortOrder 未归一：现在事务内把源天/目标天重排 0..n-1，只对受影响块 +1 version。
- 实时物化把未填花销（null）写成 0，导致行数据与协同文档不一致、每次同步都让 version 抖动、首次进入计划后 PATCH 全 409。

### Verified

- 计划：regenerate 首次 created 3 天 10 项、二次 created 0/skipped 3；上传 201 + PATCH 200；move 返回 0..4 且版本只加一次；
  390×844 亮/暗截图 15 张，console 0 error。
- 日期面板：36 项交互 + 13 项边界 + 9 项旅行编辑内验证全过；跨年区间、闰年 2/29 截图。
- 抽屉：背后文字不可辨认（边缘能量 −97%），其它抽屉默认遮罩不变。
- tsc 0 · eslint 0 error · vitest 1219 passed · realtime vitest 30 passed。

## [1.30.19] - 2026-11-28

> **旅行计划升级为结构化协同行程**：新建旅行页沉浸式（隐藏底部 Tab、CTA 顶替底栏）、计划页状态栏修复、
> 规划引擎按天生成骨架、计划页重写为「天切换 + 时间轴块 + 块编辑器」、**Yjs 实时协同（同段文字双光标 / 在线状态 / 离线编辑）**、
> 一键把计划转成完整旅行记录并同时公开到旅行圈。已发版为 **1.30.19 / build 83**。

### Added

- **规划引擎**（纯函数）：目的地/出发地/日期/交通/节奏/兴趣/预算 → 天 × 时段块骨架（Day1 交通+入住+晚餐、末日返程、
  节奏 3/4/6 块、兴趣注入、预算分配、单日合并、1~30 天与跨月边界）。
- **计划结构化数据**：SpacePlanDay / SpacePlanItem / SpacePlanItemMedia / SpacePlanDoc / SpacePlanEvent / SpacePlanPresence，
  REST 全程行级 version 乐观锁（409 返回当前行）+ `/events?since=` 增量游标。
- **实时协同**（独立 realtime 服务 + Yjs）：同段文字双光标/远端光标名牌、块级「谁正在改」、在线成员头像；
  离线先写本地（y-indexeddb），联网 CRDT 自动合并；冲突时展示对方改动，可一键采用或保留。
- **计划 → 旅行记录深度转换**：按天生成 TravelDay、按块生成 ItineraryItem（时间/类型/地点/花销/备注），
  块照片按天生成 Memory；可同时公开到旅行圈（TravelPost），取消公开则下架；转换幂等。
- 新增 `POST /api/travels/[id]/publish` 控制公开/收回。

### Changed

- **新建旅行页沉浸式**：隐藏全局 Tab 栏，底部只留「开始记录」玻璃条并下移到原 Tab 位置（不再随滚动收起），页面底部占位 210→104px。
- **计划详情重写**：安全区头部 + Hero（目的地/日期/N 天/人数/进度/在线成员）+ 吸顶天切换 + 时间轴块 + 块编辑器 +
  出行清单 + 成员 + **页面最底部液态玻璃转换卡（樱花粉→晚霞红）**；动效沿用全站 motion token。
- **计划页状态栏修复**：`/space/plans` 不在 `.space-route` 壳里导致返回栏与「编辑计划信息」压住系统时间栏，统一补 `m-safe-top`。

### Fixed

- 自研 Prisma adapter 未处理 Bytes 参数，导致 `SpacePlanDoc.state`、`PostImage.data` 被写成 base64 文本（双重编码），Yjs 快照无法 applyUpdate。
- 旅行 visibility 写入时未同步 `isPublic`，造成「转了私密仍可见 / 公开了列表看不到」。
- 转换出的记忆默认 SPACE，公开旅行后圈内只看得到封面；现在公开时同事务把这些计划回忆一起公开、收回时一起降级。

### Verified

- 引擎 33 例、协同 13 例、转换/公开 35 例；全量 vitest **1212 passed**；tsc 0 · eslint 0 error。
- 真实 HTTP：转换 46/46（3 天 10 项 3 回忆 2 照片 → 公开 → 非成员可读文章；收回 → 404）；
- 双账号协同：同段 Y.Text 14ms 互达、presence 13ms、远端插入符与块级「正在改」、离线写→联网 5s 内同步、409 冲突提示。

## [1.30.18] - 2026-11-28

> **体验精修**：我的空间 / 旅行计划 / 新建旅行 / 相册四个模块加入统一的动效语言与页面切换编排，
> 相册做出真实的书本开合、折角翻页、连翻惯性、3D tilt 与长按放大。已发版为 **1.30.18 / build 82**。

### Added（动效语言）

- 新共享动效 token `app/motion-tokens.css`：三档时长（140/220/360ms）+ 三条缓动 + 位移 12px + 错峰 60ms，全模块复用。
- 空间侧：`space-motion.ts`（常量 + reduce 位移归零）、`SpaceReveal`（滚入一次渐显/错峰）、`SpaceSheetGroup`、`SpacePlanSkeleton`。
- 相册侧：`BookOpenChoreography`（开合三段式）、`BookFilmstrip`（缩略图胶片条）、`useFlipInertia`、`usePressZoom`、`app/album-motion.css`。

### Changed

- **我的空间 / 旅行计划**：列表→详情共享元素感（Hero 同色放大淡入）、统计数字 count-up、Hero 视差 ≤12px、
  区块滚入渐显、计划状态胶囊 `layoutId` 滑动、勾选划线动画、进度 `scaleX` 补间、抽屉分组错峰、
  返回比进入轻一档（140ms 淡出后切路由）。
- **新建旅行**：进场分层错峰（顶栏→卡片→CTA）、返回/创建成功反向离场后再跳转、
  花销/更多信息用 `grid-template-rows` 做无跳变折叠、校验失败抖动 + 滚动聚焦、城市联想 combobox 无障碍导航、
  CTA 三态（呼吸/扫光、禁用去饱和、提交中不定进度条）、键盘让位用 `--tn-kb`、成功玻璃遮罩 + 勾 spring；
  记录页重做（照片插入光环、心情按压、提交进度、成功淡出）；顺带修复中文 slug 打不开记录页的旧 bug。
- **相册**：书本开合三段式（封面上抬侧倾 → 绕书脊 −158° → 扉页扫光 → 内页 scale .968→1），关闭完全逆向；
  折角翻页配书脊谷/页边渐变/斜光扫过/落定回弹；620ms 内 ≥3 次进入连翻惯性（560→308ms）；
  桌面 3D tilt（≤4°/6°）、长按 420ms 以按点为原点 scale 1.62、胶片条 layoutId 指示器 + 点击绝对跳页；
  画册⇄像素⇄银河 整屏交叉淡入 + 缩放 0.992→1，切走再回来原位续读。

### Fixed

- `ArtFlipBook`：`disposedRef` 在 StrictMode 挂载→卸载→再挂载后永久为 true，导致开发环境整本画册空白（0 高）。
- `TravelBook`：深链 `/album?book=<key>` 的守卫在目录到达前就置位，导致深链永远打不开。
- 记录页中文 slug 被二次 encode 导致「旅行不存在」。

### Verified

- 动效期间帧率：空间详情滚动 p50/p95 16.7/16.8ms（≈60fps）；相册单页翻页 p95 16.8ms、7 连翻 p95 33.4ms
  （A/B 关掉本轮装饰层仍相同 → 瓶颈是 vendored page-flip 在 dev 的重绘）；新建旅行折叠 p95 33.4ms 单帧补帧。
- reduce-motion 全量兜底（无位移/无缩放/无 tilt，仅淡入或直切）；键盘 ←/→/Esc、焦点回收、aria-live 已测。
- tsc 0 · eslint 0 error · 空间/相册/新建旅行三域 console 0 error。

## [1.30.17] - 2026-11-27

> **本地优先（local-first）**：图片/相册本地先存再传云端；页面有本地数据就直接读本地、不转圈；
> 旅行圈先出缓存的 10 篇、边读边后台缓存；首页顶栏只留搜索；首页下滑减少 75% 的每帧重栅格化。
> 已发版为 **1.30.17 / build 81**（Web 端与服务端同步部署）。

### Added

- **本地优先读取层** `lib/modules/offline/local-first.ts` + Web 端 IndexedDB `web-cache.ts`：
  · 本地 fresh（首页 5min / 列表 60s）→ 立即出内容，在线且非省流量才后台静默校准；
  · 本地 stale（≤24h）→ 立即出内容 + 后台拉取，顶部一个极轻「更新中」chip；
  · 超期 / 无本地 / 校验失败 → 才走网络（此时才骨架屏），失败退回本地并标离线；
  · 信封 `{v, updatedAt, data}` 做结构版本校验，云端返回不合契约拒绝写；
  · 账号命名空间隔离（`lf:acc:<userId>:`），登出/换号清三层（内存 + localStorage + IDB）。
- **旅行圈预缓存**：打开 /circle 先渲染本地最近 **10 篇**（Web 走 IDB/localStorage 兜底，原生复用 SQLite social_post）；
  后台拉最新一页并温和合并（新文章插顶但滚动位置不跳）；读第 N 页时预取 N+1（最多 1 个 inflight、离线/省流量跳过）；
  缓存上限 60 篇 / 3MB、下线（404/私有）自动剔除、schemaVersion 不符整份丢弃；状态条「已缓存 N 篇 · 后台更新中」。
- **媒体读取本地优先**：`RemoteImage` 新增 `mediaId`，原生端优先用本地文件（原图优先，列表优先 320px 缩略图），
  缺失（被 LRU 清理）自动回退远端变体链；未上传的离线照片也能显示；file:// 统一过 `convertFileSrc`（修 Android WebView 不能加载 file:// 的隐患）。
  相册墙 / 画册 / 旅行相册 / 照片牌堆 / 旅行圈封面全部接上。

### Changed

- **首页顶栏只留搜索**：移除明暗主题切换与「三条横线」菜单（含抽屉组件及其懒加载预热代码）；
  主题切换的正式入口在「我的 → 设置 → 外观 · 深夜模式」，功能不丢。
- 首页背景从 `background-attachment: fixed`（滚动时每帧整屏重栅格化）改为固定定位图层，只栅格化一次；
  实测每帧重栅格瓦片 3.8 → 0.97（−75%）、栅格化耗时 573.8 → 242.8ms（−58%），逐像素对比差异 0.003%。

### Verified

- 断网实测（390×844，拦截全部 `/api/**`）：/travel 有缓存 789ms 出内容（DCL 后 303ms）、无缓存 964ms 进错误态不白屏；
  首页在线 383ms / 断网 227ms 出内容且**无骨架**；恢复网络 IDB updatedAt 3.9s 内前移；省流量模式 0 请求；换号旧缓存不串号。
- 旅行圈：离线重开 445ms 出 10 篇、0 请求；恢复网络新文章 85–96ms 出现且锚点位移 0px；容量收敛 60 篇；下架/脏版本/账号隔离全部验证。
- 媒体：原生模拟（假 SQLite/Filesystem）4 张本地命中 + 1 张被清理自动回退远端，console 0 error；新增 21 个单测。
- tsc 0 · eslint 0 error · vitest 新增 64 例全绿 · token 指标未回退。

## [1.30.16] - 2026-11-27

> **真实液态玻璃**：新建旅行页与底部 Tab 栏不再是"白板"，背景换成模糊晚霞 + 云朵，
> 玻璃只把背景磨一遍（真实 backdrop blur），并带 3D 悬浮与内高光。已发版为 **1.30.16 / build 80**。

### Added

- 新共享玻璃语言 app/glass.css：.lg-scene（晚霞云朵背景）/ .lg-clouds / .lg-cloud-band /
  .lg-card（tint 渐变 + rim 亮边 + 内高光 + 双投影 + backdrop blur(22px) saturate(180%)）/
  .lg-card--float（perspective 3D 轻倾斜 + 5.6s 慢浮动）/ .lg-chip / .lg-action；亮暗两套 token。
- 新建旅行页（/travel/new）整体重构：晚霞云朵固定背景（两层云 54s/78s 反向漂移）、
  玻璃悬浮返回栏、五张错峰 3D 悬浮玻璃卡（去哪 / 什么时候去 / 名字 / 旅途花销 / 更多信息）、
  玻璃输入行（聚焦 accent 细环）、底部悬浮玻璃 CTA 条（让开 Tab 与中央 FAB 与键盘）。
- 底部 Tab 栏改为悬浮玻璃胶囊：云带画在玻璃**下面**（先渲染、z-index 更低）作为 backdrop 内容，
  玻璃层唯一 backdrop-filter blur(26px) saturate(180%) + rim + 内高光 + 双投影；选中态玻璃胶囊 + 主色图标；
  中间「+」完整浮在胶囊上方（修过的那条 z-index 层级保持）。

### Fixed

- 修掉 CSS 管线去重坑：同时手写 backdrop-filter 与 -webkit-backdrop-filter 会被 LightningCSS 合并到只剩
  前缀版，Chromium 不认 → 玻璃静默变成半透明白板。现在统一只写标准属性（前缀交给管线补）。

### Verified

- 新建旅行页 390×844 亮/暗截图：5 张卡 backdrop-filter 实测 blur(22px) saturate(1.8)，滚动时返回栏贴顶不白条，
  placeholder/正文对比度亮 5.05/10.53、暗 5.22/8.31；城市联想、日期面板、花销、CTA 全通；
- Tab 栏：navBG 透明、胶囊圆角 28px、「+」露出 22px 且 elementFromPoint 命中按钮、6 条路由无横向溢出；
- tsc 0 · eslint 0 error · token：hexColor 61→59、lucideImport 84→82、rawGradient 53→52、fontSize 145→124（收敛）。

## [1.30.15] - 2026-11-27

> 「我的空间」支持**上传自定义背景图**：主图铺满空间详情 Hero，方形缩略图显示在「我的」页空间左侧小图标；
> 列表卡片封面同样使用这张图；不设置时仍是五类空间的类型渐变。已发版为 **1.30.15 / build 79**。

### Added

- **空间背景图**（空间设置 → 背景图）：空间主人可上传 JPG/PNG/WebP（≤12MB），
  服务端用 sharp 自动转出两张 webp：主图 1600×900（Hero，cover 裁切）+ 方形 360×360（「我的」页图标，等比例缩放居中裁切）；
  支持「更换图片」「移除」（移除即回到类型渐变）。
  API：POST/DELETE /api/spaces/[id]/cover（仅 OWNER；multipart 上传，12MB 上限，非图片拒绝）。
- 新增 Space.coverUrl / Space.coverThumbUrl 两列（迁移 20261127020000_add_space_cover）。

### Changed

- 空间详情 Hero：有背景图时 = 用户照片 + 一层类型色薄纱（照片明显可见、文字仍是深色主题色，对比度不掉）；
  没有图时仍是原来的类型渐变。
- 空间卡片封面、「我的」页空间小图标：都优先使用上传的图片（cover 裁切，不会拉伸变形）。
- 上传/移除后**设置面板不再被刷新打断**（后台静默刷新，不退回骨架屏）。

### Verified

- 端到端真实上传（Playwright 文件选择）：`has-photo` 生效、接口返回 coverUrl/coverThumbUrl、
  「我的」页图标 src 为方形缩略图、移除后回退渐变、再上传恢复，全程 sheet 保持打开、console 0 error；
- tsc 0 · eslint 0 error · token 门禁 0 新增（fontSize 保持 144）。

## [1.30.14] - 2026-11-27

> 「我的空间」全面升级：五类空间各自独立配色、空间详情与列表整体重构、顶部返回栏修复状态栏遮挡、
> 空间内新增**旅行计划**（多人一起规划 + 共享清单 + 一键转旅行记录）；旅行圈新增「全部用户 / 我关注的」两级切换。
> 已发版为 **1.30.14 / build 78**，Web 端与服务端数据库同步部署。

### Added

- **空间旅行计划**（新表 SpaceTravelPlan + 迁移 20261127000000_add_space_travel_plans）：
  在空间里发起下一次出发（标题/目的地/起止日期/预算/备注/状态），**共享清单**可勾选
  （待办/打包/想去的地方，记录 doneBy/doneAt 支持多人并发），点开可看详情；
  「把计划变成旅行记录」一键生成旅行草稿（回填 convertedTravelId，幂等）。
  API：GET/POST /api/spaces/[id]/plans、GET/PATCH/DELETE .../plans/[planId]、POST .../convert；
  权限沿用空间角色（VIEWER 只读，跨空间 planId 一律 404）。
- **旅行圈两级来源**：「全部用户」（推荐/最新/热门三种排序）与「我关注的」（只显示关注的人发布的）
  改成一级切换；关注为空时给出「去关注喜欢的旅行者」的引导。

### Changed

- **五类空间独立配色**（COUPLE 玫瑰 / FAMILY 琥珀 / FRIENDS 湖蓝 / SOLO 暮紫 / OTHER 苔绿）：
  重做 [data-space] 亮暗两套变量 + Hero 渐变角度 + 类型徽标/统计数字/票根/空态 CTA 统一取主题色；
  OTHER 从原「灰砂兜底」升级为独立苔绿，和 SOLO 紫明确区分。
- **空间详情页整体重构**：Hero（类型徽标 + 空间名 + 成员 + 邀请/设置）→ 统计条（旅程/相册/回忆/成员）
  → 一起记录的旅行（横向封面卡，无图时用主题渐变票根）→ 一起经营的相册（封面网格）
  → 最近的共同回忆 → 成员 → 空间动态 → **一起计划的旅行**；滚动折叠栏、状态栏安全区一并修好。
- **空间列表/卡片重构**：眉标 + 衬线标题 + 创建/邀请码入口，卡片含类型 chip、封面、成员头像与统计，
  列表按共享空间分组、桌面端两栏。

### Fixed

- **空间页顶部返回栏压在系统状态栏下**：列表页/详情 Hero 改用安全区 token
  （--m-safe-top / m-safe-top-16），原生壳的「加载中 / 无权限 / 404」平铺态补 .space-route 安全区壳。

### Verified

- 空间：390×844 五类空间亮/暗矩阵截图 + 1280 桌面，scrollWidth === innerWidth，console 0 error；
  状态栏 47px 模拟下页头/返回键均未压状态栏；tsc 0 · eslint 0 error · 我域 token 0 命中。
- 计划：真实接口 21/21 用例通过（建计划→清单勾选→状态→转换→幂等→删除→IDOR 404），
  UI 勾选 2/6→3/6、转换后「已转成旅行记录」态正确；vitest 115 文件 / 1057 用例全绿。

## [1.30.13] - 2026-11-27

> 全站文案瘦身：删掉「解释机制 / 教用户怎么操作」的说明性文字（移动端 + Web 端共 60+ 处），
> 页面只留标题、数据、按钮与一行空态引导。已发版为 **1.30.13 / build 77**，Web 端同步重新部署。

### Changed（文案，不改逻辑）

- **票据**：删掉「可调整票面：改完只影响展示（票面是纪念卡，不改旅程本身）」「票面是纪念卡：这里只改展示…」
  「每完成一段旅程，票据会自动归档到这里」「完成并归档一段旅程后，系统会自动为你生成…」；
  编辑面板字段提示精简成「如 CA 204」这类纯示例；Web 端删掉吊绳页的整段导语与「票面由旅程自动派生…」脚注。
- **旅行详情**：删掉「安排行程、上传照片、记一笔花销，都会出现在这里」「直接记一笔就会自动开第一天…」
  「把这次旅行的照片传上来，画册会自动排版」「补一个日期，就能按天安排行程」「点任意照片进入沉浸相册」
  「默认只记账、不分摊。…才会计算总额、人均…」「AA 结算会按这里的付款人 + 同行者名单分摊」
  「提示：这本旅行还没有日期…」「留空并点「清空预算」可取消预算」等。
- **相册**：删掉「点击照片，留下你的留言」「点击照片预览大图 · 留言仅与当前照片绑定」
  「双指缩放 · 拖拽平移 · 双击复位」「点击右半页或按 → 翻页 / 左右滑动翻页」等交互说明；
  Web 画册墙删掉「卡片会随指针倾斜，点开是沉浸式相册」等。
- **其它**：旅行圈/收藏/通知的空态长句压成一行；设置页删掉「定期更换密码有助于保护账号安全」
  「修改用户名需要验证当前密码」「设置纪念日开始日期，旅行地图页面将自动计算天数」等；
  相册解锁页删掉口令机制说明段；下载页删掉「无需回到这里下载」「建议在 Wi-Fi 下下载」等。
- **保留**：按钮/字段名/栏目名、表单校验与错误提示、加载与骨架文案、数据类文字（日期/天数/张数/金额/版本）、
  aria-label 与 sr-only、空态的一行引导 + CTA、Onboarding 引导、权限/访客状态说明。

### Verified

- 生产构建 + 新起的 3112 服务巡检：移动 390×844 14 个页面、Web 1440×900 6 个页面，
  **无 console 报错、无「只影响 / 会自动 / 提示：」类残留、无标题下空一条或只剩图标行的空壳**；
- tsc 0 · eslint 0 error（13 条既有 warning）· token 继续收敛（fontSize 156→144）。

## [1.30.12] - 2026-11-26

> 旅行详情顶部改成**堆叠相册**（左右滑动切图）；详情页去掉底部主导航、只留悬浮 dock，
> dock 下滑自动收起、回到顶部再滑回；修掉底部导航中央「+」被玻璃层糊住半个的问题；
> 票据夹改一行一列、整张票完整展示。已发版为 **1.30.12 / build 76**。

### Changed

- **旅行详情顶部 = 堆叠相册**（复用 `components/mobile/StackedGallery`，新增 `aspectRatio` 参数）：
  照片堆叠展示、左右（或上下）滑动切换、点点位跳转；点当前卡或右上「全屏查看」进沉浸查看器。
  标题/张数徽标/全屏按钮显式抬到 z-110（堆叠卡自身 zIndex 到 100，否则会被压在图片下）。
  单张照片时退化成一张（仍可点开全屏）。
- **旅行详情页不再挂底部主导航**（`LayoutContent` 对 `/travel/[slug]` 不渲染 `MobileBottomNav`）：
  底部只保留「记一笔 / 传照片 / 记花费 / 票据」这条悬浮 dock —— 两块底栏叠在一起太挤，
  也避免 dock 被主导航压住。滚动行为：下滑时 dock 整块向下滑出（translate-y-130% + 透明），
  页面回到顶部（scrollY ≤ 8）再自动滑回来。
- **票据夹一行一列、整张票完整显示**：不再用 4:3 缩略卡两列并排（真机反馈"只能看到一半"），
  改单列直接渲染完整登机牌/高铁票/纸质票；底部留出主导航高度，最后一张票不会被导航遮住。

### Fixed

- **底部导航中央「+」被白色底板盖住半个**：玻璃层是 nav 里的 absolute 第一层，
  定位元素永远画在非定位内容之上 → 内容层（.m2-tab-grid）被糊在半透明玻璃下面。
  现在把内容层显式抬到玻璃层之上（z-index:1）、FAB 自身再抬一层，
  圆从 46→48px，双层描边（页面底色 4px + 极淡线 1px）把它从导航里"托"出来。

### Verified

- 真机视口 390×844：详情页无底部主导航、dock 位置=安全区+10px、下滑 opacity→0 / 回顶 opacity→1；
  堆叠相册触摸左滑 1/6→2/6、右滑回 1/6（CDP 派发真实 TouchEvent）；标题/徽标/全屏按钮压在图片之上；
- 票据夹：3 张票全部单列完整渲染（x 坐标全为 18），最后一张底边 659 < 导航顶 779（不重叠）；
- tsc 0 · eslint 0 error · token 无新增。

## [1.30.11] - 2026-11-26

> 登录页恢复 MP4 高清（去掉樱花粉朦胧层）；Web 端进入「Ink & Ivory」桌面主题：
> 吊绳票据时间线、3D 卡片相册、桌面首页重做 + 性能优化；地图文章封面修复。
> 移动端视觉零改动。已发版为 **1.30.11 / build 75**；Web 端随服务端部署同步上线。

### Web（桌面 ≥1024，独立设计主题）

- **桌面首页重做**：新增 `components/web/home/InkHome.tsx` + `ink-home.css`（56–72px 衬线
  hero、玻璃足迹面板、12 列不对称四区块），并接入 shadcn 的 spotlight / bento-grid；
  性能：hero 去掉 250KB 背景大图（LCP 元素改为 H1）、首屏图片 365KB→68KB、
  地图/弹幕/装饰延后到 idle —— 实测 LCP 1092→768ms、FCP 980→768ms、CLS 0.0008→0.0005。
- **票据吊绳时间线**：新增 `components/web/tickets/**` —— 一年一根吊绳、木夹子夹票、
  票上方吊牌「日期 · 目的地 + 旅程标题」，复用票面插画与 3D 悬浮，点开是大票浮层
  （Esc / ←→ / 焦点圈定），票多时横向滚动延展；彻底替代移动端的堆叠收纳。
- **3D 卡片相册**：新增 `components/web/album/**` —— 卡墙 hover 3D 倾斜 + 指针高光，
  展开是真 3D 牌堆（拖牌翻页 / F 扇形摊牌 / 键盘导航 / 缩略图轨道），封面懒加载。
- **文章封面修复**：桌面文章页原来只铺 4 列小图且未渲染 cover 链路 → 新增 `cover.ts`
  逐级回退 + `TravelCoverHero`（16:7 大封面）；地图城市弹层/省份面板改用 `CoverThumb`
  （URL 归一化 + 变体回退 + 图标兜底），不再因 next/image 未配置而白屏。
- 移动端（<1024）视觉与行为一个像素未改；shadcn spotlight/bento 未引入任何新依赖。

### Fixed

- **登录页视频高清**：`components/login/LoginDoor.tsx` 删掉两层全屏粉白/粉紫遮罩
  （原来把 2.8MB 的 `clover.mp4` 盖成一片朦胧），MP4 原片显示；桌面登录列改为暖象牙
  玻璃面板、页脚改局部深色玻璃铭牌（对比度 8.95:1 / 10.27:1），不再遮挡视频。

### Verified

- Web：Playwright 1440/1280/1024/1920 亮暗 + 390 回归（票据 0.385% 像素差、全在插画动画区）；
  相册 31/31、票据 25/25 交互用例通过；axe 我域 0 violation；tsc 0 · eslint 0 · token 我域 0 命中。
- 移动：390×844 登录页视频高清 + 页脚可读；移动端票据/画册/首页与改动前一致。

## [1.30.10] - 2026-11-26

> 票据视觉大改：16 套四季×时段**插画式动态背景**（不再写「春 · 清晨」）+ 3D 悬浮；
> 票据夹可按旅程筛选、票面**跨设备同步**；画册封面卡「手指捏住」3D 倾斜高光；
> BoardUI 的 theme-toggle / switch **真装**（react-aria）。已发版为 **1.30.10 / build 74**。

### Changed

- **票面插画（替换季节文字）**：新增 `components/mobile/ticket/TicketScene.tsx`，用分层
  CSS/SVG 画 16 套天光 —— 春（花枝/花瓣飘落/露水高光）、夏（浓叶冠层/光斑/热浪）、
  秋（银杏枫叶/金色斜光）、冬（枯枝积雪/雪粒）；时段靠光源位置/云带/星月灯火区分
  （清晨低角柔光薄雾、正午顶光放射束、黄昏暖橙紫+飞鸟、夜晚深蓝+月牙星点+灯火）。
  纯 CSS 动画、无 canvas rAF，`prefers-reduced-motion` 下静止；登机牌整卡铺画+深色 scrim，
  高铁票头改实色青绿+插画小窗，纸质票顶部 40px 天光带（优先保证文字对比度 ≥4.4）。
- **票据 3D 悬浮**：新增 `TicketTilt.tsx` —— 鼠标跟随/触屏按住（>6px 才算手势）倾斜 ≤7°，
  分层 translateZ 视差（插画 0 / 正文 20 / 票根 30 / 高光 46），radial 高光跟随指针
  （soft-light/screen 混合），票根 `BOARDING PASS` 用 mix-blend-mode 做 knockout 贴纸；
  松手弹簧回正，拖拽后吞掉 click，reduced-motion 不挂手势。
- **票据夹按旅程筛选**：`/tickets?travel=<slug|id>`（旅行详情 dock 的「票据」与票据揭晓的
  「收进票据夹」都带上它），顶部显示「只看《旅程》的票」+「查看全部」。
- **票面跨设备同步**：Travel 新增 `ticketOverride` JSON 列（迁移
  `20261126000000_add_travel_ticket_override`），新增 `PUT/GET /api/travels/[id]/ticket`
  （白名单净化 + guardTravelWrite），`/api/travels` 一并下发；票据夹以服务端为准、localStorage
  兜底，保存/恢复默认都会回写云端，换设备打开票面一致。
- **画册封面卡「手指捏住」**：新增 `components/album/thumb/TiltCoverCard.tsx` —— 拖动时
  3D 倾斜 ≤10° + scale(1.02) + 高光跟随（`mix-blend-mode: screen`），松手欠阻尼弹簧回正；
  纵向/滚动手势不接管，点击 <6px 仍打开画册；桌面 hover 轻倾斜；reduced-motion 全关。
- **BoardUI 真装**：`react-aria-components` + `@remixicon/react` 已安装，BoardUI 的
  `theme-toggle` 接到首页顶栏（44×44）、`switch` 接到设置页「外观 · 深夜模式」；
  只通过 `app/boardui-scope.css` 在组件容器内做 token 作用域映射，**全局 --m-* 体系零改动**；
  首页首屏新增 react-aria chunk 43KB raw（≈14KB gz）、remixicon 被 tree-shake，APK 仅 +32KB。

### Verified

- tsc 0 错 · eslint 0 error · 设计 token 整体收敛（fontSize 171→157、magicRadius 8→6、
  rgba 59→58；新文件 0 命中）；
- 票据：16 套插画图鉴截图、文字对比度实测 4.39–19.3、3D tilt 半程/回正截图、reduced-motion 静止；
- 票据夹：`?travel=` 只显示 1 张并可「查看全部」；清空 localStorage 后 reload 仍显示云端
  覆盖（G8888 高铁 FOC→HGH）；PUT/GET/list 全 200；**服务端已部署**（迁移已应用、列已建）；
- 画册：触屏捏住 rx/ry≤10°、高光 0.9、松手回正、纵向滚动不接管、点击仍开画册；
- BoardUI：首页 ThemeToggle 44×44 切换暗色并持久化、设置页 switch aria-checked 翻转；
- 生产 APK：versionCode 74 / versionName 1.30.10 / 同证书 / 15,650,306 B。

## [1.30.9] - 2026-11-26

> 票据可编辑、AA 用真实同行者名单、旅行详情页悬浮 dock、设置页深夜模式开关、
> 预算进度 Meter、修掉一个 dev 下弹层秒关的老问题。已发版为 **1.30.9 / build 73**。

### Added

- **票据「调整票面」**（`components/mobile/tickets/TicketEditSheet.tsx`）：票据夹每张卡
  右上角「调整」→ 底部面板，可改交通方式（机票/高铁/火车，票号前缀与座位格式联动）、
  出发地、到达地、航班号/车次、出发时刻、座位、检票口；面板内含实时票面预览，
  保存写 localStorage 覆盖层并立即重算整条票面链；「恢复默认」清空覆盖。
- **旅行详情页悬浮 dock**（`components/ui/floating-dock.tsx`，取自 `@aceternity/floating-dock`
  的注册表实现，图标改走项目 Icon、**不引入 @tabler/icons-react**）：记一笔 / 传照片 /
  记花费 / 票据 四个动作，悬停放大 + 气泡标签，触控 58×48，滚动自动收起，
  位于底部导航之上（实测重叠 0px）。
- **设置页「外观 · 深夜模式」**（`components/ui/switch-button.tsx`，取自
  `@kokonutui/switch-button`）：接全站既有 `localStorage.theme` + `html.dark`，
  role=switch，太阳/月亮形变 + View Transitions 扩散，reduced-motion 下瞬时切换。
- **预算进度 Meter**（`components/mobile/BudgetMeter.tsx`）：按 BoardUI `meter` 的规格
  本地实现（role=meter + aria-valuemin/max/now/valuetext、label/数值行、四档 tone、
  transform 缓动填充），替换旅行总览原来的裸进度条，并按占用比例给
  绿（<80%）/ 琥珀（80–100%）/ 红（超支）三档语义色与「还剩/超出」说明。
- **AA 更准**：`/api/travels` 现在下发 `companions`（服务端已部署），首页归档后弹出的
  账单牌堆按真实同行者名单分摊，不再退化成「付款人 ∪ 我」。

### Fixed

- **dev 下条件挂载弹层被返回键秒关**（`hooks/use-close-on-back.ts`）：React StrictMode
  的 effect 双调用让 cleanup 里的 `history.back()` 落在第二次 mount 之后，把刚打开的
  「记一笔」抽屉顶掉。改为 `setTimeout(0)` 延迟回退 + 下次 setup 取消并复用历史项；
  导出 API 与嵌套栈语义不变，生产构建行为不变。

### Verified

- tsc 0 错 · eslint 0 error · 设计 token 无新增命中（charIcon 4→3、rawGradient 58→57）；
- 票据编辑：改交通方式 → 票号 TN→G、座位自动换格式，保存后 localStorage 覆盖 + 票卡即时更新，
  reload 仍生效，恢复默认回派生值，点「调整」不触发旅程跳转；
- 账单：mocked `/api/travels` 带 3 位同行者 → 牌堆显示「3 人同行 · 每人 ¥666.67」，
  单笔人均 ¥166.67（此前只按付款人算）；
- dock：390 宽下 4 个动作 58×48、与底部导航重叠 0px；switch：`aria-checked` 翻转且
  `theme` 跨刷新持久化；生产构建冒烟（next build + start）全绿、console 0 error。

## [1.30.8] - 2026-11-25

> 旅程归档后接着弹「账单费用卡片」：账本里**每一笔花销一张卡**，屏幕中央牌堆叠放，
> 左右滑动逐张查看，卡底银色涂层可**刮开**看 AA 人均/付款人/备注。
> 已发版为 **1.30.8 / build 72**。

### Added

- **费用卡片**（`components/mobile/expense/ExpenseCard.tsx`）：参考 "Gift card scratch
  interaction" 的礼品卡形态 —— 高饱和分类色卡面（交通红 / 住宿紫 / 餐饮橙 / 门票蓝 /
  购物玫红 / 其他灰）、左上「甜途 · 分类」+ 旅程名、右上分类图标、中间超大金额
  （¥1,500）、下面「11月18日 · 15:20 · 备注」，底部一条金属质感涂层。
- **刮开涂层**：canvas 画金属渐变，手指擦除（destination-out），累计擦过 150px 自动
  整层淡出，露出「3 人同行 · 付款人：阿岚 · 备注：洱海边民宿 2 晚」；键盘可聚焦回车揭开。
  与卡片拖拽互不抢手势（涂层内手势归涂层，卡面其余区域才拖动）。
- **账单牌堆**（`ExpenseDeck.tsx`）：所有卡片 3D 扇形叠在屏幕中央，顶卡可左右拖拽
  （跟手 + 3D 倾斜，越过 84px/速度阈值切换，左右方向有语义），底部显示
  「共 N 笔 · ¥总额」「K 人同行 · 每人 ¥X」、页码点、上一张/下一张与「查看这段旅程」。
- **自动弹出**：首页「完成归档」→ 票据揭晓 → 关闭票据后自动拉这次旅途的账本并弹出牌堆
  （没有记账则什么都不弹）；顺序刻意做成「票据 → 账单」，且首页刷新延到牌堆关闭之后，
  否则骨架屏会把刚挂上的牌堆一起卸载。
- **可再次翻看**：旅行详情「总览 · 花销」新增「费用卡片」入口（有花销时出现）。
- 派生逻辑（`lib/expense-card/derive.ts`）：一笔一张卡、金额从大到小排序（第一张就是
  这趟花得最多的那笔）、AA 参与人 = 同行者 ∪ 付款人（首页拿不到同行者时退化为付款人 ∪ 我）、
  时间缺失时用旅程开始日兜底。
- 新增开发预览页 `/dev/ui/expense-cards`（3 人同行 / 单人两套数据）。

### Verified

- tsc 0 错 · eslint 0 error · 设计 token 无新增命中（新增文件 0 处）；
- Playwright（390×844 触屏）：完成归档 → 票据 → 关闭 → 牌堆出现（4 张卡、¥2,708、
  3 人每人 ¥902.67）→ 触摸左滑切到住宿 ¥620 → 刮涂层露出「3 人同行 · 付款人：阿岚 ·
  备注：洱海边民宿 2 晚」；全程无 console/pageerror。

## [1.30.7] - 2026-11-25

> 画册阅读器「翻页手感」专项：不再只有"从书页角折起来"，手机上随手左右滑就能翻页，
> 拖拽/翻页全程有跟手位移、台面抬起、阴影加深与落定回弹。已发版为 **1.30.7 / build 71**。

### Changed

- **随手左右滑翻页**（`BookReader`）：page-flip 原有的手势模型只认"从书页角折起"，
  真机上大多数人在页面中间横划 → 书不动。现在中部横划（位移 ≥ 48px、30° 以内、
  700ms 内完成）直接翻页并回滑返回；手感细节：
  - 拖动时整本书跟手平移（最多 16px，CSS 变量直写、不触发 React 重渲染），松手回落；
  - 起手在书页左右边缘 40px 内视为"折角"，交给库自己处理，避免一次拖拽既折角又翻页；
  - 手势过程中页码已变化（库自己翻了/回弹）就不再二次翻页；纵向滑动一律不接管；
  - 只接管触屏/手写笔：桌面保留「点右半页 / 方向键 / 按钮」三种既有方式，鼠标拖动选字不误翻。
- **翻页过程的动态反馈**：监听库的 `changeState`（read / flipping / fold_corner / user_fold），
  折角或翻页时台面抬起 2px、投影加深（`0 26px 44px`），用户的拖拽立刻有视觉回应。
- **落定回弹**（380ms 微动画）：翻页完成后书页极轻下落一次，收尾不硬停；
  `prefers-reduced-motion` 下自动关闭。
- **掀角暗示**：首次翻开时在**封面右下角**画一页反复卷起的纸角（双页模式落在右页外侧下角），
  翻过任何一页即消失 —— 告诉用户"这里可以掀"。
- **手势阈值**：`swipeDistance` 24 → 40（轻扫更容易被当成有意图的翻页），
  翻页阴影最大不透明度 0.42 → 0.52（折角时纸下投影更实）。
- 台面左右各加一条"下面还有纸"的叠边细线，静态增强厚度感。
- 新增开发预览页 `/dev/ui/book-reader`（样张画册一键打开阅读器，仅开发环境公开）。

### Verified

- tsc 0 错 · eslint 0 error（仅剩 ArtFlipBook 两条历史 warning）· 设计 token 无新增命中；
- 生产构建实测（390/430 单页 + 1280 双页）：CDP 触摸左滑 → 02/19、右滑 → 01/19；
  拖动过程中 `--swipe-x` = -7.35px（跟手生效）、松手后复位；折角拖拽 → `data-flip-state=user_fold`
  且翻页成功、落定态 `is-settling` 出现；无 console/pageerror、无横向溢出。

## [1.30.6] - 2026-11-25

> 每完成一段旅程，系统自动出一张**纪念票**（机票 / 高铁票 / 火车票），
> 旋转弹出 + 烟花彩带，并像相册一样归档到「票据夹」。已发版为 **1.30.6 / build 70**。

### Added

- **票据派生**（`lib/ticket/`）：由旅程自动派生票面（`deriveTicket`）——
  出发/到达城市、日期与时刻、航班号/车次、座位、登机口/检票口、乘客、票价；
  季节（3-5 春 / 6-8 夏 / 9-11 秋 / 12-2 冬）× 一天四段（清晨/正午/黄昏/夜晚）决定票面天光；
  同段旅程的票号/座位/登机口由稳定哈希生成（每次打开都一致）。
  用户对票面的微调（交通方式/出发到达/时间/座位）存 localStorage（`lib/ticket/store.ts`），
  暂不改数据库。
- **三套票面**（`components/mobile/ticket/`，两套独立设计而非换皮）：
  - `FlightTicket`：登机牌——深色卡面、三字码、虚线航线、打孔可撕票根 + 座位/二维码；
  - `TrainTicket`：中国铁路票，`hsr` 高铁电子票（铁路青绿票头 + 竖排「高铁」票根）与
    `train` 普速纸质票（暖米纸 + 蓝色流水号 + 检票章）两个变体；
  - `TicketMini`：归档网格用的小票卡；
  - 配色/纹理全部在 `app/ticket-art.css`（16 套 `.tk-<season>-<daypart>`，含天光光晕、
    星点、花瓣/叶影/落叶/雪点、纸纹、打孔与撕痕），组件内零裸色值。
- **完成归档庆祝**（`components/mobile/ticket/TicketReveal.tsx`）：首页「完成归档」成功后，
  屏幕中间票据从 -100° 翻入并轻微倾斜定格，四周 canvas 彩带 + 3 组烟花（约 2.8s 落完即停 rAF）；
  支持减少动态（直接淡入）、Esc 关闭、`role=dialog`；关闭后才刷新首页（避免骨架屏把浮层卸载）。
- **票据夹**（`/tickets`）：按年份归档所有已归档旅程的票，顶部统计（机票/高铁/火车），
  两列 `TicketMini`，点票跳转对应旅程详情（需求 3）；入口加在「我的」快捷宫格与抽屉。
- 新增 `/dev/ui/tickets`（16 套主题 + 三套票面预览）与 `/dev/ui/ticket-reveal`（庆祝动效预览），
  仅开发环境公开。

### Verified

- tsc 0 错 · eslint 0 error · 设计 token 门禁 541→504，新增票面文件 **0 命中**；
- Playwright：完成归档 → 浮层出现（登机牌 TN 1401 上海→甘孜 · 秋·正午）；彩带 canvas 实际绘制
  （11694 非透明像素）；`/tickets` 3 张票按年分组、点票跳转到 `/travel/<slug>`；
  `/me` 票据入口可见；无 console/pageerror。

## [1.30.5] - 2026-11-24

> 接入 shadcn 注册表组件（经本地 shadcn MCP 检索）：**液态玻璃**表面 + **动态切换**胶囊。
> 已发版为 **1.30.5 / build 69**。

### Added

- `components/ui/liquid-glass.tsx`（来自 `@aceternity/liquid-glass`）：按 Snell 定律生成
  displacement map，用 `backdrop-filter: url(#…)` 做**真折射**；Chromium 走折射，
  Safari/Firefox/系统减少透明度自动退化为磨砂或实底，尺寸变化会重建贴图。
- 组件库扩展 `idleOnly`：滚动期间退化为 `blur(18px)`，停止滚动 150ms 后挂回折射
  （4× 降速实测滚动帧间隔：纯折射 42.3ms/p95 154.7 → 23.2ms/p95 59.9；关掉折射基线 19.4ms）。
- 分段控件（`SegmentedControl`）升级为**液态玻璃外壳 + motion spring 滑块**：旅程列表筛选、
  旅程详情 tab、旅行圈 feed 自动生效。
- **底部导航**：磨砂玻璃底（blur 20px + 半透明暖底 + 顶部 1px 高光），激活态玻璃胶囊用
  `layoutId` 在四个 tab 之间滑动；导航是常驻 fixed 元素，因此刻意用磨砂而非折射
  （实测折射 47ms/帧 → 磨砂 19.5ms/帧）。
- **相册模式切换**（画册/像素/银河，含 `AlbumModeSwitch`）：玻璃容器 + 滑动玻璃胶囊。
- 新增 `components.json` 与 `package.json` 的 `registries`（@kokonutui / @magicui / @aceternity /
  @cult-ui / @animata），后续可直接用 shadcn MCP 检索、`npx shadcn add` 安装。

### Verified

- tsc 0 错、eslint 0 error、设计 token 门禁 541→504 且新组件无新增违规；
- Playwright：静止时 `backdrop-filter=url(#lg-…)`、滚动切换为 `blur(18px)`、停下自动挂回；
  底部胶囊滑动（x 86.8 → 311.2）、筛选与相册模式切换正常，无 console/pageerror。

## [1.30.4] - 2026-11-24

> 真机反馈：堆叠相册想要"一叠卡片、手指左右滑就能切图"的手感。已发版为 **1.30.4 / build 68**。

### Added

- 新增 `components/mobile/PhotoDeck.tsx`（3D 卡片牌堆）：
  - 全部照片叠成一叠卡片（按深度做旋转/缩放/稳定抖动），顶卡可拖拽，**向左＝下一张、向右＝上一张**，
    松手回弹；过阈值把顶卡"送到底部"循环播放，不会一次只看到一张半；
  - 拖拽跟手带 3D 倾斜（`prefers-reduced-motion` 下自动关闭）；最多同时挂 5 张卡，牌堆再深也不掉帧；
  - 图片走 `RemoteImage` 变体（顶两张 `-preview`、更深的 `-thumbnail`），原图只在打开全屏查看器时才拉；
  - 交互：点顶卡 / 点「看大图」进全屏查看器（索引与列表数组一致）、桌面显式前后按钮、方向键切换、计数徽标、手势提示。
- 接入两处"旅行记录"：
  1. **旅行圈帖子详情**顶部：原 `StackedGallery` 换成新牌堆（下方「旅行照片」列表不变）；
  2. **旅程详情 · 相册 tab** 顶部：整段旅行的照片牌堆，下方保留按天"一张张"的照片网格。
- 新增 `/dev/ui/photo-deck` 预览页（仅开发环境；构建移动壳时 `app/dev` 会被裁掉），用于后续回归。

## [1.30.3] - 2026-11-24

> 继续「用安装包体积换加载速度」：把地图几何挪成**构建期产物**随包分发，客户端不再携带
> d3-geo 与 582KB 中国 GeoJSON。已发版为 **1.30.3 / build 67**。

### Performance

- **地图几何预计算**：新增 `scripts/gen-map-artifact.mjs`（`npm run map:artifact`），构建期用
  d3-geo 一次性算好 34 个省的 path `d`、质心、包围盒、南海虚线，以及 **374 个城市点位**
  （含碰撞分散/边界内缩），产出 `public/map/china-paths.v1.json`（371KB / 126KB gzip）随
  APK 分发。`ChinaMap` / 首页足迹小地图 / 登录门地图改为 fetch 产物 + `JSON.parse` 渲染：
  - 客户端**零投影、零路径生成**，点省份从「重算 34 个 feature」变成 O(1) 查表；
  - 客户端不再 import `lib/geo.ts` / `data/china-geo.json`：`/travel` 首屏 JS
    **514KB → 313KB(gz)**，含 geo/d3 签名的两个 chunk（约 936KB 明文）归零；
  - 静态 SVG 占位实测更慢（335KB SVG 解析+栅格化 vs 363KB JSON 直接渲染，JSON 先到
    11ms），故只保留 artifact 直出，不额外垫图。
- **地图骨架等待收敛**：`TravelMapLazy` 的 idle 兜底从 1.2s 收到 300ms（原来的长等待是
  为了躲 202KB(gz) 的 geo chunk，现已不存在）—— 地图可交互 **1641ms → 825ms**。
- `build-mobile.cjs` 构建前清理 dev server 遗留的路由类型（`.next/dev/types`），
  避免「刚跑过 dev 再打壳」时的 TS2307 假失败。

### Verified

- 几何与改动前运行期 d3 算法逐项对照：34 省 path/虚线/centroid/bounds + 374 城市点最大偏差
  **0.005**（2 位小数舍入），无缺失；截图 diff（390/1280，地图/选中/缩放/聚焦/首页小地图）
  >32 阈值像素 **0%**。
- 交互复测：点省份开抽屉、城市点数量与数据一致、缩放/回旅行位置、桌面 hover/滚轮、
  首页足迹小地图、登录门地图均正常。

## [1.30.2] - 2026-11-23

> 本轮只做「打开/加载更快」，且尽量把成本挪进安装包（APK 从 15MB 起，仍有空间）：
> 字体子集化 + 中文衬线移出关键路径、地图 GeoJSON 首屏后懒加载、首页桌面树移出移动包、
> 接口数据本地快照优先、列表图片改缩略图变体、启动零白屏。已发版为 **1.30.2 / build 66**。

### Performance

- **字体**：`scripts/subset-fonts.mjs`（fontTools）把 7 个字体子集化（合计 298KB → 150KB，
  Source Serif 105KB → 29KB），并给衬线体补上 `unicode-range` —— 此前 /album 首屏被
  「中文也用这个拉丁字体」拖住，首帧要多等一次字体请求；现降到与其它页同级。
  （实测过 `preload as=font` 与 `font-display: optional` 都更慢，已回退并在代码里留证。）
- **品牌图**：`logo-512.png`（75KB、首屏被请求两次）→ `sharp` 生成 96/160 的 webp/png，
  `BrandLogo` 用 `<picture>` + srcset，页面实际只请求 1.3KB 的 webp。
- **首页 JS 瘦身**：桌面首页树（弹幕 / 碎片条 / 图表小件，移动端一直 CSS 隐藏却照样打包解析）
  改为 `next/dynamic` 且移动静态壳不渲染它；首屏 JS **476KB → 268KB(gz)**。
- **地图 GeoJSON 懒加载**：/travel 首屏原本立即拉 202KB(gz) 的 china geo chunk，现改为
  内容画完 + 进入视口/空闲时才加载（固定高度骨架，CLS=0）；首页足迹地图同样按「露出即加载」。
- **本地优先水合**：新增 `lib/client/persisted-cache.ts`（localStorage 快照，带 schema 版本 /
  TTL / 大小预算 / 配额降级），`useApi`、`useTravelList`、`useAlbumData`、首页与画册墙
  首帧先渲染上次的真实数据，再后台校准。断网打开可 445ms 出完整首页；退出登录清空全部快照。
- **首屏接口瀑布**：`check-auth` 三处调用收口为一份共享探测并按视口门控（桌面专属 chrome
  在手机上不再发请求）、弹幕/通知等延后到首帧后；首页内容出现前的接口 5 → 0（有快照时）。
- **图片**：新增 `components/mobile/RemoteImage` + `lib/media/variant-url.ts`，旅程列表 /
  相册照片墙 / 相册封面 / 时间线封面改用 `-thumbnail` 变体（服务端 `/api/uploads` 按需生成并
  缓存，失败逐级回退原图）：单张 8.7MB → 24KB（约 1/363），模糊占位 + `loading=lazy` +
  明确宽高，实测 CLS ≈ 0。
- **启动观感**：Android 启动主题的 `windowBackground` 由 `@null` 改为品牌底色、
  `core-splashscreen` 补 `windowSplashScreenBackground/postSplashScreenTheme`，
  Capacitor `backgroundColor=#FFF6F8` —— 启动图 → 空壳 → 首帧全程同色，不再闪白。
- **预连接/预取**：壳内对 API 域名输出 `preconnect`（credentials）+ `dns-prefetch`；
  底部四 tab 的预取从「2.5s 超时的 idle」改为首帧后 200ms。
- 打包瘦身：`build-mobile.cjs` 剔除未被引用的原始全量字体（约 148KB）。

### Fixed

- `/me/settings`：本地快照与网络校准会让 `/api/me` 数据到达两次，原先会覆盖用户正在输入的
  昵称/签名；现在用户一旦编辑就不再被后台数据覆盖。
- 退出登录未清理本地快照（换账号会先看到上一个账号的首页/旅程/相册内容）→ 一并清理。

## [1.30.1] - 2026-11-22

> 本批四件事（真机反馈驱动）：① 账号设置里补上「相册纪念日」入口，并把占位的像素风
> 锁屏整体砍掉、换成与移动端 UI 同语言的新锁屏；② 二级/三级页顶部标题与图标精修；
> ③ 旅程页地图省份抽屉的弹出/切换不再突兀卡顿；④ 移动端全面性能优化（切页、打开相册、
> 地图点击）。已发版为 **1.30.1 / build 65**。

### Added

- **「我的 → 账号设置」新增「相册与纪念日」区块**：直接回显纪念相册的真实生效口令
  （未单独设置时会标注「取自纪念日记录」——服务端在 `anniversaryStart` 为空时会退回
  最早的纪念日记录当口令，因此「没设置 ≠ 不设锁」），点进 `/me/album-lock` 修改。
- 新增 `components/album/AlbumLockDialog.tsx`：全 App 唯一的解锁弹窗（锁屏页、其它入口共用）。

### Changed

- **像素风锁屏整体移除**：删除 `PixelUnlockModal`、`SpaceUnlockModal`、`AlbumUnlockModal`
  与相册未解锁态的双皮肤分支（羊皮纸、zpix 像素字、MC 按钮、书角、星夜背景全部不再出现）；
  新锁屏为 V6 暖粉奶油语言：眉标 + 衬线大标题 + 20px 圆角白卡 + 玫瑰 CTA + 44px 圆形玻璃按钮，
  保留自动聚焦、错误 aria-live、ESC/返回键关闭、焦点圈定与「没有纪念日？直接进入」逃生口。
- **二级/三级页统一 V6 页头**：44px 圆形玻璃返回键独占工具行 → eyebrow 小字 → 衬线大标题
  → muted 副标题；滚动折叠栏同步重做（毛玻璃 + 0.5px hairline + 居中标题），并修掉短页面
  「两个标题重影」。覆盖 /sync、/search、/moments、/timeline、关注·粉丝、收藏、通知、
  旅行圈详情与用户主页、空间详情、`/travel/[slug]` 三级页 sticky 工具栏。
- 页头/工具栏图标统一走 `Icon`（sm16 / md20 / lg24），5 个文件不再直接 import lucide。

### Fixed

- **全局图标尺寸 bug**：`--ui-mobile-icon-md` 误接到 18px 的 `--palette-mobile-radius-card`，
  全站 md 档图标实际只有 18px（规范 20px）；补齐 `--palette-mobile-icon-md/lg` 并改正映射。
- **新建旅行后回列表看不到新条目**：旅行列表加了 30s 快照后，「新建 → 详情 → 返回」会命中旧
  快照；现在写入成功即失效快照，且快照只影响首帧渲染、后台照常对齐。
- `useApi` 的「聚焦重取」此前读的是快照本身（等于没重取），改为绕过快照重取。

### Performance

- **省份抽屉**：恒定全高面板 + `translateY` 两个吸附位（去掉每帧布局的 `transition-[height]`）、
  弹簧进出场、关闭播完退场动画再卸载、把手/标题栏拖拽跟手带甩动判定；半屏也能滚内容。
  实测（390×844，4× CPU 降速）：点击→吸附稳定 1366ms → 841ms（-39%），抽屉窗口掉帧占比
  19% → 5.5%，地图平移 long task 9 次/643ms → 3 次/222ms。
- **地图**：投影/path/centroid/bounds 与城市点全部预计算缓存，`MapPaths` 拆静态/选中/城市点
  分层 memo，「其余省份变暗」与悬停高亮改 CSS，点选不再重渲染 34 条带滤镜路径。
- **切页**：`useApi` 快照优先 + 并发去重 + 聚焦重取；底部 tab 意图预取 + 空闲预热；
  `experimental.staleTimes.dynamic = 30`，tab 回退不再白屏重取 RSC。
- **相册**：首屏不再等 `/api/album`（默认「旅行画册」模式不需要），7 个非默认渲染器改为
  `dynamic({ssr:false})`，阅读器改手写 loader（398ms → 90ms）；`/album` 首屏 JS 310KB→292KB，
  LCP 552ms→368ms；打开画册墙 150ms→92ms、打开一本画册 231ms→90ms、/travel 回访 140ms→26ms。

### Changed · 工程

- `next.config.js` 支持 `NEXT_DIST_DIR`（并行构建/验证时不互相覆盖 `.next`，默认行为不变）。
- 新增 `app/mobile-lock.css` / `app/mobile-nav.css` / `app/mobile-sheet.css`，由
  `app/mobile-v6.css` 统一 `@import`（不占用 `globals.css`，避免多会话并行改同一文件）。

## [1.29.1] - 2026-10-27

### Fixed

- 修复旅行圈公开文章因移动端虚拟列表缺少数据源而显示“页面出了点问题”的崩溃。
- 移动端 hero 与剩余文章拆分渲染，避免首篇文章重复和单篇场景挂载空虚拟列表。
- 旅行圈、公开详情、骨架态、失败态、同步中心与后台移动顶栏统一使用系统安全区和页面间距，顶部内容避开系统状态栏。
- 公开详情补齐 404、401/403、网络错误和服务端 5xx 状态，并增加路由级与列表局部的错误兜底。
- Android 原生壳锁定竖屏，避免旋转过程中安全区和移动布局异常切换。

### Added

- 新增 route-only 移动端 Playwright 门禁，覆盖 320/412px 视口、24/32/44px 状态栏及公开 feed、单篇、404、503。

### Changed

- 发布版本同步为 `1.29.1 / build 61`；版本脚本同时更新 `package-lock.json`，并移除对已删除文件的版本替换。

## [1.24.8] - 2026-10-17

> 本批三件事：① **画册阅读器第二轮（reader pass 2）**；② **首页 Hero 叠加参考站
> `mytravelmap.cn` 的「地图即索引」语言（暖色版）** —— 地图标记自带照片张数 +
> hero 统计行补「张照片」；③ **旅行圈互动（点赞 / 评论 / 收藏）补齐 + 「点开别人的
> 旅行」详情页精修**。
> **已发版为 1.24.8 / build 54**：APK 已构建并发布到固定下载路径，OTA 链路实测通过。
> 按 `create-photo-flipbook-ui` 技能对阅读器运行时的要求（**一张跨页 = 一次翻页**、
> 保留书脊阴影与自适应版式、桌面与移动端都要复看）把交付给 `page-flip` 的页集合
> 改成**单叶**，落地「一屏一个对开、一页一张照片」；顺带修掉**翻页时书页下方的镜像重影**，
> 以及实测中新发现的**页码与书脱钩 / 章节直达与 Home·End 失效**；同日再修掉
> 用户复核时指出的**翻页时书页下方那块带内容的矩形**（与投影重影**不同源**，见下）。
> `tsc` 0 错 · lint 0 error · vitest **60 文件 / 554 用例全绿** · build 成功 ·
> 画册 E2E **9/9** · 首页/几何/抽屉 E2E **12/12** · 旅行圈互动 E2E **5/5** ·
> tokens 门禁通过且**收敛 3 处**（hex 1 + rgba 1 + 裸渐变 1）。

### Added — 旅行圈互动：点赞 / 评论 / 收藏（2026-10-17 第三轮）

- **评论点赞（此前是假按钮）**：动作行里那个心形按钮的 `onClick` 是 `openActions()`
  —— 点它只会弹出「分享 / 复制 / 删除」抽屉，后面的数字是只读值；
  而 `/api/social/comments/[id]/like` 一直存在，**缺的全在客户端**（没有任何代码调用它）。
  现在：真点赞 / 真取消，`aria-pressed` + 带计数的可访问名称，乐观更新 + 失败回滚，
  服务端回传的 `likeCount` 用于对齐；「更多」拆成独立的 `…` 按钮（两个功能各自可发现）。
- **列表卡片可以直接收藏**：此前列表上的书签数字是只读文本，想收藏必须点进详情页再点一次
  —— 而「稍后再看」的决定恰恰发生在浏览列表时。数据（`isFavorited` / `favoriteCount`）
  服务端早就下发了，缺的只是入口。旅行圈列表与「他人主页」都已接上。
- **评论数成为入口**：卡片上的评论数从死文本升级为按钮，点击直达详情并**自动展开评论抽屉**
  （新增 `circlePostCommentsHref`，两种路由形状 `?comments=1` / `&comments=1` 都拼对）。

### Changed — 「点开别人的旅行」详情页精修

- **桌面端改「左图右文」的杂志式对开**：此前是单列 `max-w-3xl`，宽屏上顶着一张 4:5 巨图、
  下面一条窄文字，像被拉长的手机截图。现在照片独占左栏（带一层"纸面"底框与柔和阴影），
  右栏集中标题 / 元信息 / 作者 / 摘要 / 动作条 / 完整记录入口。**没有封面时不走两栏**
  （否则正文被塞进左半栏、右边空一片）。
- **元信息改胶囊**、**作者行改卡片**（头像 + 昵称 + 「公开的旅行故事」+ 右箭头）、
  **动作条装进一张"纸"**、**分节标题统一**（旅行照片 / 按天回顾共用 `SectionHeading`）、
  **骨架屏与新版面对齐**（否则数据到达时正文会从一列跳成两列）。
- **视觉层写进 `app/globals.css`（`.circle-story-*`）**：组件目录受设计规范门禁约束
  （禁裸渐变 / 裸色值 / 自由字号），而"光晕 + 纸面阴影 + 时间轴渐变"这类层次需要几处渐变
  才成立。放这里既能用 `--social-*` token，又能**顺带收掉组件里原有的两处裸渐变与一处裸 rgba**。

### Fixed — 旅行圈互动 / 详情页

- **hero 卡片上的点赞 / 收藏按钮点不动（E2E 实测抓到的既有缺陷）**
  卡片的「打开详情」覆盖层是 `z-[1]`，而 hero 变体的底部信息行**没有 z-index**（z-auto）——
  同为定位元素时 `z-1` 画在 `z-auto` 之上，于是覆盖层抢走了整块区域的点击：
  按钮看着好好的，点下去却是"打开详情"。card 变体的快捷胶囊本来就写了 `z-[2]`，hero 漏了。
  实测证据（Playwright）：`.click()` 报 `…intercepts pointer events`；补 `z-[2]` 后通过。
- **评论点赞接口两个分支都是 toggle（语义错误）**：`POST` 与 `DELETE` 原先都调
  `toggleCommentLike`，行为完全一样 —— 乐观更新失败后重试一次，用户的赞反而被**撤销**。
  改为幂等的 `setCommentLike(commentId, userId, liked)`（upsert / deleteMany）并回传真实
  `likeCount`，与帖子收藏早已采用的语义一致。
- **按天回顾里第 9 张起的照片静默消失**：`slice(0, 8)` 直接丢掉多余照片，读者以为那天只有
  8 张。现在第 8 格显示 `+N`，明确交代还有多少张。

### Added — 首页 Hero（参考站风格叠加 · 暖色版）

- **足迹地图的标记自带照片张数**：桌面端 Hero 地图在每个去过的省份中心盖一枚
  「N 张」药丸（参考站 mytravelmap.cn 最有辨识度的标记语言：地图即索引），
  颜色沿用地图既有墨褐/陶土/米纸，**不引入参考站的蓝色**。
  排布带占位检测：药丸优先画在点上方（被占则落到下方候选位），省名只在离任何
  药丸/已放置省名/其它省份中心都够远时才画 —— 东部密集省份宁可少画几个名字，
  也不让字被压住（实测 24 个省份：药丸 24/24、省名 15/24）。
- **hero 统计行补「张照片」**：`24 个省份 | 24 篇旅行 | 411 张照片`
  （参考站 hero 的「915 张照片 / 107 个目的地」统计语言）。
- **移动端**：那张地图只有 200px 高（viewBox 860 → 缩放 0.23，标记文字会缩到 3px
  读不清），因此移动端不画药丸（`countBadges={false}`），张数由地图覆盖条承担：
  `24 省 · 24 篇旅行 · 411 张照片`（360px 实测不换行、横向溢出 0）。
- **张数口径单一来源**：新增 `lib/home/photo-count.ts`（`images.length`；旧文章没有
  `images` 时退化为封面 1 张，避免「点亮了省份却显示 0 张」），三处显示共用，
  配 `tests/unit/home-photo-count.test.ts` 6 例防口径漂移。

### Changed

- **地图调色板集中声明**：`components/home/HeroFootprintMap.tsx` 的散落 hex 收进
  `MAP_COLORS`（新增标记不再逐个硬编码颜色）；design-token 门禁因此**收敛 1 处**
  （hexColor 75 → 74），基线随之收紧（`scripts/design-token-baseline.json`）。

### Fixed

- **一屏塞进三四张照片（一屏 2 个对开）**
  交付给 `page-flip` 的是「一张 sheet = 一个对开（内部再分左右半）」的复合页，而库在
  landscape 下会把这种页再并排两片 ⇒ 一屏出现 **4 个逻辑页**，每片叶只有半页宽
  （0.4 画幅），照片被压得很小、四周留大片空白。改为交付**单叶**（双页模式用
  `expandPages`，单页模式用逻辑页本身），书脊内阴影由「sheet 的左右半」改按下标奇偶定位。
  实测：1280×720 一屏恰好 2 片叶（书页 938×586）；390×844 恰好 1 片叶（书页 374×468）。

- **翻页时书页下方的「镜像重影」**
  `.art-flipbook-container` 用了 `filter: drop-shadow(...)`。drop-shadow 取的是**内容
  alpha** 的轮廓，翻页时正在转动的那一页轮廓变了，投影就被重画一遍 —— 书页下方于是出现
  一片随翻页移动的模糊重影。改用 `box-shadow`（只认元素盒子，翻页时纹丝不动）。
  实测证据（sharp 逐像素比对）：去掉该 filter，书页下缘那条带上 **13.3% 的像素**发生变化；
  关掉章节条的 `backdrop-filter` 或整条章节条 —— **0 像素变化**（排除误判）。

- **翻页时书页下方那块「带内容的矩形」（第二个重影，与上一条不同源）**
  `.art-flipbook-container .art-flip-page` 写了 `position: relative`。`page-flip` 把这一层
  **直接当 `.stf__item` 用**，靠它自己注入的 `.stf__item { display: none; position: absolute }`
  加内联 `left/top` 摆位；而我们的选择器（0,2,0）比库的（0,1,0）更具体，把绝对定位顶掉 ——
  页于是退回**文档流**：对开里第二片叶（右页）被排在第一片叶正下方，台面下方冒出一块
  带内容的矩形，且**只在翻页那几百毫秒里存在**（停稳后库才把多余的页隐藏）。
  相册 / 胶片 / 手册三个主题共用这段布局代码，所以三个主题一起中招。

  实测（逐帧采样 DOM 真相）：缺陷下该页 `position=relative`、`top=659`（正好等于书盒底边）、
  高度整页；改为 `position: absolute` 后全部帧 `position=absolute`，无一页落到书盒底边之下。
  定位一律交给库，`overflow` / `background` 这类纯外观才归我们管。

- **页码指示与书脱钩 / 章节直达错位 / Home·End 完全不动（本轮实测发现，缺陷是既有的）**
  `ArtFlipBook` 的声明式「当前页」prop 把**对开序号**当**叶索引**递给 `turnToPage()`
  （库内部是 `pages.show(page)`）。单页模式、以及「一张 sheet 顶一个对开」的旧实现里，
  叶索引与对开序号恰好相等，所以一直没暴露；本轮交付单叶后立刻显形：
  点一次「下一页」库被打回封面（指示器说 02、书停在 01），章节直达落到错误的对开，
  Home/End 完全不动（实测：End/Home 均无位移）。

  跳转原先用的**相对步进**同样不可靠：它假设「库会丢弃重叠的 `flipNext`」并据此重试，
  而库实际会先把进行中的动画 `finishAnimation()` 收尾（**收尾即推进一格**）再开新动画
  ⇒ 每次重试都真的多翻一格（实测：封面跳 DAY 02 落到对开 4，应为 3）。

  修法：确立**游标单一所有权（由库拥有）** —— 删除声明式同步，页码只由库的回报驱动；
  外部跳转一律走**绝对定位** `turnToPage(目标对开的第一片叶)`，且在动画未收尾时先等
  `state === 'read'`（有重试上限，避免按钮失灵）。

### 测试

- 新增 E2E「翻页与跳转后，书的真实落点与页码指示一致」：断言**库真正渲染出来的叶**
  （DOM 真相，不是 React 状态）在翻页、章节直达、End/Home 后与页码同步。
  旧实现下这条用例必然失败（书与指针脱钩）。
- 新增 E2E「一屏恰好 2 片可见叶」（桌面）与「一屏恰好 1 片叶」（移动端）两条版式回归护栏，
  以及「台面投影不得按内容 alpha 重画」一条重影回归护栏。
- 新增 E2E「翻页全程（画报 / 胶片 / 手记）不得有页落到书本下方」：**逐帧**采样库渲染出来的叶
  （8 帧/翻 × 2 翻 × 3 主题），断言①可见叶一律绝对定位、②叶盒顶边不落在书盒底边之下。
  **已双向验证**：把 CSS 临时改回 `relative` 后该例失败，改回即通过。
  不写「叶盒底边不得超过书盒底边」——正在翻转的那一叶被 3D 透视投影放大，底边合法地会越界
  （实测约 196px），把这条也写进断言只会制造假失败。
- 新增单测「与 page-flip 的分组契约」：复刻 vendored 库 `createSpread()` 在
  landscape + `showCover: false` 下的两两配对，断言叶数/分组集合与 `paginate(pages,'dual')`
  逐项一致（n = 1/2/3/4/5/19，含落单末页）。
- 新增 E2E `tests/e2e/circle-social.spec.ts`（5 例，全部 route 注入、不依赖干净库里有帖子）：
  ① 评论点赞是真入口且写请求为 `POST`、再点为 `DELETE`、数字以服务端回传为准；
  ② 点赞失败必须**回滚并提示**（不能假装点上）；③ 列表卡片的点赞与收藏真的可点、
  且点完**不能**跳走（同时是 hero 覆盖层那道 z-index 护栏）；④ 点评论数落到
  `/circle/<id>?comments=1` 并自动展开抽屉；⑤ 详情页两个断点无横向溢出。
- 新增单测 `tests/unit/social-comment-like.test.ts`（4 例）：钉住 `setCommentLike` 的
  **幂等**语义（upsert / deleteMany / 回传真实计数 / 评论不存在时明确报错），
  防止有人把它改回「两边都 toggle」。
- 新增 3 例 `circlePostCommentsHref` 单测：两种路由形状的参数拼接（`?` vs `&`）与非法 id。

### 发布（1.24.8 / build 54）

- 版本递增 1.24.7/b53 → **1.24.8/b54**（`node scripts/bump-version.cjs 1.24.8 54 --changelog "…"`，
  `node scripts/verify-version.cjs 1.24.8 54`：版本四处一致 / 构建号三处一致 / 无 BOM）。
  必须递增构建号：沿用 b53 的话，已装 b53 的设备在 `isNewerVersion()` 与构建号比较上都不成立，
  OTA 永远不会提示更新。
- 构建链：`NEXT_PUBLIC_API_BASE=https://travel-notes.yuanabd.cn node scripts/build-mobile.cjs`
  （壳内 `1.24.8` 命中 **4** 个文件、`1.24.7` **0** 命中）→ `npx cap sync android`（7 个插件）
  → `gradlew.bat assembleRelease` **BUILD SUCCESSFUL**（1m 8s）。
- 产物 `android/app/build/outputs/apk/release/app-release.apk`：**26,327,901 字节**，
  SHA-256 `3fd8e9f7caefdb45052adb66cbb4decf409661ab9d6cd4a6c2bd271e212a393d`；
  `aapt2` 读出 `versionCode=54 versionName=1.24.8`（包名 `com.tiantu.app` / 甜途），
  `apksigner` 证书 MD5 `f67e57f3f461346c59547f2e47c5c29d` **与历史版本一致**（App 备案登记的那把钥匙）。
- 分发：`publish-apk-nginx.sh` → `/var/www/travel-notes-downloads/`：别名 `tiantu.apk` 与副本
  `tiantu-20261017-v1.24.8-b54.apk` 大小 / SHA-256 一致；公网 `/downloads/tiantu.apk`
  **200 + `Accept-Ranges: bytes`**，`Content-Length` 26,327,901 与本地产物相同。
- 服务端：`.env` 先备份（`.env.bak-<时间戳>`）再改 `APP_VERSION=1.24.8` /
  `APP_BUILD_NUMBER=54` / `APP_CHANGELOG`；`server-rebuild.sh` Docker 重建 exit 0（构建约 12 分钟）。
- 线上校验：`/api/health` → **1.24.8 / 54**；`/api/version` → `1.24.8 / 54` + 本轮 changelog
  （按 UTF-8 读回确认中文完好，73 字），`downloadUrl` 仍指向固定 APK 路径；
  部署产物内 CSS 命中 `circle-story-pill` 与 `art-flip-page{position:absolute}`（本轮两项前端改动的产物级证据）。
- OTA 链路实测：`OTA_LIVE=1 NEXT_PUBLIC_APP_VERSION=1.24.0 NEXT_PUBLIC_APP_BUILD_NUMBER=46
  NEXT_PUBLIC_API_BASE=https://travel-notes.yuanabd.cn npx playwright test tests/e2e/ota-live.spec.ts`
  → **2/2 通过**（模拟 b46 旧壳打开会出现「发现新版本 v1.24.8」，下载桥拿到 `…/downloads/tiantu.apk`）。
- 线上冒烟：`/`、`/circle`、`/login` 均 200（`/circle` 游客可直接浏览、不再被弹去登录），
  无 4xx/5xx、无控制台报错。

## [1.24.7] - 2026-10-17

> 画册阅读器翻页体验优化（Album 2.0 reader pass）**发版**：修掉两个 P0 ——
> **开启系统「减弱动态效果」必白屏**、**低端机切换视觉档后整本书空白**。
> tsc 0 错误 · lint 0 error · vitest **58 文件 / 538 用例全绿** · build 成功 ·
> 画册 E2E **6/6 通过**。已出 APK（1.24.7 / build 53）并完成 OTA 推送与门户扫码下载更新。

### Fixed

- **系统「减弱动态效果」打开画册必白屏（P0）**
  视觉档 `reduced` 的语义是「直切」，其 `flippingTime = 0`；而 vendored 的
  `page-flip` 2.0.7 在 `getSettings()` 里对 `flippingTime <= 0` **直接抛
  `Invalid flipping time`**。构造失败即落到「翻页组件加载失败」兜底 —— 连
  「重新加载」也救不回来。`detectTier()` 在 `prefers-reduced-motion: reduce` 时
  **强制**返回 reduced，因此 iOS「减弱动态效果」用户全部打不开画册。

  修法：新增 `lib/modules/album/book/flip-runtime.ts` 收口「语义值 → 库可接受值」
  （`resolveFlippingTime(0) = 1ms`，一帧内走完，肉眼等同直切）。

- **低端机／切换视觉档后整本书空白（P0）**
  建实例的 effect 依赖里含视觉档派生的 `flippingTime` / `drawShadow`，而真实档位在
  挂载后才由 `detectTier()` 落定（低内存设备为 `lite`），effect 于是会在**同一个容器
  DOM** 上重跑。`page-flip` 的 `destroy()` 会连同整棵页元素 DOM 一起移除，
  React 却以为页元素还在容器里 —— 新实例 `loadFromHTML` 拿到 0 个页元素，画册空白。

  修法：容器 `key` 覆盖建实例 effect 的全部输入（mountKey / portrait / retryNonce），
  视觉档改为**运行时同步** `getSettings()` 活对象，切档位不再重建整本书
  （延续 M2「主题/档位不重建」契约）。

### Changed

- **翻页台面尺寸改实测**：`BookReader` 用 `ResizeObserver` 实测 `<main>` 内容盒高度，
  写 `--book-stage-h` 给 `.art-flip-rig` 反推书页宽度上限。原
  `calc(100dvh - 108px)` 在安全区/顶栏变化时会裁到书页（实测旧值已外溢 2px）；
  并为 `ArtFlipBook` 增加 `refresh()`，容器尺寸变化但不伴随 `window.resize` 时
  显式催一次重新测量。
- **移动端安全区**：画册顶栏 / 底栏补 `env(safe-area-inset-*)`，底栏「上一页 / 下一页」
  不再压在 Home Indicator 上。
- **首次翻开提示**：封面且未翻页时底栏显示一次「点击右半页 / 左右滑动」提示，
  翻过一页即收起；提示行高度常驻，不触发台面重算。
- **单页模式可用宽度**：`.art-flip-rig--single` 由 `92vw` 改为 `100%`（父级已有内边距），
  390px 视口下课页宽度 359px → 374px。

### 测试

- 新增 `tests/unit/book-flip-runtime.test.ts`（8 例）：锁定「任何档位的
  `flippingTime` 换算后恒 > 0」这条库契约，以及阴影档位换算。
- 新增 E2E `画册阅读器：系统「减弱动态效果」下仍是真书（不是加载失败兜底）`。
  **已双向验证**：把 `resolveFlippingTime` 临时还原为原样透传 0 后该例失败
  （`.art-flip-fallback` 出现），确认它是缺陷的真回归护栏，而不是恰好通过的断言。
- `tests/e2e/album-reader.spec.ts` 6/6 通过（原有 5 例不变）。

### 说明

- 遗留观察（**已于同日「reader pass 2」解决**，见文首 `[未发布]` 一节）：桌面双页模式下一屏会同时出现 2 个对开，
  因为本项目把「一张 sheet = 一个对开」交给 `page-flip`，而库自身在 landscape
  下再 2-up 一次。要符合技能「一张跨页 = 一次翻页」的模型，需把交付给库的页集合
  改成单叶（`2N + 2` 张）并同步调整分页、章节直达与 E2E 页数断言。

### 发布（1.24.7 / build 53）

- 版本递增 1.24.6/b52 → **1.24.7/b53**（`node scripts/bump-version.cjs 1.24.7 53 --changelog "…"`，
  `node scripts/verify-version.cjs 1.24.7 53` 通过：版本四处一致 / 构建号三处一致）。
  之所以递增版本号：若沿用 1.24.6/b52，已装 b52 的设备在 `isNewerVersion()` 与构建号比较上都不成立，
  OTA 永远不会提示更新。
- 构建链：`node scripts/build-mobile.cjs`（www/ 698 文件 / 21.5MB，壳内 `1.24.7` 命中 4 个 chunk、
  `1.24.6` 0 命中）→ `npx cap sync android`（7 个插件）→ `gradlew.bat assembleRelease` **BUILD SUCCESSFUL**。
- 产物 `android/app/build/outputs/apk/release/app-release.apk`：26,318,242 字节，
  SHA-256 `0856f0f03c021d9c63b87c27c7d596fdd2172910d09a65f17d2d486532def9c5`；
  `aapt2` 读出 `versionCode=53 versionName=1.24.7`，`apksigner` 证书 MD5 `f67e57f3…` 不变（与 App 备案登记一致）。
- 分发：`publish-apk-nginx.sh` 发布到 `/var/www/travel-notes-downloads/` —— 别名 `tiantu.apk` 与
  副本 `tiantu-20261017-v1.24.7-b53.apk` 大小 / SHA-256 一致；公网 `/downloads/tiantu.apk`
  200 + `Content-Range: bytes 0-1023/26318242`，完整下载后 SHA-256 与本地产物一致。
- 服务端：`.env` 先备份（`.env.bak-20261017104559`）再改 `APP_VERSION=1.24.7` / `APP_BUILD_NUMBER=53` /
  `APP_CHANGELOG`；`server-rebuild.sh` Docker 重建 exit 0（构建 ~11 分钟）。
- 线上校验：`/api/health` → `1.24.7 / 53`；`/api/version`（含门户同源代理 `www.yuanabd.cn/api/version`）
  → `1.24.7 / 53` + 本轮 changelog，`downloadUrl` 指向固定 APK 路径。
- OTA 链路实测：`OTA_LIVE=1 NEXT_PUBLIC_APP_VERSION=1.24.0 NEXT_PUBLIC_APP_BUILD_NUMBER=46 …
  npx playwright test tests/e2e/ota-live.spec.ts` → **2/2 通过**（模拟 b46 旧壳打开会出现「发现新版本 v1.24.7」，
  「立即更新」拿到原生下载桥 `https://travel-notes.yuanabd.cn/downloads/tiantu.apk`）。
- 门户扫码下载：弹窗二维码固定指向 `/downloads/tiantu.apk`（**不变即指向新版**），
  版本号由 `js/app-download.js` 从同源 `/api/version` 动态读取 → 门户自动显示 v1.24.7，无需改主站。

---

## [1.24.6] - 2026-10-17

> 修复两个顽固缺陷：行程时间时区错乱、抽屉导航点不动（**均有实测证据**）。
> tsc 0 错误 · lint 0 error · vitest **57 文件 / 530 用例全绿** · build 成功。
> 已发版为 1.24.6 / build 52。

### Fixed

- **行程时间全部错乱 / 选 17:00 变成次日 01:00（时区语义错误）**
  行程的「开始 / 结束」是**墙上时间**（行程表上写的 17:00），不是时间点。此前服务端用
  `d.setHours()` 按**服务器时区**（容器 `TZ=UTC`）写入，客户端用 `getHours()` 按**设备时区**
  （UTC+8）读回 —— 两边时区不一致就整体平移。这同时解释了「选下午5点到晚上9点，回头变成
  凌晨1点到5点」和「之前添加的行程时间全乱了」（每条都被平移了相同的量）。

  生产库实测证据：`id=6 东莞虎门公园 start=16:50Z end=20:30Z`；`id=7 湖南餐馆吃饭
  start=12:00Z end=02:00Z`（结束早于开始，不可能的时间段）。即库里的 UTC 字段恰好等于
  当初写入的墙上时间，只是读取时被加了 8 小时。

  修法：**写入与读取都用 UTC 字段承载墙上时间**（`Date.UTC(1970,0,1,h,m)` / `getUTC*`），
  与设备、服务器时区完全解耦：存 17:00，任何时区读出来都是 17:00。
  **历史数据自动修复** —— 库里那些 `16:50Z` / `20:30Z` 改用 UTC 读取后即正确显示。

- **抽屉里所有导航项点不动（`next/link` 在该 portal 子树内不生效）**
  这是连续三轮未修对的缺陷。这次用 Playwright 打开**真实静态壳**逐项验证才定位：

  | 场景 | 结果 |
  | --- | --- |
  | 正文 `<Link href="/moments">` | ✅ 跳转成功（2 个请求） |
  | 抽屉 `<Link href="/moments">` | ❌ 无跳转、**0 个请求**，且 `defaultPrevented=true` |
  | 抽屉普通 `<a href="/moments">` | ✅ 跳转成功 |
  | 抽屉 `href` 从 `/moments.html` 改回 `/moments` | ❌ 仍然不行（**不是 href 的问题**） |

  即：`next/link` 在抽屉这个 portal 子树里不工作，原生锚点完全正常。
  `DrawerRow` 的导航改用**原生 `<a>`** —— 抽屉是「点一下就离开」的场景，
  用一次整页加载换「确定可用」是划算的。

- **撤销 v1.24.3 的 `appHref`（补 `.html`）改动**：它基于「Capacitor `html5mode` 会把无扩展名
  路径回落首页」的推断，但实测证明客户端路由并不通过 HTTP 取文档，该推断对 `Link` 跳转不成立；
  而补 `.html` 会让路由表里没有的路径更不可能被正确处理。`lib/mobile/app-href.ts` 已删除。

### 测试

- 新增 `tests/unit/travel-itinerary-time-tz.test.ts`（5 例）：锁定「UTC 字段即墙上时间」，
  含 17:00 / 21:00 不得被平移成次日 01:00 / 05:00 的回归断言。
- 修正 `tests/unit/travel-detail-format.test.ts` 中一处**本身就依赖机器时区**的旧断言
  （它只在测试机时区恰好与构造时区一致时通过 —— 正是同一 bug 在测试里的同构形态）。

### 说明

- Playwright 实测：修复后点击抽屉「时间线」，URL 变为 `/timeline`，`changed=true`。
  这是三轮以来第一次**有可复现验证**地确认该缺陷已修复。

---

## [1.24.5] - 2026-10-16

> 改用 ui-ux-pro-max 的**正本**，按其 canonical `pro-rules.md` 清单逐条审计并修复。
> tsc 0 错误 · lint 0 error · vitest **56 文件 / 525 用例全绿** · build 成功。

### 重要更正：此前使用的是被裁剪的技能副本

仓库 `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git` 在本地是
`F:\CodeFiles\Learn-Workbench\.local\skills\ui-ux-pro-max-skill`（git clone，提交 `56ea9cf` / 2026-10-15），
**正本位于 `.claude/skills/ui-ux-pro-max/`**：

- `SKILL.md` **16,183 B**（之前用的 vendored 副本只有 10,947 B，少约 48%）
- 含 `references/quick-reference.md` 与 `references/pro-rules.md` —— `SKILL.md` 中**两次**明确要求
  「交付 App UI 前必读 `pro-rules.md` 并过一遍它的 canonical Pre-Delivery Checklist」
- 22 个技术栈（副本 12 个）、119 条 UX 规则（副本更少）

之前使用的 `C:\Users\yuan\.workbuddy-ai\plugins\...\ui-ux-pro-max-skill` 是**无 `.git` 的裁剪快照**。
因此上一轮虽修复了对比度等真实问题，但**未取得技能最核心的两份 reference**。本轮已改读正本。

### Fixed

- **图标控件缺少可访问名称**（canonical：*Icon controls have an accessible name*）：
  `CommentPanel` 关闭按钮（`<Icon icon={X}>` 无 `aria-label`）与 `UserProfile` 返回按钮
  （`<Icon icon={ArrowLeft}>` 无 `aria-label`）已补名称，并同时把命中区从约 28px / 36px 提升到 44×44。
- **Touch Target Minimum**（iOS ≥44pt、Android ≥48dp，且「图标本身小的时候要扩大命中区」）：
  关闭类按钮普遍写成 `rounded-full p-2`（约 36px），低于下限。新增设计系统类 **`.m-icon-btn`**
  （44×44 命中盒，含按压 / 焦点 / 禁用态，图标仍走 `<Icon>` 三档不变），
  已替换 `TravelInfoEditor` / `ItineraryEditor` / `MemoryComposer` / `TravelTimeline` 四处，
  并登记到 `prefers-reduced-motion` 降级列表（遵循该文件既有的维护约定）。

### Added

- **`docs/design/AppUI交付前检查清单.md`**：把 canonical `pro-rules.md` 的检查清单转成**本项目可执行**形式，
  每条标注状态（✅ 已修 / 🟡 部分 / 待续）、对应实现位置与未做原因；含本地路径与 Python 3.9 兼容说明，
  避免后续再次误用裁剪副本。

### 已审计达标、无需改动

装饰性图标对读屏隐藏（`Icon.tsx` 无 `label` 即 `aria-hidden="true"`，与 pro-rules 一致）·
按压反馈 100ms（要求在 80–150ms 内）· 按压只动 `transform`/`filter` 不改变布局边界 ·
两主题正文对比度均 ≥4.5:1 · 分隔线双主题可见 · 安全区 · 内容不被固定栏遮挡 · 断点覆盖 ·
`prefers-reduced-motion` · 骨架屏。

### 已知未做项

1. 仍有若干 `rounded-full p-2` 关闭按钮为约 36px（已提供 `.m-icon-btn`，继续替换即可）。
2. 弹层遮罩不透明度散布在 40–70%，未收敛为单一 token。
3. 未在真机验证 Dynamic Type / 最大字号下的布局（pro-rules 要求）。
4. 未在横屏与平板尺寸实测。

以上第 1–4 项均记录在 `docs/design/AppUI交付前检查清单.md` 的「已知未做项」。

---

## [1.24.4] - 2026-10-16

> 按 ui-ux-pro-max 技能系统性处理 UI/UX：对比度、cursor、焦点环、悬停反馈、骨架屏。
> tsc 0 错误 · lint 0 error · vitest **56 文件 / 525 用例全绿** · build 成功。

### 关于技能

技能脚本在 Python 3.9 下无法运行（`design_system.py:443` 用了 3.12+ 才支持的 f-string 内反斜杠），
且 Windows 控制台为 GBK，输出 emoji 会 `UnicodeEncodeError`。已将 `scripts/`、`data/` 复制到临时目录
打补丁后运行（**未改动下载的技能本体**），取得其设计系统建议与 UX 规则清单后逐条对照本项目审计。

技能对「旅行手账 / 照片日记」类产品的推荐是 **Claymorphism**（软 3D、厚边、双重阴影、16-24px 圆角、
soft press 200ms ease-out）—— 与本项目既有的暖陶土拟物质感一致，说明方向本就正确；
本轮是补齐它列为 CRITICAL 的欠账。

### Fixed

- **对比度（Accessibility CRITICAL · 4.5:1）**：实测 token 后确认 `--m-faint`
  （浅色 **2.24:1**、深色 **3.29:1**）与 `--m-success`（浅色 3.84:1）不达标。
  `--m-faint` 用在占位符、时间戳、说明文字等**真实内容**上（全站 65 处），不是装饰，必须达标。
  已调整（保持原暖褐色相）：`--m-faint` 浅色 `#B9A897 → #867060`（4.53:1）、
  深色 `#6E6259 → #8B8078`（5.06:1）；`--m-success` 浅色 `#3F8F62 → #2F7C52`（4.94:1）。
  这与项目既有做法一致（`--m-muted` 此前已因 3.36:1 不达标修过一次）。
- **可点元素的 `cursor`（Interaction CRITICAL）**：全站此前只有 12 处手写 `cursor-pointer`，
  设计系统的按压类一个都没声明 —— 桌面端鼠标移到按钮上是普通箭头，读起来像"不可点"。
  已为 `.m-press` / `.m-pressable` / `.m-btn` / `.m-chip` / `.m-choice` / `.m-card-pressable` /
  `.m-action-item` / `.m-seg-item` / `.m-tab` 统一补 `cursor: pointer`，禁用态 `not-allowed`。
- **焦点环（`focus-states`）**：为上述类补统一 `:focus-visible` 轮廓（键盘可达；鼠标点击不出现）。
- **悬停反馈（Cards: hover feedback）**：全站此前只有 4 处 `hover:shadow`。
  已统一 `.m-card-pressable:hover` 抬升一档（`--m-elev-2`），按钮与操作行补亮度/底色反馈；
  并用 `@media (hover: hover) and (pointer: fine)` 限定 —— 触摸设备没有真正悬停，
  不加限定会出现"点完还留着悬停态"的粘滞感。

### Added

- **`components/mobile/SkeletonList.tsx`**（`SkeletonRows` / `SkeletonGrid`），复用既有 `.m-skeleton`
  （含 shimmer，且已在 `prefers-reduced-motion` 降级列表内）。评论面板的「加载中…」空文本改为骨架屏 ——
  先给出结构、等待感更低，内容回来时也不会跳高度（对应技能 `content-jumping`）。

### 已审计通过、无需改动

无 emoji 图标（统一 lucide + `<Icon>`）· `prefers-reduced-motion` 已覆盖 · `viewport-fit=cover`
与安全区已处理 · 断点使用 142 处（375/768/1024/1440 均有覆盖）· 触达尺寸无 <44px 的可点元素 ·
z-index 层级已在 `BottomSheet` 注释中固化。

---

## [1.24.3] - 2026-10-16

> 第三轮真机反馈修复：抽屉跳转、时间滚轮取值、删除确认框、可达性补强。
> tsc 0 错误 · lint 0 error · vitest **56 文件 / 525 用例全绿** · build 成功。

### Fixed

- **抽屉项「点不动」的真根因**：读 Capacitor 安卓源码 `WebViewLocalServer.java:425` 确证 ——
  `if (path.equals("/") || (!lastPathSegment.contains(".") && html5mode)) return basePath + "/index.html"`，
  且 `CapConfig.java:36` 里 `html5mode` **默认 true**。本项目是**多页静态导出**（产物为
  `moments.html` / `timeline.html` 等带扩展名的文件），不是 SPA 单壳，所以 `/moments`、
  `/timeline`、`/dashboard`、`/me/favorites` 这些"末段不含点"的访问在原生壳里拿到的都是**首页**。
  新增 `lib/mobile/app-href.ts`：在原生壳里把路径补成真实存在的 `.html`（末段含点 → 跳过
  html5mode → 命中真实文件）；Web 端保持原路径。已核对 `www/` 下 13 个目标文件全部存在。
- **`SideDrawer` 彻底去掉 `drag`**：此前两版都保留 drag（先默认、后 `dragListener={false}`），
  抽屉内点击始终不可靠。抽屉本就有明确关闭方式（× 与点遮罩），横滑关闭不值得拿
  「行内点击可靠」去换。
- **时间滚轮「不管选什么都是 1 点到 5 点」**：第二版用 `Math.round(scrollTop / ITEM_H)`
  **推算**选中项，依赖"行高恰为 ITEM_H / spacer 恰为整数倍 / scroll-snap 吸附点恰在 i×ITEM_H"
  三个假设同时成立；真机上只要行高被字体、DPR 或安全区影响几像素就系统性偏移。
  第三版改为**直接测量**（各行 `offsetTop` 与容器中心比距离，与行高解耦），并**去掉 scroll-snap**
  （吸附会让停留位置与"用户以为选中的行"错位）、显式 `touch-action: pan-y`。
  另加保底输入：每行可直接点选 + 右侧 ▲▼ 步进按钮。
- **删除评论确认框**：此前 `window.confirm` 在 App 里是**安卓系统原生 alert**，与全站设计割裂；
  改为自绘弹层（图标 + 标题 + 说明 + 取消/删除）。
- **删除后数量不立即变化**：确认后**先从本地列表移除**（评论区标题与详情页评论数立即更新），
  再发请求，失败回滚；新增 `onCountChange` 回调，新发评论也会立即 +1。

### Changed

- **可达性补强（参考 ui-ux-pro-max 技能清单）**：技能脚本在 Python 3.9 下无法运行
  （`design_system.py` 用了 3.12+ 的 f-string 反斜杠语法），已改为直接按 `SKILL.md` 检查清单执行。
  · 为 `.m-press` / `.m-pressable` / `.m-btn` / `.m-chip` / `.m-choice` / `.m-card-pressable` /
  `.m-action-item` / `.m-seg-item` / `.m-tab` 统一补 `cursor: pointer`（禁用态 `not-allowed`）——
  此前设计系统的按压类一个都没声明，桌面端鼠标移上去是普通箭头。
  · 为上述类补统一 `:focus-visible` 焦点环（键盘可达性）。
  · 触达尺寸：`AddPhotoButton` 的关闭按钮 `h-9 w-9`（36px）→ `h-11 w-11`（44px，技能硬性下限）。

---

## [1.24.2] - 2026-10-15

> 第二轮真机反馈修复：抽屉点不动、时间滚轮回归、评论区体验、导出弹窗。
> tsc 0 错误 · lint 0 error · vitest **56 文件 / 525 用例全绿** · build 成功。

### Fixed

- **我的页面所有抽屉项点不动（真机严重）**：`SideDrawer` 面板用了 `drag="x"` 但没有
  `dragListener={false}`，整个面板都在监听拖拽 —— 手指点击时的微小抖动被识别成"正在拖动"，
  从而吞掉行内 `<Link>` 的点击。这正是「我的旅行 / 旅行画册 / 时间线 / 碎碎念 / 数据看板 /
  我的收藏 / 旅行圈点击都没有任何反应」的根因（`BottomSheet` 一直是 `dragListener={false}`
  + 专用把手，所以那边一直正常）。改为 `dragListener={false}` + `dragControls`，
  从标题栏起拖，保留横滑关闭手势。
- **时间选择改回滚轮（左小时 / 右分钟）**：第一版滚轮把 `onChange` 直接绑在 `onScroll` 上、
  且每次值变化都程序化改 `scrollTop`，构成反馈环（真机卡死/闪退）。这一版：① `onScroll` 只做
  140ms 防抖，**滚动停止后**才取值回写；② 程序化定位只在"与目标差 > 1px"时发生且期间屏蔽取值；
  ③ **内联在表单里**，不再是"抽屉里再开一层 BottomSheet"。
- **「确定后直接回到总览、时间没写入」**：根因是嵌套弹层互相干扰（关内层把外层也带走）。
  时间选择改为内联后只有一层 modal，且值在选择过程中实时回写，不会丢。
- **评论加载慢**：新增会话内缓存（按 postId），打开瞬间先用缓存渲染，同时后台
  stale-while-revalidate 拉最新 —— 不再每次点开都空白等待。

### Added

- **评论区升级为小红书 / 抖音 风格**：头像 36、昵称 +「我」标记 + 时间、正文留白、
  回复 / 点赞 / 删除动作行；层级更清晰。
- **删除自己的评论**：服务端 `serializeComment` 增加 `isMine`（由服务端判定，
  免去客户端再查"我的 id"），本人评论显示删除入口。
- **长按评论菜单**：长按 480ms（移动即取消，避免滚动误触）或右键 → 弹出小抽屉
  「分享 / 复制 / 删除」，删除仅本人可见。
- **导出记忆档案改为居中弹窗**：新增 `components/me/ExportArchiveDialog.tsx`，
  选形式 → 选旅行 → 导出；保存位置优先用 File System Access API（`showSaveFilePicker`）
  让用户明确选路径，不支持时退化为常规下载并提示。
- **旅行卡片导出（HTML）**：新增 `lib/modules/export/share-card.service.ts` +
  `GET /api/export/card?slug=xxx`，产出**自包含单文件 HTML**（样式全内联、HTML 转义防注入）：
  封面大图 + 标题/日期/地点 + 天数/行程数/照片数/花销统计 + 逐日行程时间轴 + 九宫格掠影，
  暖陶土配色并带打印样式 —— 打开即是一张分享卡片。

### 说明

- 评论「看不到内容」在服务端与构建产物上均核对正常（`curl` 帖子 67 返回 2 条带作者信息，
  CORS 允许 `https://localhost`；b47 的壳里 `apiUrl` 已内联 `https://travel-notes.yuanabd.cn`）。
  该问题属于 b47 之前"相对 `/api` 请求打到本地壳"，需更新到 b47+ 才生效；本轮在此之上
  补齐了缓存、删除与长按菜单。

---

## [1.24.1] - 2026-10-14

> 修复 v1.24.0 的真机回归：闪退、点不动、评论空白、时间改不了。
> tsc 0 错误 · lint 0 error · vitest **56 文件 / 525 用例全绿** · build 成功 ·
> 设计 token 无新增回退。

### Fixed

- **选择器被渲染在编辑面板背后（「时间/日期/名字都改不了」）**：`BottomSheet` 此前是
  `z-[95]`，而 5 个页面级全屏编辑器（`TravelInfoEditor` / `ItineraryEditor` /
  `MemoryComposer` / `TravelTimeline` / `AddPhotoButton`）都在 `z-[130]`。于是从编辑器里
  打开选择器（选日期 / 选时间 / 选行程）时，抽屉被渲染在编辑器**背后** —— 用户看到的是
  "点了完全没反应"。已把 `BottomSheet` 提到 `z-[135]`、`Toast` 提到 `z-[150]`，
  并把完整层级写进 `BottomSheet` 注释避免再次踩坑。
- **时间选择器滚轮存在反馈环（真机卡死/闪退且时间选不准）**：第一版用 scroll-snap 滚轮
  + 滚动监听回写值 + 程序化 `scrollTop` 定位，三者构成反馈环
  （scroll → setState → effect 改 scrollTop → 再触发 scroll）。改为**纯点选网格**：
  小时 24 格 + 分钟 12 档 + 常用快捷项 + 大号回显，无任何 scroll 监听、无程序化滚动，
  结构上不可能成环；触达 44×44 也更好点。已删除随之废弃的 `.m-wheel*` CSS。
- **相对 `/api` 请求打到本地壳（评论数 2 但列表全白）**：Capacitor 壳的页面源是
  `https://localhost`，组件里 `fetch('/api/...')` 会打到手机本地壳。已全量收敛：
  `components/` 与 `app/` 中 **33 处**裸 `/api` 请求改为 `apiUrl(...)`，补 18 个缺失 import；
  评论读写另补 `credentials: 'include'`。Web 端 `apiUrl` 返回原相对路径，行为不变。
- **`inert` 可能残留（全站点不动、输入框无法聚焦）**：`useModalLayer` 原按"打开时是否已
  inert"决定是否移除，嵌套 / 异常卸载时会漏；残留在应用根上即导致所有点击无效、
  输入框进不去。改为**引用计数**归还（计数归零无条件移除），且 `panel` 未就绪时不做 inert
  （那会把弹层自己锁死）。另加兜底自愈 `clearStrayInert()`：路由切换时若无弹层在用 inert
  就清掉残留。
- 花销「日期」改用品牌化日历（新增 `DateField` + `DateRangePicker` 单日模式），不再用原生
  `<input type="date">`。
- 修掉 `DateRangePicker` 里局部变量 `single` 遮蔽 `single` prop 的隐患（改名 `isSingleDay`）。

### Changed

- 评论抽屉高度：此前只有 `max-h` 没有 `h`，内容少时缩成很小一条；改为 `h-[62dvh]` 约半屏。

---

## [1.24.0] - 2026-10-13

> 新建旅行体验精修：把三个原生控件换成品牌化自绘组件 + 混合角色同行。
> tsc 0 错误 · lint 0 error · vitest **56 文件 / 525 用例全绿** · build 成功 ·
> 设计 token 欠债 404 → **401**（实际收敛，基线已收紧）。

### Added

- **`TimePicker`（自绘时间滚轮）**：行程的开始/结束时间此前用原生 `<input type="time">`，
  Android WebView 会拉起**系统圆盘钟表** —— 与全站暖陶土设计语言割裂，且各 ROM 造型不一致
  （真机反馈「这个圆形钟表挺丑的」）。新组件：双列 scroll-snap 吸附滚轮 + 中央高亮带 +
  上下渐隐遮罩；打开自动定位当前值；滚动切换给轻触觉；顶部常用时间快捷项；
  分钟按 5 分钟一档并对齐（不会出现滚轮里没有的值）。已接入 `AddItinerarySheet`、
  `ItineraryEditor`，原生 time 输入清零。
- **`SelectField`（品牌化下拉）**：原生 `<select>` 在 Android 上会拉起系统滚轮下拉。
  新组件字段外观与 `Field` 一致，点击拉起 `BottomSheet` 选项面板（整行大触达 +
  当前项勾选 + 可选副标题），已替换花销「选定行程」。
- **混合角色同行**：`roleMixOf` / `formatRoleMix`（纯逻辑，含单测）把同行者按关系
  聚合为「朋友 3 · 家人 2」，人数相同按关系名稳定排序；表单显示角色构成并在多角色时
  标注「（多角色同行）」；折叠摘要从「5 位同行」升级为「5 位同行 · 朋友 3 · 家人 2」；
  `GROUP` 标签改为「结伴 / 聚会」、hint 改为「朋友、家人、同事同团」。

### Changed

- **`DateRangePicker` 重做**（真机反馈「这个圆形弹窗做得挺丑的」）：
  ① 改用品牌化 `BottomSheet` —— 弹簧入场、可下拉关闭、接管系统返回，不再是从裸 `fixed`
  层凭空出现；② 日期格从**孤立圆圈**改为**连续色带 + 两端圆角**（按钮占满整列承载色带、
  内层 `span` 才是圆），一眼看出从哪天到哪天；③ 新增常用区间快捷项（今天 / 明天 /
  本周末 / 三天 / 一周）。三个调用方改为 `open` 控制并保持挂载，退场弹簧动画才播得完。
- **按钮按压反馈增强**：原先按压只有缩放（"像贴纸在动"）。为 `.m-press` / `.m-pressable` /
  `.m-btn` 的 active 态补上 `brightness` + `saturate` 的**压入表面**反馈，`.m-btn` 另加
  `--m-inset-lo` 内阴影收紧。`filter` 不参与布局、不与 `transform` 合成冲突，
  且这几个类都在 `prefers-reduced-motion` 降级列表内。

### 说明

- 未新增 `PARTY` 枚举值：`TravelType` 是数据库枚举，新增值需同时改 schema + 增量迁移 +
  8 处枚举清单（api 校验 / social feed 过滤 / space 服务 / 图标映射 …），任一处漏改会出现
  「存得进、筛不出」的静默不一致。产品真正要的是「一次旅行里可以有多种关系的人」，
  这由 `companions[].relation` 承载，`GROUP` 只是它的类型标签。

---

## [1.23.3] - 2026-10-13

> 一致性修复（无功能变化），由 token 门禁抓出的新增回退清零。
> tsc 0 错误 · lint 0 error · vitest 55 文件 / 519 用例全绿 · build 成功 ·
> check-design-tokens --check-baseline **无新增回退**。

### Fixed

- **图标尺寸自由取值 0 → 1**：`VersionCheckRow` 用了裸
  `<Loader2 className="h-4 w-4 animate-spin">`。规范 §6.1 要求图标只走 `<Icon>` 三档尺寸、
  §7 要求无限动画只能由 `Loader` 组件承载，已改为 `<Loader variant="ring" size="sm" />`。
- **直接 import lucide-react 90 → 91**：新增的 `StackedGallery` 位于 `components/social/`，
  不在 `ICON_SYSTEM_ALLOWLIST` 内。它本质是通用 UI 原语（堆叠卡组），已归位到设计系统层
  `components/mobile/`，同步更新 `PostDetail` 的引用路径 —— 既消除计数，也符合目录职责。
- **非标字号 86 → 87**：总览新增的「行程费用」明细用了 `text-[12px]`（不在 7 档字阶内），
  改用设计系统的 `.m-caption`（13px）。

### 说明

本轮不改基线，而是修真实问题 —— 基线是「存量欠债的可见账本」，
不是用来把新增违规合法化的。

---

## [1.23.2] - 2026-10-13

> 真机反馈修复批 + 花销绑定行程。tsc 0 错误 · lint 0 error ·
> vitest **56 文件 / 519 用例全绿** · next build 成功 · 版本 1.23.2/b44 一致。

### Fixed

- **Android 系统边缘返回直接退出 App**：上一轮只改了网页侧滑，但系统手势由 Activity
  处理，网页监听拦不住。现在 MainActivity 注册 `OnBackPressedCallback`，把系统返回
  转成网页事件 `window.__tiantuHandleBack`，不再走默认 `finish()`（默认就是回桌面）；
  `use-close-on-back` 监听该事件，有弹层先关弹层、无弹层才返回上一级。
- **社交互动（点赞/评论/收藏/举报/屏蔽）点了没反应、退出重进就丢**：已用内存复现
  确认根因 —— `social-write` 入队前先 `JSON.stringify`，而 `SyncQueue.enqueue` 又
  stringify 一次，库里存成「字符串的 JSON」；分发器只 parse 一次得到 string，
  `payload.postId` 为 undefined 直接抛「缺少 postId」，**fetch 从未发出**。
  修：social-write 改为**在线优先**（只有网络不可达才入队，认证/业务错误一律报错）；
  新增 `decodeSyncPayload` 兼容历史双重编码并拒绝 string/array 穿透；分发器不再
  `res.json().catch(()=>({}))`（2xx 但 `success:false`、重定向到登录页都必须抛错）；
  SyncEngine 增加 30s 定时回放（原先只在启动/网络变化触发）。
- **点赞/收藏接口非幂等**：POST 与 DELETE 都调同一个 toggle，队列重放一次就把用户
  刚点的赞撤销。改为 `setPostLike/setPostFavorite(postId, userId, 目标态)`：
  POST=确保已赞、DELETE=确保未赞，重复执行结果恒定。
- **行程上传的照片只有占位图标 / 点不开 / 全屏空白**（三个独立缺陷）：
  ① `getTravelTimeline`、`getTravelMemoryPhotos` 手拼 `/uploads/${key}` 漏掉绝对化，
  原生壳页面源是 `https://localhost`，相对地址被解析到本地壳必然 404。已三处统一收敛到
  `storageKeyToUrl`；② 行程缩略图是**裸 `img`**，没有 button/onClick、props 也没回调，
  点了必然没反应 → 加 `onOpenViewer` 并包 button，父级复用同一查看器；
  ③ 查看器只判 `open`，photos 为空时返回监听已入栈、body 滚动已锁，然后 `return null`
  → 空白且页面锁死 → 统一用 `opened = open && photos.length > 0`，顶部封面点击的集合
  兜底并入封面（`viewerPhotos`）。另：detail 接口 `images` 改为优先并入 `coverUrl`。
- **堆叠相册切换残留上一张、过渡卡顿**：离场卡只偏移 18px、留 0.55 透明度（旧图一直在
  屏里）；无离场/入场区分；touchmove 每帧 setState 掉帧；松手硬跳。已重做为方向感知三态
  （active 居中 / peek 停在行进方向一侧 / leave 沿反方向**完全滑出** 104%），方向按原始
  索引差值判定，touchmove 用 rAF 节流，卡片声明 `will-change`，松手恢复弹簧过渡。

### Added

- **花销绑定行程**：`Expense` 新增可空 `itineraryItemId`（`ON DELETE SET NULL`，
  删行程不连带删掉真实账目），含索引与外键；`apply-schema-migration.cjs` 补幂等 DDL。
  - 服务：`addExpense` **校验行程属于本旅行**（跨旅行/已删除/查询出错一律退化为
    「不绑定」，不因校验失败丢账）；`getTravelExpenses` 回传；timeline 每条行程带上
    其绑定花销（整数分求和）。
  - UI：记一笔表单新增「选定行程」下拉（按日期唯一匹配时自动预选）；花销列表回显归属；
    行程每条下方显示该行程花费合计；总览新增「行程费用」明细。
- 测试：新增 `travel-expense-itinerary.test.ts`（6 例）与社交同步 7 例。

---

## [1.23.1] - 2026-10-12

> 用户反馈 8 个 bug 的集中修复 + 相关体验优化。tsc 0 错误 · lint 0 error ·
> vitest **54 文件 / 506 用例全绿** · `next build` 成功 · 版本 1.23.1/b43 一致。

### Fixed

- **Web 端「进入空间」停留门户、闪烁不切换**：门户检测到登录后把入口指向 `/`，
  而 nginx 有 `location = / { return 301 /portal/; }` → 301 弹回门户，形成自环。
  现把「根路径该去哪」的决策上移到应用（需登录态）：middleware 未登录访问 `/`
  跳 `/portal/`（访客仍看落地页），已登录放行渲染应用首页；nginx `location = /`
  改为反代应用。
- **移动端省份弹窗跑到整页最底部**：CSS 中任何非 `none` 的 transform 都会让祖先
  成为 `position: fixed` 的包含块 —— `PullToRefresh` 内容层恒写 `translateY(0px)`、
  `m-enter` 动画 `fill-mode: both` 保留 `translateY(0) scale(1)`，抽屉因此相对
  内容容器而非视口定位。修：PullToRefresh 静止时不写 transform（下拉/回弹/静止三态）；
  抽屉 portal 到 `document.body`，并补 `m-sheet-up` 从屏幕下沿滑入。
- **旅行圈详情顶栏与手机状态栏重叠**：`/circle/*` 走「不挂 Navbar」分支，
  顶部安全区须页面自管而该页只有 `py-6` → 改用 `m-safe-top`。
  `/me/favorites`、`/me/followers` 同类问题一并修。
- **评论发送后列表不显示**：原生壳 `createComment` 只写本地同步队列
  （返回 `{ ok, local: true }`），而提交后立即从服务端重拉 —— 服务端此刻没有该数据。
  现新增 `pendingComments` 本地待同步列表，渲染时与服务端结果合并（按「父评论+内容」
  去重，同步完成后由服务端版本接管）。
- **屏蔽作者不可逆、退出软件后状态回退**：详情页把「已屏蔽」只放在本地
  `useState(false)`，既不读服务端状态也没有取消路径。现服务端 `getSocialPost`
  返回 `isBlocked`；前端改为可切换（POST 屏蔽 / DELETE 取消），乐观更新 + 失败回滚
  + toast，按钮文案区分「屏蔽作者 / 已屏蔽 · 点击取消」并把触达提到 44px。
- **侧滑返回直接退出 App**：`goBackOrHome` 用 `window.history.length > 1` 判断有无
  上一页，而 **Capacitor WebView 里该值恒 > 1** → `router.back()` 退到空白历史项，
  真机表现即「左滑回到手机桌面」。现新增 `lib/navigation-stack.ts` 自维护**只含本站
  路径**的导航栈（LayoutContent 每次 pathname 变化上报），`canGoBackInApp()` 作为
  可信判据，永不退出应用。
- **返回按钮未覆盖全部页面 / 位置不对**：`EdgeSwipeBack` 由「逐页挂载」改为挂到
  全局壳（所有常规页面共享），内部按 `canGoBackInApp()` 兜底并在 Tab 根页自动不响应；
  帖子详情返回键从「固定回 `/circle`」改为「返回上一级」；
  `/me/favorites`、`/me/followers` 的返回键从**右侧**移到**左侧**、由固定 Link
  改为返回上一级、触达 36→44px。

### Added

- `components/social/StackedGallery.tsx`：堆叠相册，支持**左右或上下**滑动切换、
  跟手位移、切换触觉、计数徽标、指示点、点击打开全屏查看器；无自动轮播
  （旧 `StackedImageSlider` 含 6s `setInterval`，违反规范 §1 第 3 条）。
  堆叠相册与 `PhotoViewer` 共用同一相册数组，避免下标错位。
- `components/mobile/VersionCheckRow.tsx`：「我的 → 抽屉 → 关于」中的版本行，
  显示当前 `v{version} (b{build})` 并可手动检测更新（三态反馈 + 触觉）。
- `lib/navigation-stack.ts` + `tests/unit/navigation-stack.test.ts`（7 例）。
- `.m-sheet-up` / `.m-fade-in` 两个受控动画类，并纳入 `prefers-reduced-motion` 降级。

---

## [1.23.0] - 2026-10-12

> UI 体验优化专项：Web 端 + 移动端一次性收敛。typecheck 0 错误 · `next lint` **0 error** ·
> vitest **499 全绿** · `next build` 成功 · 设计 token 欠债 **439 → 404** · 版本 1.23.0/b42 一致。
> 方案文档：`docs/design/UI优化方案-评审稿.md`（评审稿，含逐条证据与复现命令）。

### Performance（首屏）

- **桌面首页 582KB 地理数据移出首屏**：`HomeClient.tsx` 此前**静态 import** 地图组件，
  经 `lib/geo.ts` 把 `data/china-geo.json`（实测 **582,522 字节**）与 d3-geo 一并打进
  桌面首页首屏 chunk —— LCP 的最大单点。移动端（`HomeMobile.tsx`）早已用
  `dynamic(ssr:false)` 规避，本次补齐，两端策略一致。首页 First Load JS 降至 **129 kB**，
  地理数据落到独立懒加载 chunk（583 kB）。

### Fixed

- **iOS 输入聚焦自动缩放**：iOS Safari / WKWebView 在表单控件字号 < 16px 时聚焦会强制
  放大整页、失焦再缩回 —— 每点一次输入框整页跳一下。不能用 `user-scalable` 规避
  （伤害可访问性）。现于 `@media (max-width:767px)` 对 input/textarea/select 全局兜底
  16px，`.m-field-input` 单独声明，4 处 `text-sm` 输入控件改 `text-[16px]`；
  规范新增 §3.1 硬约束，checker 的 `ALLOWED_FONT_SIZES` 纳入 16。
- **焦点可见性**：全站 96 处 `outline-none` 但仅 7 处 `focus-visible`，且大量控件用
  `focus:ring` —— 而 `focus:` 对鼠标点击同样触发，键盘与鼠标态不可区分，键盘用户实际
  "摸黑"。脚本化把 37 文件 / 90 行的 `focus:ring|border|outline|shadow|z-` 改为
  `focus-visible:`（已含 `focus-visible` 的行跳过），引用数 7 → 229，残留裸 `focus:` 归零。
- **移动端键盘遮挡**：全项目此前 **0 处** `visualViewport`，《移动端UI精修方案2.0》§H.3
  明确要求却未落地。新增 `hooks/use-keyboard-inset.ts`（容差 24px 防地址栏误判、rAF 合并
  高频 resize、不干预滚动），用于评论面板与旅行详情底部 CTA。
- **视口高度**：全站 46 处 `min-h-screen`(100vh) → `min-h-dvh`（34 文件）。地址栏收起/展开
  时 100vh 会导致底部空白或内容被推出视口；dvh 桌面端与 vh 等价，可全站统一、零回归。
- **首页加载态**：此前是居中转圈 + 一行文字，随后整页跳变成版面完全不同的内容（CLS 与
  感知慢双输）。新增 `components/HomeLoading.tsx` 复刻真实版面的骨架；错误态补
  `actionLabel="重试"` —— 此前三处 `AsyncState` 都没传重试回调，用户看到"加载失败"
  却无路可走。
- **容器宽度不对齐**：`.container-custom`(1152) 与首页手写 `max-w-7xl`(1280) 并存，
  导致宽屏下**导航栏与首页内容左右边缘不对齐**。收敛为 `.container-page`(1152) /
  `.container-wide`(1280) 两档，首页统一为前者，与 Navbar/Footer 同档。
- **admin 表格窄屏撑破卡片**：`admin/social` 表格补 `overflow-x-auto` + `min-w-[560px]`。

### Changed（设计系统收敛）

- **`!important` 清零（19 → 0）**：根因都是"组件缺能力"，因此补能力而非压制样式 ——
  新增 `.m-chip-inverse`（图上反色 chip）、`.m-chip-sm`（小号状态 chip）、
  `ListSection flush` prop；3 处 `m-chip m-chip-active !h-11 !px-* !text-sm` 手搓 CTA
  改用 `<Button>`；Navbar / login 的多余 `!` 前缀去掉。
- **魔术圆角清零（8 → 0）**：`rounded-[28px]/[30px]/[26px]/[22px]/[2px]` →
  `rounded-2xl`(卡片档 20) / `rounded-sm`；TravelMobileClient 的"交替圆角"噱头移除。
- **字符冒充图标清零**：`SyncBadge` 此前用 `✓ ↑ ☁ !` 充当图标并写死 4 个 hex，
  改为 `<Icon>` + lucide，颜色走 `--m-*` token（该组件此前全项目零引用，属死组件）。
- **无限循环动画清零**：移除零引用的 `.m-soft-pulse`（3s 无限呼吸），同类问题
  （`.m-fab-glow`）此前已移除。
- **减动效降级补全**：`prefers-reduced-motion` 列表遗漏 `.m-tab-active-dot` /
  `.m-toast-bar`，减动效用户此前仍会看到这两个动画；已补入并写明维护约定。
- **断点契约显式化**：`tailwind.config.js` 此前没有 `screens` 键（全走隐式默认），
  实测倾斜严重（md 250 / lg 49 / xl 8 / 2xl 0），1024–1280 无专属档位。
  现显式固化 sm/md/lg/xl/2xl 并写明各档用途；首页卡片流补 xl/2xl 分档。
- **玻璃材质三档**：此前 50 个文件各自手写 `backdrop-blur-*`，同屏可现 3 种强度。
  收敛为 `.m-glass`(18px) / `.m-glass-thin`(8px) / `.m-glass-thick`(28px)，
  与 `--m-elev` 分级对应，并补 `prefers-reduced-transparency` 降级。
- **视觉手法收敛**：首页同屏曾叠背景光斑 + 手绘下划线 + `-6deg` 虚线印章 + 随机倾斜卡片
  四种"营造文艺感"手法；保留手绘下划线（唯一承载品牌手作感），去掉印章倾斜，
  地图角标改为发丝线 + 玻璃 + `--m-elev-1`。
- **Admin 纳入设计系统（最小切口）**：`AdminShell` 此前 `const Icon = item.icon`
  **遮蔽了设计系统的 `<Icon>`**，导致图标尺寸只能手写 `h-[18px]`（既非 16/20/24 三档，
  也非任何 token）；现改走 `<Icon size="md">`，`AdminNavItem.icon` 的 `any` 改
  `LucideIcon` 真类型。
- **动效一致性专项**：全站审计 `<button>` 是否缺失过渡/按压反馈，17 处候选中 14 处
  确认为误报（动效来自 `m-pressable`/`m-btn` 等共享类）；真缺的已修
  （省份抽屉展开/返回/关闭补 `m-press` 并把 40×40 提到 44×44、举报提交按钮补按压）。
- 首页容器与卡片栅格同步收敛；`app/api` 与业务层零改动。

### Added

- `hooks/use-keyboard-inset.ts`：虚拟键盘避让（全项目首个 visualViewport 实现）。
- `components/HomeLoading.tsx`：复刻真实版面的首页骨架。
- `.m-glass-thin` / `.m-glass-thick` / `.m-chip-inverse` / `.m-chip-sm` 四个受控类。
- `tests/e2e/a11y.spec.ts` **扩面**：拆为匿名组（3 页 + 表单命名）与**登录组**
  （首页/旅行/旅行圈/我的/时间线/碎碎念/搜索 7 页 + 无可读名按钮整体断言），
  axe 规则集加入 `wcag22aa`（含 2.5.8 目标尺寸、2.4.13 焦点外观）。

### Docs

- `docs/design/UI优化方案-评审稿.md`：评审稿（五大缺口 + 硬数据 + 复现命令）。
- 规范新增 §3.1（表单控件强制 16px）、§4.0（视口高度必须 dvh）；
  §3 规则补"不要给 input/textarea 加 `text-sm`"。
- token 基线收紧：`--update-baseline` → 439 → 404。

### 验证

- `npx tsc --noEmit` **0 错误**；`npm run lint` **0 error**（470 warning，存量基线）；
- `npm test` **53 文件 / 499 用例全绿**；`npm run build` 成功；
- `node scripts/check-design-tokens.mjs --check-baseline` exit 0（无回退）；
- ⚠️ 本机无 MySQL / Docker，**Playwright e2e（含新增 a11y 登录组）未在本机实跑**，
  将在服务端部署后补验。

### 分批提交

```
ce90434 perf-ui-P0a-desktop-map-lazy-focus-visible-ios-input
e505168 refactor-ui-P0b-tokens-a11y-motion-convergence
ac489b9 feat-ui-P1-keyboard-inset-container-a11y-skeleton
cc5a702 feat-ui-P2-motion-polish-material-hierarchy-admin-system
```

---

## [1.21.0] - 2026-10-07

> 评审第三批（收尾）：结构收敛 / 代码优化 / 测试基建。typecheck 0 错误 · `next lint` **0 error**
> （CI Lint 步骤此前必然失败）· vitest 498 全绿 · 版本 1.21.0/b40 五处一致。
> 说明：本批次前半段由上一位执行者完成但未提交，本次接续补齐剩余项并逐项复核。

### Fixed（确定性缺陷）

- **CI 由红转绿 —— lint 存量 3 个 error**：`npm run lint`（= `next lint`）退出码 1，
  与本次改动无关的既有欠账，但会让 CI 的 Lint 步骤一直失败：
  - `components/album/space/GalaxyAlbumScene.tsx`、`SpaceAlbumHUD.tsx`：空银河态顶栏的
    「返回」用裸 `<a href="/">`，改为 `next/link` 的 `<Link>`（顺带获得客户端路由与预取）；
  - `components/home/DanmakuSection.tsx`：空 `interface DanmakuSectionProps {}` 改为
    `Record<never, never>`。两者对 TS 等价，但后者不触发 `no-empty-object-type`；
    **不能**用 `Record<string, never>`——它带索引签名，会与 `forwardRef` 注入的 `ref` 冲突
    （已实测报 TS2322）。
- **mermaid「只改动态 import」不等于省体积**：上一轮把静态 `import mermaid` 换成运行时
  `await import('mermaid')`，但 effect 在挂载时即执行，**每个旅行详情页仍会下载该 chunk**，
  等于换个位置付同一笔体积（该 item 的收益此前并未真正兑现）。现在先查 DOM 是否存在
  `pre code.language-mermaid`，无图表则完全不加载；另补 MutationObserver 兜底
  「正文将来改成异步注入」的情形，以及渲染异常兜底（图表失败不再把详情页带崩）。
- **新增的 a11y 用例会假绿**：`playwright.config.ts` 全局注入登录后的 `storageState`，
  而 `a11y.spec.ts` 要验的恰恰是「未登录用户第一眼看到的页面」。现该文件显式
  `test.use({ storageState: { cookies: [], origins: [] } })` 走匿名态；否则 `/login`
  一旦加「已登录则跳转」就会静默扫到别的页面。注释里多写的 `/timeline` 一并修正
  （该页需登录，不属于匿名基线）。
- **`npm run lhci` 指向未安装的二进制**：补 `@lhci/cli@0.15.1` 到 devDependencies
  （`lighthouserc.json` 本身有效，仅缺可执行依赖）。
- **最后一处 `console.log`**：`components/album/space/galaxyEngine.ts` 的「自适应画质切换」
  调试输出改走 `logger.debug`。全项目 `console.log` 归零（仅剩 logger 自身实现）。

### Changed（结构收敛）

- **相册解锁三弹窗状态机收敛**：`AlbumUnlockModal` / `PixelUnlockModal` /
  `SpaceUnlockModal` 三份同构的 fetch + error + verifying 逻辑抽为
  `hooks/use-album-unlock.ts`；三套刻意设计的视觉（旅行暖色 / 像素存档点 / 银河玻璃）
  刻意保留，仅共享状态与 API，并补 `role="dialog"` / `aria-modal` / `aria-label`。
- **admin 后台暖灰归一**：714 处 `gray-N` → 新增 `warm-N` 数字阶（stone 暖灰系，
  与 `gray-N` 亮度逐档对齐，替换后视觉零跳变），后台从「第三套色系」并入项目 token 体系。
- **结构化日志收口**：video-upload / mailer / video-transcode / prisma-adapter /
  admin send-code 的裸 console 输出改走 `logger`（JSON 行，便于采集与告警）。
- **`travel-stats.ts` 去 any**：`m: any` / `v: any` 换成显式结构类型
  （StatMedia / StatMemory / StatTravelRow），并注明「loadMyTravels 的 select 只取
  storageKey，THUMBNAIL 过滤在 where 完成」这一原本隐式的约定。
- **设计 token 与依赖审计进 CI**：token 走 `tokens:check` 基线门禁（**阻塞**，
  只拦新增回退）+ `tokens` 全量报告（不阻塞，保留欠债可见性）；`npm audit --audit-level=high`
  仍为报告模式——上游公告不该直接卡住发布。

### Added（测试基建）

- `tests/e2e/a11y.spec.ts`：axe-core 对 /login · /admin/login · /download 断言无
  critical / serious 违规，并断言不存在「无可读名的按钮/链接」。
- `lighthouserc.json`：脚本体积预算（script ≤ 500KB / total ≤ 1.5MB）+ LCP 警戒，
  用于拦住 mermaid 这类重库再次被静态引入。
- **设计规范「基线回归门禁」`npm run tokens:check`**：上一轮把 `check-design-tokens`
  接进 CI 时用的是报告模式，而报告模式**拦不住回归**；`--strict` 又因存量 439 处等于永久红灯。
  故新增 `--check-baseline`：把每条规则的当前计数固化到 `scripts/design-token-baseline.json`
  （**逐规则**比对，避免「A 规则 +3、B 规则 -3」被总数掩盖），只要求「不得多于基线」；
  收敛一批后跑 `--update-baseline` 收紧。实测：临时写入一处 `#123456` + `text-[17px]`，
  门禁以 exit 1 精确报出 `硬编码 hex 颜色: 77 → 78（+1）` 与 `非标字号: 100 → 101（+1）`，
  移除后恢复 exit 0。
- 新脚本：`npm run tokens` / `npm run tokens:check` / `npm run test:a11y` / `npm run lhci`。

### 暂缓（本次明确不做，附实测依据）

- **admin 移出设计 token 豁免名单**：实测把 `components/admin/` + `app/admin/` 从
  `THEME_ALLOWLIST` 移除后，报告从 335 处涨到 **578 处（+243）**，且多为移动端专用规则
  （字阶 / 图标尺寸 / 字符图标）产生的噪音。与其把门禁直接变红，不如与「admin 全面重设计」
  一起做；当前 admin 欠债已以 info 形式可见。
- **`travel.service.ts` 行级 any（32 处）**：正确解法是改用
  `Prisma.TravelGetPayload<{ include: ... }>` 真类型；手写结构类型会给出「看似类型安全、
  实则可能与运行时形状不符」的虚假保证，风险高于收益，推迟。
- ResponsiveShell 整页双树（`hidden md:block` 57 处）、globals.css 拆分。

### 验证

- `npm run typecheck` **0 错误**；`npx next lint` **0 error**（471 warning 为存量基线）
  → `npm run lint` 退出码 0，CI Lint 步骤恢复；
- `npm test` **53 文件 / 498 用例全绿**；
- `npm run tokens` 无回退（原有 7 条规则 335 处 / 待处理合计 439 处，与 1.20.0 一致）；
  `npm run tokens:check` exit 0，且已实测能拦住新增违规（见上「基线回归门禁」）；
- `npm run build` **成功**（BUILD_EXIT=0）；
- **mermaid 体积收益实测**（对照 `.next` 编译产物）：mermaid 落在两个独立懒加载 chunk
  （200 KB + 406 KB），且**不在** `/travel/[slug]` 的 21 个初始 chunk 中——该路由
  First Load JS 为 232 kB，装不下 606 KB 的 mermaid。即「没有图表的详情页不付这笔体积」
  成立；此前只改动态 import 时，chunk 仍会在每次挂载后被下载；
- Playwright 用例发现自检：全套 **73 用例 / 17 文件**（含新增 a11y 4 例），`--list` 通过；
- 版本一致性自检 **8/8 通过**：package.json · package-lock.json · lib/app-version.ts ·
  android/app/build.gradle · scripts/build-mobile.cjs。
- ⚠️ **未在本机执行的部分**：本机无 MySQL（3306 未监听），Playwright e2e（含新增 a11y 用例）
  与 `lhci autorun` 都需要运行中的服务与数据库，未实跑；建议在具备数据库的环境补跑
  `npm run test:a11y`，并首次运行 `npm run lhci` 校准体积预算阈值。

---

## [1.20.0] - 2026-10-07

> 评审第二批：UI / 无障碍 / 设计 token 收敛。typecheck 0 错误 · vitest 498 全绿 ·
> lint 与 check-design-tokens 无回退。

### Added（桌面 a11y 基线）

- **全局键盘焦点环**：`globals.css` 增加 `:focus-visible` 兜底 outline（跟随主题强调色，
  键盘导航可见、鼠标点击不触发）。此前桌面主路径大量按钮/链接无可见焦点样式，键盘用户"摸黑"；
  移动端早有 `--m-ring`，桌面补齐同一层底座。
- **表单 label 关联**：登录页（用户名/密码/确认密码）与后台登录页补 `htmlFor`/`id` 与
  `autoComplete`——点击 label 可聚焦、读屏可播报。
- **纯图标按钮 aria**：Navbar 退出登录按钮补 `aria-label`（同文件其余图标按钮均有，唯漏它）。
- **封面图语义 alt**：首页进行中旅行封面、旅行详情 hero 封面、后台相册列表封面
  由 `alt=""` 改为真实标题（27 处 `alt=""` 中的语义封面类；纯装饰占位保持空 alt）。

### Changed（设计 token 收敛）

- **`.card` 硬编码 hex → token**：`dark:bg-[#161B22]/75 dark:border-[#2C343E]` →
  `dark:bg-shell-surface/75 dark:border-shell-line`（值相同，token 已有）。
- **冷灰 `#3D4852` 清零**（14 处 / 7 文件）：与暖色板 `travel-ink` 混用导致同屏色偏，
  统一替换为 `travel-ink`（admin 改密页 / admin 首页 / 两处登录页 / PostMetaPanel /
  LoginDoor / MomentsStrip）。
- **次级页顶部留白对齐**：`LayoutContent` 次级分支 `md:pt-20` → `md:pt-16`，
  与 travel/home 分支及 Navbar 实际高度（h-16）一致，消除页面切换时的呼吸感跳变。
- **错误红对比度达标**：浅色 `--danger-soft` `#E06C6C`（3.0:1，低于 AA）→ `#B4535B`
  （≈4.6:1）；暗色保持 `#E06C6C`（深底上原值已达标）。
- **admin 后台暖灰归一**：新增 tailwind `warm` 数字阶（stone 暖灰系，与 gray-N 亮度逐档
  对齐，批量替换后视觉零跳变），admin 全部 **714 处** `gray-N` → `warm-N` ——
  后台从"第三色彩世界"并入项目 token 体系，色温与全站暖陶土色板一致。
- **v4 M5 组件正式接入线上**（组件在 `/dev/ui/v4` 预览台已备好但从未接线）：
  - 旅行编辑链路 5 处逐字复制的内联主 CTA（新建旅行表单 / 保存信息 / 添加行程 /
    添加这一天 / 保存回忆）→ 统一 `<Button>`（lg 52px 与原高度一致）；
  - 登录页相册解锁面板：字段 → `<Field>`，主按钮从「m-chip 加 !important 硬顶」
    → `<Button>`（v4 预览台点名的两处欠账）；
  - MomentsStrip 手写骨架屏 → 统一 `mobile/Skeleton`（shimmer + 行宽错落）。
- **HomePanel 抽取**：桌面首页同一串卡片样式逐字复制 3 处 → 收敛为单一容器组件。
- **桌面首页补齐「进行中的旅行」**：移动端 R1 改版的模块此前桌面没有（双端信息架构漂移），
  现已对齐——归档入口与移动端同口径（添加照片 / 安排行程 / 完成并归档），归档后
  `onRefresh` 复用首页同一次取数。
- HomeClient 移除迁移遗留的 `no-img-element` 死注释（下方已是 `<Image>`）。

### 验证

- typecheck 0 错误；vitest 53 文件 / 498 用例全绿；lint 无新增告警；
  `check-design-tokens.mjs` 报告模式无回退（439 处存量欠债与基线一致）。
- 版本 1.19.0/b38 → **1.20.0/b39**，四处版本一致自检通过。

---

## [1.19.0] - 2026-10-07

> 全维度代码评审后的第一批确定性修复（P0）。评审基线：typecheck 0 错误、vitest 全绿、
> 移动端/桌面/admin 三套 UI 的 token 与交互逐行核对。

### Fixed（确定性 bug · 9 项）

- **暗色用户冷加载闪白屏**：theme class 此前等 Navbar 水合后才从 localStorage 恢复，
  html 底色固定亮色——暗色用户每次冷加载先画亮色首帧。`app/layout.tsx` `<head>` 加
  阻塞式内联脚本先于首帧完成 `classList.add('dark')`（与 Navbar 同一 key）。
- **HomeClient FeatureCard className 拼接事故**：`shadow- lg:p-8[…]` 是两个无效类，
  lg 屏丢加宽 padding 与预期阴影 → 拆回合法写法。
- **8 处无效透明度修饰符**（样式静默失效）：Tailwind 3 默认刻度不含 /12 /16 /18 /72 /97，
  编译产物中不存在这些类。涉及 HomeMobile（地点 chip 半透明白底、卡片日期弱化）、
  TravelMobileClient、TravelPhotoViewer（左右翻页按钮底色）、ProvinceCityPanel、
  MobileProvinceDrawer，统一改为任意值写法 `/[0.x]`。
- **深链返回行为**：`router.back()` 在通知/分享深链进入时会把用户退出站点。
  新增 `lib/navigation.ts#goBackOrHome`（有应用内历史 → back，否则 fallback），
  统一接入 EdgeSwipeBack / UserProfile / TravelDetailShell / LargeTitle
  （LargeTitle 原实现无历史且无 back 参数时会卡住，一并修复）。
- **弹层不接管物理返回键**：Android 返回键/浏览器返回在弹层打开时直接离开页面。
  TravelPhotoViewer 已验证的 pushState+popstate 模式抽为 `useCloseOnBack` hook
  （补齐嵌套语义：栈序保证逐层关闭），接入 ui/Modal、BottomSheet（含 ActionSheet）、
  SideDrawer、CommentPanel。
- **碎碎念空态 CTA 甩访客去后台登录页**：首页空态「写一条碎碎念」href=/admin/moments
  → 改跳 /moments（页面内有写入口）。
- **Footer 占位死链**：移除 mailto:your@email.com / github.com 脚手架占位，
  「联系方式」改为「获取应用」→ /download。

### Changed

- **花费金额改整数分存储**（精度修复）：`Expense.amount Float(元)` → `amountCents Int(分)`。
  浮点元直接求和会累积 0.1+0.2 类二进制误差；整数分求和永不丢精度。
  - 迁移内嵌 `scripts/apply-schema-migration.cjs`（幂等、值保持）：加列 → 元×100 回填 →
    删旧列。**特意在启动路径、prisma db push 之前执行**——新 schema 已删 amount 字段，
    db push 会 DROP 该列，回填不先行则历史金额永久丢失。
  - 元↔分换算单一事实源 `lib/modules/travel/money.ts`；API/前端契约仍是「元」，
    Web 与移动端 App 均无需感知；合计在整数分上求和后转回元。
  - 新增 `tests/unit/money.test.ts`（往返无损 / 0.1 类收口 / Int 上限 / 浮点对照）。
- **CSP 收紧**：生产 `script-src` 移除 `'unsafe-eval'`（React19/Next15/mermaid/katex
  运行期均不需要）；开发模式 HMR 依赖 eval 仅开发保留。
- **CORS 白名单收口**：允许主机名改由 `CORS_ALLOWED_HOSTNAMES` 环境变量配置
  （默认值保留历史域名与服务器 IP 兼容存量部署），换域名不再需要改代码。

### 验证

- typecheck 0 错误；vitest **53 文件 / 498 用例**全绿（+5 金额精度用例）；prisma schema valid。
- 版本 1.18.2/b37 → **1.19.0/b38**，四处版本一致自检通过。

---

## [1.18.2] - 2026-09-30

### Added（网站备案信息 · ICP / 工信部备案号 / 公安联网备案号）

- **备案信息补全**：`lib/icp.ts` 扩展为四类编号的单一来源 —— 网站 ICP `赣ICP备2024031528号-2`
  （www.yuanabd.cn 主站及 travel-notes / learn 子域名共用）、App ICP `赣ICP备2024031528号-4A`、
  工信部备案号 `30178737190355077`、公安联网备案号 `粤公网安备44010602017246号`（编号 44010602017246）。
- `components/IcpLicense.tsx` 改为四行「标签 + 可点击编号」：ICP（网站）→ 工信部备案系统、
  ICP（App）→ 工信部备案系统、工信部备案号 → 备案查询页、公安备案号（带官方警徽标识
  `public/brand/gongan-beian.png`）→ 全国互联网安全管理服务平台查询页；末行保留工信部备案系统网址。
  展示位沿用 6 处：账号设置 →「关于」、登录页、移动端首页底部、门户首页页脚、全站页脚、APK 下载页。
- **安装包内同步**：`android/app/src/main/res/values/strings.xml` 增加 `site_icp_license` /
  `miit_filing_no` / `police_filing_no` / `police_filing_query_url`；`AndroidManifest.xml` 同步增加
  4 条 `<meta-data>`；`public/icp-license.txt` 补全网站 + App 备案信息。
- **主站 www.yuanabd.cn**：新增 `site/yuanabd/filing-snippet.html`（页脚备案信息片段，唯一版本来源），
  `site/yuanabd/README.md` 增加部署目标（`public/brand/gongan-beian.png` →
  `/var/www/yuanabd/img/gongan-beian.png`）与 index.html 改动 ⑥。

### Changed

- 版本 1.18.1/b36 → **1.18.2/b37**（`bump-version.cjs`；typecheck 0 错误、vitest 493/493）。

### 验证

- APK：26,271,954 字节、SHA-256 `8a54cc5e…`；`aapt2 dump resources` 可读出四个编号，
  AndroidManifest 6 条 meta-data 均在；`apksigner` 证书 MD5 仍为 `f67e57f3…`（与备案登记一致）。

### 部署（2026-09-30）

- 生产 `.env` 对齐 1.18.2 / 37 + 新更新说明，`server-rebuild.sh` 重建上线：`/api/health` 与
  `/api/version` 均返回 1.18.2 / 37，`/download` 页直出四项备案信息与警徽。
- APK 复发布至 https://travel-notes.yuanabd.cn/downloads/tiantu.apk（新副本 `tiantu-20260930-v1.18.2-b37.apk`）。
- 主站 www.yuanabd.cn 页脚上线（index.html 备份于服务器 `~/backups/`）。
- learn.yuanabd.cn（learn-workbench 项目，不在本仓库）：落地页页脚已加入同一备案信息并**已上线**
  （其 apt 源 debian-security 502 + 服务器带宽限制使常规 Docker 重建不可用，改用「以现有镜像为基座
  只重编译 Next 产物」的快路径，约 40 秒完成，详见改动记录）。

---

## [1.18.1] - 2026-09-29

### Added（App 备案号 · 赣ICP备2024031528号-4A）

- **应用内展示备案编号**：按《工业和信息化部关于开展移动互联网应用程序备案工作的通知》与各应用商店
  上架规范（小米《APP备案编号的应用内展示指南》、华为/OPPO/vivo/应用宝同源要求）——App 内需在
  **显著位置**展示 App 备案编号，且编号可点击（或在编号下方）跳转工信部备案系统
  https://beian.miit.gov.cn/ 供用户查询。新增：
  - `lib/icp.ts`：备案号与备案系统地址单一来源（`ICP_LICENSE` 默认 `赣ICP备2024031528号-4A`；
    可用 `NEXT_PUBLIC_ICP_LICENSE` / `NEXT_PUBLIC_ICP_LICENSE_QUERY_URL` 覆盖）。
  - `components/IcpLicense.tsx`：统一展示块（「ICP 备案号：<编号>」+「工信部备案查询：<网址>」，
    两个链接均可跳转备案系统；根节点带 `data-icp-license`）。
  - 展示位置 6 处：**账号设置 →「关于」（新，规范推荐位）**、登录页（App 首屏）、移动端首页底部、
    门户首页页脚、全站桌面页脚、APK 下载页。
- **安装包内可扫描**：`android/app/src/main/res/values/strings.xml` 新增 `icp_license` /
  `icp_license_query_url` 字符串资源；`AndroidManifest.xml` 的 `<application>` 新增同名
  `<meta-data>`（运行期亦可用 `PackageManager.GET_META_DATA` 读取）；新增 `public/icp-license.txt`
  随静态壳打进 APK 的 `assets/public/icp-license.txt` —— 应用市场/备案核验扫描安装包
  （resources.arsc / AndroidManifest / assets / 内嵌 HTML）时均可读到备案号。
- 「账号设置 →「关于」」区块同时展示当前版本（v1.18.1 · build 36）。

### Changed

- 版本 1.18.0 / build 35 → **1.18.1 / build 36**（`scripts/bump-version.cjs`，`verify-version.cjs` 通过），
  OTA 更新说明同步更新（`app/api/version/route.ts`）。
- 重新打包 release APK：沿用 `tiantu-release.keystore`，包名 `com.tiantu.app`、签名与公钥不变，
  继续与已通过的 App 备案信息一致。

### 验证

- `npx tsc --noEmit` 0 错误；`npx vitest run` **493/493（52 files）** 通过。
- 静态壳 `www/`：20 个文件含备案号明文（15 个 HTML + 4 个 JS chunk + `icp-license.txt`）。

### 部署（2026-09-30）

- 生产 `.env` 的 `APP_VERSION` / `APP_BUILD_NUMBER` / `APP_CHANGELOG` 同步为 1.18.1 / 36（改动前已备份），
  `scripts/server-rebuild.sh` 完成 Docker 重建上线：`/api/health` 返回 1.18.1/36，`/download` 页直出备案号。
- APK 重新打包并复发布至 https://travel-notes.yuanabd.cn/downloads/tiantu.apk（SHA-256 `ae65426a…`，
  签名 MD5 `f67e57f3…` 与备案登记一致）。

---

## [1.18.0] - 2026-09-27

### Added（移动端 UI 精修 3.0 · 空间与旅行圈）

- **旅行圈真实类型筛选**：修复话题 chips 假筛选（点了没有任何效果）——改为按同行关系
  （独旅/与TA/与家人/与朋友/与闺蜜/结伴）真实过滤，API 新增 `travelType` 参数，
  recommended 热度缓存按类型隔离；筛选空态文案与「看全部」按钮配套。
- **旅行圈无限滚动**：IO 哨兵自动加载下一页（手动按钮保留兜底），底部加载/到底状态行。
- **空间退出确认 iOS 化**：`window.confirm` 浏览器弹窗 → ActionSheet（破坏性项红色）。
- **空间详情滚动折叠栏**：hero 滚出视口时浮出空间主题色毛玻璃 compact 栏（返回+空间名+设置）。
- **图片加载淡入**：通用 `m-img-fade`（onLoad 渐显，reduce-motion 直出），旅行圈封面与空间相册接入。
- **按压与 toast 统一**：空间卡片/详情行接入全局按压弹簧体系；列表页自绘 toast 收敛到全局
  ToastHost；旅行圈卡片接入 `m-card-pressable`。
- **清理**：旅行圈 3 处 `!important` 尺寸覆盖（违反规范 §2.6-10）移除；日期区间改为中文格式
  （`1月1日 – 1月5日`，跨年带年份）。

---

## [1.17.0] - 2026-09-27

### Added（移动端 UI 精修 2.0 · 流畅感与原生感）

- **按压弹簧化**：所有可按元素统一「按下快进（0.1s ease-out）、松手弹簧过冲回弹（0.4s spring）」两相位；档位收敛为控件 0.96 / 大卡片 0.985 / 小按钮 0.94。
- **BottomSheet / SideDrawer 2.0**：把手与标题栏跟手拖拽（内容区滚动不受干扰）、下拉过半或快速一甩直接关闭、不足弹簧回弹；进退场统一弹簧动画——关闭不再「瞬间消失」。13 个使用方零改动自动受益。
- **方向感知页面转场**：进入更深路径新页右滑入（push）、返回时左滑回（pop）、Tab 间轻淡入；底部 Tab 栏移出转场层，从此可以安全使用 translate 动画。
- **大标题滚动折叠**：`LargeTitle` 滚出视口顶部时浮出毛玻璃 compact 栏（返回键 + 居中小标题），16 处页面自动获得；IntersectionObserver 哨兵实现，零 scroll 监听。
- **下拉刷新 iOS 化**：纯 spinner 跟手旋转（进度 ×180°）、去掉文字标签、松手弹簧收位。
- **原生状态栏随主题联动**：新增 `@capacitor/status-bar`，图标风格与底色随暗色模式实时切换；新增 `@capacitor/keyboard`（resize=native）避免键盘遮挡弹层输入。
- **边缘右滑返回**：二级页（旅行详情/帖子详情/设置/收藏/通知/关注粉丝）左缘右滑即整页+Tab 栏方向性退场返回。

### Fixed
- `viewport-fit=cover` 缺失导致 `env(safe-area-inset-*)` 恒为 0（刘海/挖孔屏安全区退化为固定 20px）——已导出 Next viewport 配置。
- `theme-color` 写死 `#FAF6EE` 不随暗色切换——现由 `ThemeColorSync` 实时同步（Web meta + 原生状态栏共用一个观察器）。
- Android 12+ 拉伸 overscroll 效果未禁用——`overscroll-behavior-y: none`；全局 `touch-action: manipulation` 消灭 tap 高亮/双击延迟；界面框架禁长按选中。
- 方向转场动画 `fill-mode: both` 残留 transform 会把容器内 `position:fixed` 后代（折叠栏）锚点拖走——动画播完即移除动画类。

---

## [1.16.0] - 2026-09-25

### Added
- **「我的空间」模块（新）**：`/space` 空间列表 + `/space/[slug]` 空间详情页，取代原 `SpacePanel` 弹窗。
  - 空间详情含五段：一起记录的旅行 / 一起经营的相册 / 正在规划 / 最近的共同回忆 / 空间动态，外加成员与邀请。
  - 创建空间时可选类型（情侣 / 家庭 / 朋友 / 独旅 / 其他），**每类一套清新淡雅配色**（色源 Radix Colors，明暗双主题，WCAG AA 已逐项校核）。
  - 成员管理升级：角色调整（主人/成员/访客，保留最后一位主人）、邀请码可选角色与有效期、邀请记录三态（待使用/已使用/已过期）、移除与退出。
  - 空间动态复用既有 `AuditLog`（零改库），内容归属显示「谁创建的 / 最近谁改的」。
- 新增 `GET /api/spaces/[id]/overview`（一次取回空间详情页全部数据）、`PATCH /api/spaces/[id]`（改名/改简介/改类型/换封面）、`PATCH /api/spaces/[id]/members`（角色调整）。
- 组件预览台新增 `/dev/ui/space`（五套主题并列评审，生产构建 404）。
- 维护脚本：`scripts/backfill-space-member-userid.cjs`（回填成员 userId）、`scripts/gc-orphan-spaces.cjs`（孤儿空间治理，默认 dry-run）、`scripts/space-preview-shots.mjs`（预览台截图）。

### Fixed
- **空间协作被一列数据挡死**：`SpaceMember.userId` 在「加入空间」与「创建空间」两条路径里都从不写入，而权限判定有 username 与 userId 两套键 ——
  用邀请码加入的成员**看不到也改不了**空间内任何内容；`getUserCapabilities` 又把「查不到成员身份」当成单用户 `OWNER`，**成员越权**拿到主人能力。现已写入侧补齐 + 双键查询，并附回填脚本。
- **相册读路径漏了空间范围**：`listAlbums`/`getAlbum` 只认 userId，而 `canManageAlbum` 已允许空间成员编辑 —— 成员看不到彼此的相册却能改。现与 `listTravels` 统一走 `lib/modules/access/space-scope`。
- **中文名空间创建 100% 失败**：服务端 slug 只接受 ASCII，而前端生成的是中文 slug。现由服务端派生（中文名回退 `sp-xxxxxxxx`），前端不再填 slug。
- 后台空间管理创建时不传 `spaceType`，导致后台建的空间类型恒为「其他空间」；现已补类型选择并显示类型徽标。
- 空间加入/角色/统计的文案拼接重复（「调整了权限成员」「邀请了新成员邀请」）。
- `tests/e2e/me-archive.spec.ts`：统计断言会被 `CountUp` 动画中间帧误伤（整套跑首次必挂、重试必过），改为读取稳定值。

### Changed
- 《移动端设计规范》新增 **§2.8 受控多主题（仅空间模块）**；`scripts/check-design-tokens.mjs` 新增第 11 条 `spaceTokenLeak`（`--space-*` 只允许出现在空间模块范围内，实测 0 泄漏）。
- `/me` 的「我的空间」入口改为跳转 `/space`；旧 `components/space/SpacePanel.tsx` 删除。

---

## [1.0.0] - 2026-09-01

### 版本重置 · 全新起点
- 删除全部历史版本标签（v1.0.0~v3.0.1），从 1.0.0 重新开始版本号（versionCode=1）。
- 移动端（甜途 App）正式上线：媒体绝对 URL 修复、Cookie Secure、OTA 版本机制、游客可浏览公开内容。
- 包含阶段 A 性能优化（API 缓存头、统一取数层、查询优化、媒体直出、限流）。

---

# Changelog

本项目所有值得注意的变更均记录于此。格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [3.0.1] - 2026-08-30

### Fixed
- 相册正确性止血（全面体检 Phase A）：
  - TravelBook 加载失败无限转圈（补 res.ok/失败态 UI/重试/AbortController）
  - 城市画册 React key 重复（travelId 恒 0 → 新增稳定 bookKey）
  - 删相册/移除媒体打碎其他相册或回忆引用（新增 AlbumMedia/MemoryMedia 引用检查）
  - 素描本 Escape 恒穿透（分层退出：查看器 > 目录 > 整本）
  - 素描本触屏拖拽翻页不跟手（touch 手势支持 + pointercancel 回弹 + 纵向滚动意图识别）
  - /album viewMode hydration mismatch（改挂载后读 localStorage）
  - 城市画册章节倒序（改日期升序，DAY 01=第一天）+ 跨源画册去重（Travel 优先）
  - 城市串册（findCityByName 收紧为精确/行政后缀/结尾/长查询四级）

### Security
- 油画链路 SSRF 根治（同源强校验，杜绝反斜杠/编码绕过）+ 同图计费去重 + 每用户限流
- /api/uploads 扩展名白名单（拒 .sql/.db/.svg 等）+ 单段 Range/206 实现
- 中间件：/api/admin/settings 移出公开白名单（子路由均自带鉴权）+ 段边界匹配
- 验证码日志脱敏（生产不落明文）；secret-crypto 解密失败留痕
- 删除含明文密码的 setup.sql

### Added
- 后台「油画生成」设置 Tab：总开关（DB 优先/环境变量回退）+ DashScope API key 在线管理（AES-256-GCM 加密落库，只回打码掩码）

### Removed
- 死代码清理：PhotoRiver/ParticleImageBg/GalaxyBackground/AlbumLightbox 组件、TravelBook 内 215 行死 Reader、/albums/[id] 死路由、复数 /api/albums 与 /api/video 路由（测试重定向到现役路由）
- 孤儿依赖 markmap-common/lib/view；@types/* 与 @capacitor/cli 移至 devDependencies
- v1.x 裸机部署时代文件（migrate-db.cjs/deploy.sh/ecosystem.config.js）

## [3.0.0] - 2026-08-25

### Added
- 产品定位升级「行迹 · 个人旅行记忆空间」（去情侣化）
- Capacitor Android 移动端（离线 SQLite、同步中心、APK 构建链）
- 多元旅行场景：Travel.travelType + companions（独旅/情侣/家庭/朋友/闺蜜/结伴）+ Space.spaceType + 相册类型分组/同行者筛选 + 档案「和 TA 们去过」聚合
- 旅行画册 2.0（Post 城市聚合出册）+ 内容管理 2.0（文章可见性 × 旅行圈分享解耦）
- UI V2/V3：品牌色暖陶土统一、语义 token、ui/ 组件库补全、暗色归一、移动端地图触摸手势

### Fixed
- Prisma Json 序列化严重 bug（jsonStrings:true）修复 companions 写读全崩
- MySQL 枚举迁移三步走（COUPLE→SPACE）修复部署顺序 bug

## [2.5.0] - 2026-08-16

### Added
- Travel 移动端记录（Phase 3 补充）：
  - 新增 /travel/[slug]/record 记录页（标题/内容/心情）
  - 新增 /api/travels/[id]/memories 与 /api/travels/by-slug/[slug]
- UI/性能（Phase 6）：全站图片迁移到 next/image（旅行/相册/地图/首页/上传等），视频播放器动态导入
- Media 2.0（Phase 4）：
  - 上传生成 Thumbnail/Preview/Blur 媒体变体并写入 MediaVariant
  - 新增 scripts/migrate-media.cjs（PostImage LongBlob → 本地文件 + Media 记录）
- Timeline 统一（Phase 5）：
  - timeline.service 优先读取 TimelineItem，回退 Travel/Memory
- UI/UX+性能（Phase 6）：
  - 旅行详情页 VideoPlayer 改为动态导入
- 工程化收尾（Phase 7）：
  - 新增 docs/BACKUP_AND_MONITORING.md（定时备份/恢复演练/监控/错误追踪）
- Travel 2.0 前台（Phase 3，进行中）：
  - Travel 模型增加 content/tags/location/cover 文章兼容字段
  - /travel 列表页优先读取新 Travel 模型（未迁移时回退旧 Post）
  - 新增 scripts/migrate-travels.cjs（Post(type=travel) → Travel）
- 安全与隐私补漏（Phase 1）：
  - 相册 API 服务端访问控制（album_token），前台解锁弹窗
  - 邮箱验证码落库（VerificationCode，只存哈希）+ nodemailer SMTP 发送
  - middleware CSRF Origin 校验 + 存储键 crypto.randomUUID
- 数据模型收敛（Phase 2）：
  - 新增 User 表（多账号基础），认证从 SiteSetting 平滑迁移到 User
  - 新增 TimelineItem 统一时间线表
  - Session / SpaceMember / Memory / AuditLog 增加 userId 外键
  - 新增 scripts/migrate-phase2.cjs 数据回填脚本
- 工程化基线（Phase 0）：
  - Vitest 测试框架 + 单元/安全回归测试（媒体校验、限流、Markdown XSS、认证、视频路径穿越、权限 IDOR、上传鉴权）
  - GitHub Actions CI（lint → typecheck → test → build）
  - CHANGELOG 与分支规范（develop / feature / fix / security / refactor）
- 修订版优化整改路线图（docs/Travel-Notes-2.0-优化整改路线图-修订版.md）

## [2.1.0] - 2026-08-10

### Added
- 相册粒子银河空间模式与粒子化照片留言
- 留言页 Three.js 粒子化背景

## [2.0.0] - 2026-08-10

### Changed
- 产品重构为情侣共同旅行与记忆系统
- P0 安全加固：Session 落库、上传/Markdown 安全、限流、安全头
- P1 架构收敛与数据模型：Space/Travel/Memory/Media/Album/AuditLog

## [1.x] - 更早版本

### Added
- 旅行记录、中国地图、弹幕、碎碎念、点赞、静态全文搜索、相册灯箱、移动端适配等早期功能（详见 git tag v1.0.0 - v1.1.0）
