# Web 端 /timeline 数据与实现盘点

> 用途：Web 端时间线改版实现前的「数据契约 + 现有实现」单一事实源，避免实现期猜字段。
> 盘点范围：`app/timeline/**`、`app/api/timeline/**`、`lib/modules/timeline/**`，以及为其供数的 Travel / Memory / Media / Album 读模型与相关接口。
> 盘点基线：git HEAD `8f3628d` + **当前工作区未提交改动**（见 §1.7，时间线服务层已被改动，本文同时标注两份事实，行号以**当前磁盘文件**为准）。
> 结论性提醒：本文只做盘点，不含实现方案评审；改版中的新增文件（`components/web/timeline/`、`app/web-timeline.css`）属并发进行中的实现，不计入「现状基线」，见 §1.7 末。

---

## 0. 一句话结论

时间线每条 entry 现在**必有** `id / type / title / date`，**选有** `description / location / slug / cover / travelTitle / mood`；工作区（未提交）已给 travel 条目补出 `location / endDate / dayCount / cover(含 coverMedia 回退) / albumCover / albumTitle / photoCount`。仍缺：**回忆条目没有任何图**、**旧 Post 条目没有相册素材**、**封面优先级与画册墙相反**（legacy `Travel.cover` 压过 `coverMedia`，用户「设为封面」后时间线不变）、**相册封面未取 THUMBNAIL 变体**、**照片数只数 `AlbumMedia`**——而 App 内上传照片走的是 Memory，多数旅行根本没有 Album 行，所以 `photoCount=0 / albumCover=null` 会是常态。补法：以「Memory 首图（THUMBNAIL/PREVIEW）」为主源、Album 为补充、`Travel.coverMedia` 优先于 legacy `cover`，一次批量查询在 `getTimeline` 内聚合，不动 DB。

---

## 1. 接口契约：`GET /api/timeline`

### 1.1 路由层

| 位置 | 行为 |
| --- | --- |
| `app/api/timeline/route.ts:6` | `export const dynamic = 'force-dynamic'`（不进静态优化） |
| `app/api/timeline/route.ts:10-12` | `getCurrentUserId()` → `getTimeline(userId)` → `NextResponse.json({ years })` |
| `app/api/timeline/route.ts:13` | `applyCacheControl(res, 'user', !!userId)`：登录 `private, max-age=30`，未登录 `public, max-age=30, s-maxage=60` + 始终 `Vary: Cookie`（`lib/http-cache.ts:37-45`、`48-59`） |
| 鉴权 | 该路径属**公开读路径**（`lib/public-paths.ts:53`），游客可访问，只返回公开子集 |
| 失败 | `500 { error: '获取时间线失败' }`（`app/api/timeline/route.ts:14-17`） |

响应外形固定为 `{ years: TimelineYear[] }`，**没有** `total / hasMore / updatedAt` 之类元信息。

### 1.2 服务层：四路数据源合并

`lib/modules/timeline/timeline.service.ts:57-108` 用 `Promise.all` 并发查四张表（各 `take: 500`）：

| # | 来源 | Prisma 调用 | 时间字段 | 过滤条件（源码行） | 去重/合并规则 |
| --- | --- | --- | --- | --- | --- |
| 1 | 统一时间线条目 `TimelineItem` | `timelineItem.findMany`（:61-67） | `happenedAt` | 有 userId 时 `{ userId }`，否则不过滤 | `type==='TRIP' ? 'travel' : 'memory'` |
| 2 | 新版旅行 `Travel` | `travel.findMany`（:68-85） | `startDate` | `scopedWhere(userId,'ownerId')` + `visibility IN ('SPACE','PUBLIC')` | 生成 `travelSlugs` 集合用于压制旧 Post |
| 3 | 旧版游记 `Post` | `post.findMany`（:86-91） | `date` | `scopedWhere(userId)` + `type='travel'` + `published=true` | **slug 命中 travelSlugs 则整条丢弃**（:204） |
| 4 | 回忆 `Memory` | `memory.findMany`（:92-107） | `happenedAt` | 登录：`OR [{createdById:userId},{visibility:'PUBLIC'}]`；未登录：`visibility='PUBLIC'` | 不参与去重 |

> 注意：`scopedWhere`（`lib/visibility.ts:6-18`）语义是「我名下的 ∪ `isPublic`」，**不含空间成员关系**。所以：
> - 伴侣/家人在同一 Space 里的 `SPACE` 旅行，在**时间线里看不到**（`/api/travels` 能看到的，时间线看不到 —— `lib/modules/travel/travel.service.ts:91-92` 用了 `spaceScopedWhere`）。这是同一类已修 bug（见 `travel.service.ts` 同段注释）在时间线上的残留。
> - 同理 `Memory` 分支只认 `createdById`，也不认空间成员。

### 1.3 字段逐项说明（当前磁盘上的真实契约）

类型定义：`lib/modules/timeline/timeline.service.ts:14-41`。

| 字段 | 类型 | 必有 | 出现于 | 实际来源 | 含义 / 备注 |
| --- | --- | --- | --- | --- | --- |
| `id` | `number` | ✅ | 全部 | `TimelineItem.id` / `Travel.id` / `Post.id + (-1000000)` / `Memory.id` | 旧 Post 用负偏移避免与 Travel id 撞 React key（`timeline.service.ts:54-55`、`:208`）。**同一 id 不保证跨类型唯一**，key 需带 type |
| `type` | `'travel' \| 'memory'` | ✅ | 全部 | 来源表决定 | 只有这两型；`TRIP` 映射成 `travel` |
| `title` | `string` | ✅ | 全部 | `TimelineItem.title` / `Travel.title` / `Post.title` / `Memory.title` | 回忆条目的标题可能被约定成「旅行照片」（见 §2.4） |
| `date` | `string`(ISO) | ✅ | 全部 | 各路时间字段 `toISOString()` | 用 `toDate()`（:48-52）校正；非法/空日期整条丢弃，**不报错** |
| `description` | `string?` | 否 | 全部 | `TimelineItem.description` / `Travel.description` / `Post.summary` / `Memory.content.slice(0,200)` | 回忆正文硬截前 200 字符（:228），不是字数统计 |
| `location` | `string \| null?` | 否 | Travel（工作区新增）/ Post / Memory | `Travel.location` / `Post.location` / `Memory.location.name`（关系） | 回忆取的是 `Location.name`，不是城市归一化结果 |
| `slug` | `string?` | 否 | Travel / Post | `Travel.slug` / `Post.slug` | 前端据此决定是否可跳转（`app/timeline/page.tsx:125`） |
| `cover` | `string \| null?` | 否 | Travel / Post | Travel：`t.cover \|\| storageKeyToUrl(coverMedia.storageKey) \|\| album.cover`（:178-182）；Post：`Post.cover` 原值（:215） | **回忆条目恒无 cover**；Post 的 cover 是历史相对路径，未绝对化 |
| `travelTitle` | `string?` | 否 | Memory | `Memory.travel.title` | 回忆归属旅行的标题，仅回忆有 |
| `mood` | `string \| null?` | 否 | Memory | `Memory.mood`（`VarChar(50)`） | 自由文本，**不是枚举**，前端不要做白名单匹配 |
| `albumCover` | `string \| null?` | 否 | Travel | `Album.coverMedia.storageKey` → `AlbumMedia` 首张（按 `sortOrder asc`）→ `storageKeyToUrl`（:139-142） | 工作区新增；**未取 THUMBNAIL 变体**（下发的是原图 URL） |
| `albumTitle` | `string \| null?` | 否 | Travel | `Album.title` | 工作区新增 |
| `photoCount` | `number?` | 否 | Travel | `Album._count.items`（= `AlbumMedia` 行数，:146） | 工作区新增；**不含** Memory 里的照片，App 内正常上传路径下恒为 0（详见 §2.4） |
| `dayCount` | `number?` | 否 | Travel | 日期差 `endDate - startDate` 含首尾，无 endDate 记 1 天（:184） | 工作区新增；与画册墙的 `dayCount`（= TravelDay 行数）**口径不同**，见 §7.6 |
| `endDate` | `string \| null?` | 否 | Travel | `Travel.endDate` | 工作区新增；前端做「06.04 – 06.10」区间显示 |

**HEAD 版本（若回滚工作区改动）只有前 9 行字段**：`id/type/title/date/description/location(仅 Post,Memory)/slug/cover/travelTitle/mood`，Travel 条目**没有** location、没有 endDate/dayCount/album*。

### 1.4 排序、分组、截断

- 分组键：`date.getFullYear()`（**服务器本地时区**，`timeline.service.ts:154`）→ 年份倒序（:237），同年内 `entries.sort(a.date.localeCompare(b.date))` 正序（:240）。
- 跨年边界风险：ISO 字符串按 UTC 存，年份用本机时区取，1 月 1 日 00:30（+08）这类边界条目可能落到上一年。
- 截断：每路各 `take: 500`，**合计最多约 2000 条**，无分页、无 `hasMore`。超过后按各表排序截断，用户不会被告知。
- `id` 冲突：Travel 与 Memory id 空间重叠，React key 必须拼 `${type}-${id}-${date}`（现有页面 `app/timeline/page.tsx:123` 就是这么做的，且多加了 `entryIndex` 兜底）。

### 1.5 当前前端实际消费的字段

`app/timeline/page.tsx:17-28` 自己声明了一份 `TimelineEntry`，**只声明了 HEAD 的 9 个字段**，没有 `albumCover/albumTitle/photoCount/dayCount/endDate`。

即：服务层已经在下发新字段，前端类型定义尚未跟上（`app/timeline/page.tsx` 当前无未提交改动）。改版时必须同步这个 interface，否则 TS 会报「字段不存在」。

### 1.6 缓存与失效

- HTTP：见 §1.1。
- 客户端 `useApi`：内存快照 20s（`lib/client/use-api.ts:60`）+ localStorage 持久化快照（同文件 :18-24、:181-189），写操作后需 `invalidateUseApi('/api/timeline')`（:143-151）才会刷新。
- 服务层自身**没有**数据级缓存；每次请求 4~5 次 DB 查询。

### 1.7 HEAD 与工作区差异（**重要**）

`git status` 显示 `lib/modules/timeline/timeline.service.ts` 已被修改（未提交）：

| 项 | HEAD | 当前磁盘 |
| --- | --- | --- |
| `TimelineEntry` | 9 字段（:14-24 老版本） | 14 字段（:14-41） |
| Travel `select` | `{id,title,slug,startDate,description,cover}` | 追加 `endDate, location, coverMediaId, coverMedia.storageKey`（:71-82） |
| 相册聚合 | 无 | 新增一次 `album.findMany`（:121-149），带 `.catch(()=>[])` 降级 |
| 封面对话 | `cover: t.cover` | `t.cover \|\| coverMedia \|\| album.cover`（:178-182） |

同时工作区还有改版进行中的新增文件（**不属于现状基线**，仅备注避免重复实现）：
- `components/web/timeline/WebTimeline.tsx`（472 行，未提交，已按上表新字段渲染）
- `app/web-timeline.css`（594 行，未提交）
- `app/timeline/page.tsx` 与 `app/timeline/layout.tsx` **尚未接入**（仍是老页面）

---

## 2. 「每篇旅行的相册首页图片」怎么拿

### 2.1 先统一口径：系统里有三个「封面」

| 叫法 | 存储位置 | 现有谁在用 |
| --- | --- | --- |
| 旅行封面 | `Travel.coverMediaId` → `Media`（优先 `MediaVariant.THUMBNAIL`），或 legacy `Travel.cover`（URL 字符串） | `/api/travels`（`lib/modules/travel/travel.mapper.ts:74-78,93`）、`/api/travel-book` 的 `coverThumb`（`lib/modules/album/travel-book.service.ts:177-179`）、画册墙卡片（`components/web/album/AlbumCard.tsx:57`） |
| 相册封面 | `Album.coverMediaId` → `Media` | `/api/album` 的 `albums[].coverUrl`（`lib/modules/album/album.service.ts:82-84`）、后台相册管理 |
| 相册首图 | `AlbumMedia` 按 `sortOrder asc` 第一行 → `Media` | 工作区新增的时间线聚合（`timeline.service.ts:128-142`） |

**「相册首页图片」在产品语境下= 画册墙上那张卡片图**，现有画册墙实际用的是**旅行封面 `coverThumb`（`Travel.coverMedia` 优先）**，不是 `Album.coverMedia`。
> 结论：时间线若直接用 `Album.coverMedia`，会与用户在相册页看到的图**不是同一张**。必须先定口径，建议按 §2.6 的回退链（旅行封面在最前）。

### 2.2 相关表结构（字段逐个）

`prisma/schema.prisma`：

**`Travel`（:438-489）** —— 时间线 travel 条目的主表

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` / `title` / `slug` | Int / VarChar(255) / VarChar(255) | 卡片标题与跳转（`@@unique([spaceId, slug])`） |
| `description` / `content` | Text? | 卡片摘要用 `description`；`content` 是 Markdown 正文 |
| `location` | VarChar(255)? | 目的地。**画册按城市成册依赖它**（`findCityByName`） |
| `cover` | VarChar(500)? | legacy 封面对 URL/存储键，可能相对路径，**未规范化** |
| `coverMediaId` | Int? | 规范化封面；「设为封面」写的就是它（`app/api/travels/by-slug/[slug]/route.ts:54-55`） |
| `startDate` / `endDate` | Timestamp(3)? | 卡片日期区间；两列都可空 |
| `status` / `visibility` / `isPublic` | enum/enum/bool | 可见性：时间线只放 `visibility IN ('SPACE','PUBLIC')` 且受 `scopedWhere` 限制 |
| `travelType` / `companions` | enum / Json? | 徽章/同行者，时间线**未下发** |
| `budget` / `ticketOverride` | Float? / Json? | 与时间线无关 |
| `confirmedAt` | Timestamp(3)? | **null = 进行中草稿**；画册墙只收 `confirmedAt != null`（`travel-book.service.ts:100`），时间线**不过滤**（旅行与草稿都出现） |
| `_count.days` | 派生 | `TravelDay` 行数 = 画册墙的 `dayCount` 口径 |

**`TravelDay`（:492-505）**：`travelId, date?, title?, summary?, sortOrder` → `@@index([travelId, sortOrder])`。时间线的「天」**只能**从这里数，或按日期差算。

**`Memory`（:529-559）**：`spaceId(必填), travelId?, travelDayId?, title, content?, happenedAt?, locationId?, mood?(50), visibility, createdById?`。
- `@@index([spaceId, happenedAt])`、`@@index([travelId])` → 按旅行批量取回忆很快。
- 关系：`media Media[] @relation("MemoryPrimaryMedia")`（主照片，走 `Media.memoryId`）、`mediaLinks MemoryMedia[]`（多对多）。**两个方向都要读**才不漏图（`lib/modules/travel/travel.service.ts:186-221` 已踩过这个坑）。

**`MemoryMedia`（:562-573）**：`memoryId, mediaId, sortOrder`，`@@unique([memoryId, mediaId])`。

**`Media`（:576-614）**：`spaceId?, memoryId?, userId?, type, storageKey(500), mimeType, size, width?, height?, duration?, takenAt?, latitude?, longitude?, visibility, isPublic, createdAt`。
- **没有 `travelId`** —— 照片不能直接挂旅行，必须挂 `Memory`（`app/api/travels/[id]/photos/route.ts:17-23` 的注释明确写了这一点）。这是"相册首图"必须绕 Memory 的根因。
- 反向关系：`albumCoverOf`、`memory`、`albums AlbumMedia[]`、`travels Travel[] @relation("TravelCover")`。

**`MediaVariant`（:617-630）**：`mediaId, variant(ORIGINAL|THUMBNAIL|PREVIEW|BLUR), storageKey, width?, height?, size, mimeType`，`@@unique([mediaId, variant])`。
- 变体尺寸约定：THUMBNAIL 480px / PREVIEW 1600px / BLUR 16px（`lib/media/variant-url.ts:7-9`）。

**`Album`（:633-661）**：`spaceId?, userId?, title, description?, coverMediaId?(**@unique**), date?, locationId?, travelId?, visibility, isPublic`。
- `@@index([travelId])`，但**没有** `@@unique([travelId])` → **一次旅行可以有多本相册**。工作区聚合里 `if (albumByTravel.has(travelId)) continue`（`timeline.service.ts:138`）取到的是**无 orderBy 的任意一本**，结果不确定。

**`AlbumMedia`（:664-674）**：`albumId, mediaId, sortOrder`，`@@unique([albumId, mediaId])`；首图 = `orderBy sortOrder asc, take 1`。

**`TimelineItem`（:719-735）**：`spaceId?, userId?, type(50), sourceId?, title, description?, happenedAt`。**无 cover、无 slug、无 location** → 时间线第 1 路来源天然没有图和跳转。

### 2.3 现有接口是否已返回「相册首图」

| 接口 | 是否返回 | 返回形状（源码） | 是否含相册聚合 | 备注 |
| --- | --- | --- | --- | --- |
| `GET /api/timeline` | HEAD：❌ 只有 `cover`（Travel 的 legacy/coverMedia）<br>工作区：✅ `albumCover/albumTitle/photoCount` | `{years:[{year,entries}]}`（`app/api/timeline/route.ts:12`） | 仅工作区新增，且只查 `Album`（不查 Memory 照片） | 见 §2.1 口径问题 |
| `GET /api/travels` | ✅ `cover` + `images[]` | `{posts:[{id(+1e6),slug,title,date,description,cover,images,videos,tags,location,companions,ticketOverride,confirmed,type,published}]}`（`app/api/travels/route.ts:32-58`） | 否，但 `images` = **该旅行回忆照片（THUMBNAIL 优先）**，已绝对化（`travel.mapper.ts:51-72`） | 不含 `dayCount`（`mapTravelSummary` 有，路由没透传）；一次查询很重（含 days→memories→media） |
| `GET /api/travel-book` | ✅ `coverThumb/coverPreview/coverBlur/photoCount/dayCount` | `{books:[BookSummary]}`（`app/api/travel-book/route.ts:30-31`）；单本 `?key=travel:{id}`（:22-29） | 否（封面取 `Travel.coverMedia`） | **排除草稿**（`confirmedAt != null`，`travel-book.service.ts:100`）；聚合全部文章+旅行，较重；`photoCount` 是章节内去重后的**回忆照片数**（:143-145） |
| `GET /api/album` | ✅ `albums[].coverUrl / mediaCount / travelId` | `{cities, albums, totalPosts}`（`app/api/album/route.ts:133-137`） | ✅ `mapAlbum` 给 `coverUrl`(THUMBNAIL 优先) + `mediaCount` + `travelId`（`album.service.ts:77-98`） | **被纪念日锁保护**，未解锁直接 `403`（:37-40）；`cities` 里塞了全部图片 URL，包体大 |
| `GET /api/travels/by-slug/[slug]/detail` | ✅ `images[]` | `{travel:{...cover,coverUrl,coverMediaId,...}, images:[coverUrl? , ...memoryPhotos, ...legacy]}`（`app/api/travels/by-slug/[slug]/detail/route.ts:64-70,72-119`） | 否 | 单篇详情，逐篇调用会 N+1 |

### 2.4 关键事实：App 内上传的照片根本不在 Album 里

`app/api/travels/[id]/photos/route.ts`（旅行详情「相册」Tab 的上传入口）不创建 Album，而是：
1. 定位/补齐 `TravelDay`（:48-75）；
2. 惰性创建一条标题为 `旅行照片`（`PHOTO_MEMORY_TITLE`，:15）的 `Memory`（:88-105），`happenedAt` 取该天日期；
3. `uploadPhotosToMemory(memory.id, files, …)`（:108-112）→ 写 `Media.memoryId`。

`Album` 的写入只有两个入口：`POST /api/admin/albums` → `createAlbum`（`lib/modules/album/album.service.ts:202-214`）；相册页 `AlbumComposer` 走离线队列（`lib/modules/offline/album-write.ts:26,61-63`），最终**仍然打同一个 admin 接口**。**旅行详情里的传照片路径完全不经过 Album。**

> **推论**：对绝大多数「在 App 里建的旅行 + 在旅行里传的照片」，`Album.travelId` 那一行**不存在**，所以工作区聚合出来的 `albumCover=null, photoCount=0` 会是常态。**只用 Album 做图源是不可行的。**

### 2.5 方案对比（尽量不改 DB）

| 方案 | 改动面 | 图源覆盖 | 成本 | 结论 |
| --- | --- | --- | --- | --- |
| A. 纯前端：`/api/timeline` + `/api/travels` 双请求，按 `slug` join 取 `cover/images[0]` | 0 后端 | 旅行封面 + 回忆照片（THUMBNAIL 优先，已绝对化） | 多一次重接口往返（`listTravels` 含全部 days/memories/media） | 可行但浪费；且 `/api/travels` 的 id 加了 1e6 偏移，只能按 slug join |
| B. 纯前端：`/api/timeline` + `/api/travel-book` join（`books[].travelId`） | 0 后端 | 旅行封面（THUMBNAIL）+ photoCount + dayCount | 多一次很重的聚合接口；**草稿旅行没有画册** | 只适合"确认归档"的旅行，时间线含草稿 → 有缺口 |
| C. 纯前端：`/api/timeline` + `/api/album` join（`albums[].travelId`） | 0 后端 | 相册封面 + 相册照片数 | 相册锁 403；`cities` 包体巨大 | 不推荐 |
| **D. 服务端聚合（工作区已走的路）**：在 `getTimeline` 内一次批量补图 | 1 个文件、1~2 条额外查询、不动 DB | 可做到最全（Memory 首图 + Album 封面 + Travel 封面） | 每请求 +1~2 次查询 | ✅ **推荐**，但需修 §2.8 的 4 个问题 |
| E. 新增字段/迁移 | 改 schema | — | 需迁移 + 回填 | ❌ 不需要 |

**推荐 D 的具体形状**（把工作区实现的 Album 查询换成「Memory 优先」的批量查询，两条都跑、合并）：

```ts
// ① App 内真实照片：一次按 travelId 批量取回忆 + 首图 + 计数
const memoryRows = await prisma.memory.findMany({
  where: { travelId: { in: travelIds } },
  orderBy: [{ happenedAt: 'asc' }, { id: 'asc' }],
  select: {
    travelId: true,
    media: { take: 1, select: { storageKey: true,
      variants: { where: { variant: 'THUMBNAIL' }, select: { storageKey: true } } } },
    mediaLinks: { take: 1, orderBy: { sortOrder: 'asc' }, select: { media: { select: { storageKey: true,
      variants: { where: { variant: 'THUMBNAIL' }, select: { storageKey: true } } } } } },
    _count: { select: { media: true, mediaLinks: true } },
  },
}).catch(() => [])

// ② 相册（可选补充）：一次按 travelId 批量取，注意排序稳定 + 变体
const albums = await prisma.album.findMany({
  where: { travelId: { in: travelIds } },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],   // ← 修「取到哪本不确定」
  select: {
    travelId: true, title: true,
    coverMedia: { select: { storageKey: true,
      variants: { where: { variant: 'THUMBNAIL' }, select: { storageKey: true } } } },
    items: { orderBy: { sortOrder: 'asc' }, take: 1, select: { media: { select: { storageKey: true,
      variants: { where: { variant: 'THUMBNAIL' }, select: { storageKey: true } } } } } },
    _count: { select: { items: true } },
  },
}).catch(() => [])
```

> 变体写法可直接照抄 `lib/modules/travel/travel.service.ts:107-109` 与 `lib/modules/album/travel-book.service.ts:104-122`（都是 `variants: { where: { variant: 'THUMBNAIL' }, select: { storageKey: true } }`）。

### 2.6 推荐的取图回退链（6 级）

```
1. Travel.coverMedia 的 THUMBNAIL 变体   （= 画册墙 coverThumb，用户「设为封面」的语义）
2. Album.coverMedia 的 THUMBNAIL          （纪念相册封面）
3. AlbumMedia 首张（sortOrder asc）THUMBNAIL
4. 该旅行第一条 Memory 的主照片 / MemoryMedia 首图 THUMBNAIL
5. Travel.cover（legacy，需 absoluteMediaUrl 规范化）
6. null → 前端走无图版式（不要用随机图/纯色占位图冒充照片）
```

数字口径建议：
- `photoCount` = 该旅行 Memory 内去重后的照片数（含 `media` 与 `mediaLinks`），Album 照片多不计入以免重复；若产品想要"相册张数"，另给 `albumPhotoCount`，**不要混用同一个字段**。
- `dayCount` 二选一并全站统一：① 日期差（工作区做法，反映"用户说的行程天数"）；② `_count.days`（画册墙做法，反映"实际有内容的天数"）。两者在「改了日期区间但没重建 TravelDay」时会不一致。

### 2.7 URL 规范化与变体（务必走同一条链）

| 工具 | 位置 | 作用 |
| --- | --- | --- |
| `storageKeyToUrl(key)` | `lib/media-url.ts:50-58` | `Media.storageKey` → 公开 URL（对象存储 base 或 `/uploads/`），内部调 `absoluteMediaUrl` |
| `absoluteMediaUrl(url)` | `lib/media-url.ts:27-41` | 相对 URL → 站点绝对（`NEXT_PUBLIC_SITE_URL`/`API_BASE`）；`/api/images/*` 追加 `v=2` 破缓存 |
| `deriveVariantUrl(url,'thumbnail')` | `lib/media/variant-url.ts:126-145` | 原图 URL → `/api/uploads/...-thumbnail.jpg`（按需生成），幂等，CDN/外链不动 |
| `mediaPublicUrl(key)` | `lib/modules/album/album.service.ts:69-75` | 与 `storageKeyToUrl` 等价（**历史重复实现**，新代码用前者） |
| `<RemoteImage variant="thumbnail">` | `components/mobile/RemoteImage.tsx:56-111` | 组件层做变体链 + 逐级回退 + blur 占位 + 本地优先，**推荐所有时间线缩略图走它** |

> 因此服务端下发**原图 URL 也能用**（组件会派生 `-thumbnail`），但若前端用裸 `<img src>`（像 `components/web/album/AlbumCard.tsx:177-187` 那样为规避 next/image 远端 504），就会真的拉原图（单张 8–10MB）。**时间线卡片请用 RemoteImage 或自行 `deriveVariantUrl`。**

### 2.8 工作区实现的 4 个待修点（实现期别踩）

1. **封面优先级与画册墙相反**：`t.cover || coverMedia || album`（`timeline.service.ts:178-182`）让 legacy `cover` 压过 `coverMedia`，而 `mapTravelSummary` 是 `coverMedia ?? cover`（`travel.mapper.ts:74-78`）。用户点「设为封面」只写 `coverMediaId`，时间线会继续显示旧图。→ 改成 §2.6 顺序。
2. **未取 THUMBNAIL**：`:140-141` 直接用 `coverMedia.storageKey` 原图。→ 加 `variants` 筛选。
3. **多相册取哪本不确定**：`:121-135` 无 `orderBy`，`:138` 先到先得。→ 加 `orderBy`。
4. **图源覆盖不足**：只查 Album，漏掉 Memory 照片（§2.4）。→ 补 ① 查询。

---

## 3. 单条「旅行」在 Web 端可展示的素材清单

### 3.1 已有（工作区聚合后，`type==='travel'` 且 slug 存在）

| 展示项 | 字段 | 来源 | 备注 |
| --- | --- | --- | --- |
| 标题 | `title` | `Travel.title` | ✅ |
| 日期区间 | `date` + `endDate`（新增） | `startDate/endDate` | endDate 可空 → 单日 |
| 天数 | `dayCount`（新增） | 日期差 | 口径见 §2.6 |
| 地点 | `location`（新增） | `Travel.location` | HEAD 版没有，工作区补上 |
| 摘要 | `description` | `Travel.description` | 无长度限制（DB 是 Text，前端需 clamp） |
| 封面图 | `cover` | coverMedia/album/legacy | 优先级待修 |
| 相册图 | `albumCover`（新增） | `Album` | 覆盖不足 |
| 相册名 | `albumTitle`（新增） | `Album.title` | — |
| 照片数 | `photoCount`（新增） | `Album._count.items` | 口径待修 |
| 跳转 | `slug` → `travelDetailHref(slug)` | `lib/routes.ts:17-20` | 两端路由不同，见 §4.3 |

### 3.2 现在没有、但**已有表/接口能拿到**（不改 DB）

| 想要的素材 | 可用来源 | 获取方式 | 成本 |
| --- | --- | --- | --- |
| 真实照片数（含 App 内上传） | `Memory.media` / `MemoryMedia` | `_count: { select: { media: true, mediaLinks: true } }` 或 `getTravelMemoryPhotos` 长度 | 同 §2.5-D 的① |
| 旅行内回忆照片列表 | `getTravelMemoryPhotos(travelId, limit=60)`（`lib/modules/travel/travel.service.ts:186-221`） | 直接复用；已做 THUMBNAIL/PREVIEW 变体 + 去重 + 绝对化 | 单篇 1 次查询（批量化需自己写） |
| 旅行类型（独旅/情侣/家庭…） | `Travel.travelType` + `TRAVEL_TYPE_LABELS`（`lib/modules/album/presentation.ts`） | 加进 `select` 即可 | 字段级 |
| 同行者 | `Travel.companions`（Json） | 同上 | 字段级 |
| 标签 | `Travel.tags`（JSON 文本或逗号分隔，用 `safeParseTags`，`travel.mapper.ts:26-35`） | 同上 | 字段级 |
| 是否已归档 | `Travel.confirmedAt` | 同上；可用于「草稿」角标，或过滤掉草稿 | 字段级 |
| 花费合计 | `Expense.amountCents` 求和（`mapTravelSummary` 已实现，:90-92） | 需要额外 `expenses` 关联（重），建议不放进时间线 | 较贵 |
| 回忆缩略图（memory 条目） | `Memory.media` / `mediaLinks` | 同 §2.5-D 的①，按 `Memory.id` 取首图 | 需要给 memory 条目也补一个 `cover` |
| 回忆所属旅行的 slug（让回忆能跳转） | `Memory.travel.slug` | `travel: { select: { title: true, slug: true } }` | 字段级 |
| 旧 Post 的图片 | `Post.images`（JSON 文本，`getPostService().getPostsHybrid` 已解析成数组） | 需改用 hybrid 服务或在 `post.select` 加 `images` 并 parse | 中 |
| 旧 Post 的 slug 跳转 | 已有 `slug` | ✅ 已可用（`travelDetailHref` 会指向 `/travel/{slug}`，旧文章由该页兜底渲染） | 0 |

### 3.3 需要改 DB 才能拿到的（结论：**0 项必需**）

- 「一个旅行多本相册」→ 若想强约束成 1:1，需在 `Album` 加 `@@unique([travelId])`（**迁移 + 存量清洗**，不建议为时间线改版做）。
- 「`Media` 直挂 `travelId`」→ 需加列并回填（改动面大，不必要；Memory 中转已够）。
- 若追求「照片数」精确到"用户以为的张数"，也可以只靠查询算，不需要新列。

### 3.4 回忆（`type==='memory'`）能展示什么

现有只有：`title / date / description(前200字) / location / mood / travelTitle`。**没有任何图，也没有 slug**（`timeline.service.ts:219-233`）。
Web 版若要图文混排，**必须补 `cover`**（并可选 `slug` 跳转旅行），数据源见 §3.2。

---

## 4. 现有前端实现

### 4.1 `app/timeline/page.tsx`（233 行，`'use client'`）

| 位置 | 行为 |
| --- | --- |
| :17-37 | 本地声明 `TimelineEntry / TimelineYear / TimelineApiData`（**未含新字段**） |
| :41 | `useApi<TimelineApiData>(apiUrl('/api/timeline'))` —— 走统一取数层 |
| :44-46 | 错误 → `<AsyncState variant="error">` 整页替换（不保留页头） |
| :48-50 | 前端统计 `travelCount / memoryCount`（`flatMap` 后 filter） |
| :53-54 | 页根：`relative min-h-dvh overflow-x-hidden` + 顶部樱花粉径向渐变装饰（inline `bg-[radial-gradient(...)]`） |
| :56 | `container-custom py-10 md:py-14`（容器 1152，Web ≥1024 被 `web-v4.css:145` 抬到 1320） |
| :57 | `<PullToRefresh onRefresh={reload}>` —— Web 上仍挂着（桌面无触摸，等于死代码但无副作用） |
| :58-72 | **Web/桌面页头**：`hidden text-center md:block`，`text-3xl md:text-5xl`，统计 `{travelCount} 段旅程 · {memoryCount} 段回忆` |
| :75-82 | **移动端页头**：`md:hidden` + `<LargeTitle title eyebrow subtitle back="/me">` |
| :84-92 | 加载态：桌面 `TimelineSkeleton`（:168-197）/ 移动 `TimelineMobileSkeleton`（:151-166），骨架用 `motion-safe:animate-pulse` |
| :93-109 | 空态：桌面卡片 + 移动 `m-card` 两套 |
| :111 | 主体容器 `relative mx-auto max-w-3xl` —— **桌面也被锁在 768px 窄栏**，是"Web 上像放大的手机页"的主因 |
| :112-141 | 每年一个 `<section>`：左侧 1px 竖线（:114）、年份圆点（:116）、年份标题 + 分隔线（:115-119）、`<Stagger delayBase={60} step={30}>` 包条目 |
| :122-138 | 条目：`<span>` 时间线圆点 + 条件跳转（`entry.type==='travel' && entry.slug` → `<Link href={travelDetailHref(slug)}>`，否则 `<div>`）；卡片用 **`m2-card`（移动端设计系统）**，hover `-translate-y-0.5`、`active:scale-[0.98]` |
| :199-233 | `TimelineItem`：`isTravel && entry.cover` 时左侧 96×80 缩略图（`hidden sm:block`）；类型 pill（`m2-pill-pink` 旅行 / `m2-pill-sky` 回忆）；日期 `formatDate`；回忆额外显示 `· travelTitle`；`location`/`mood` 各一个 `m2-pill` |

风格现状一句话：**这是一套移动端设计系统（`m2-*` + `--m-*`）的页面，只在 ≥768 时把标题放大、时间轴左移**；在 ≥1024 的桌面壳（侧栏 236px + 1320 容器）里呈现为一条 768px 窄栏，没有利用桌面宽度与指针交互。

### 4.2 `components/timeline/TimelineCover.tsx`（22 行）

```tsx
<RemoteImage src={src} alt={alt} variant="thumbnail" width={96} height={80} fill
             className="transition-transform duration-500 group-hover:scale-110" />
```
- 依赖父容器 `relative` + 定尺寸（`h-20 w-24`，page:204）才不 CLS。
- `group-hover:scale-110` 需要祖先有 `group`（page:123 有）。
- 走 `RemoteImage` → 自动变体链 + 失败回退原图 + blur 占位（`RemoteImage.tsx:9-31`）。

### 4.3 取数层

| 文件 | 关键行为 |
| --- | --- |
| `lib/client/use-api.ts:153-266` | `useApi(path, opts)` → `{data,error,loading,reload}`；三级缓存（内存 20s → localStorage 持久化 → 网络）；同 path 并发去重（:105-127）；聚焦/可见性重验（:240-261）；`invalidateUseApi(path)`（:143） |
| `lib/client/api.ts:60-118` | `apiFetch(path,{ttlMs,signal,bypassMemoryCache,cache})`；统一错误 `ApiError`；307/401 归一成会话失效（:32-37） |
| `lib/api-base.ts:9-18` | `apiUrl(path)`：Web 返回相对路径；移动壳（`NEXT_PUBLIC_API_BASE`）返回绝对地址 |
| `lib/routes.ts:13-25` | `isMobileShell()`（编译期 `NEXT_PUBLIC_APP_PLATFORM==='mobile'`）；`travelDetailHref(slug)` → Web `/travel/{slug}`，壳 `/travel/detail?slug=…`；`travelRecordHref` 同理 |
| `lib/http-cache.ts` | 见 §1.1 |
| 可参考的更强取数层 | `hooks/use-travel-list.ts`（local-first：localStorage 镜像 + IDB/SQLite + 远端 + 离线合并，:44-76）；时间线若要"秒开"可照抄这套，当前只用了 `useApi` |

### 4.4 Web 与移动端如何区分（四层，**断点不统一是现状**）

| 层 | 判据 | 位置 | 生效值 |
| --- | --- | --- | --- |
| ① CSS 显隐（页面级双树） | Tailwind `md:` = **768px** | `app/timeline/page.tsx:58`（`hidden md:block` 桌面页头）、`:75`（`md:hidden` 移动页头）、`:128`（`md:p-5`）、`:214`；全局 Navbar/`Footer` 也是 `hidden md:block`（`components/layout/LayoutContent.tsx:77-85,130-143`） | ≥768 显示桌面元素 |
| ② 桌面壳（侧栏 + 编辑风皮肤） | `lg:` = **1024px** | `components/layout/DesktopChrome.tsx:109`（`aside.web-sidebar hidden lg:flex`）、`app/web-v4.css:5`（`@media (min-width:1024px)`）、`:18`（`.app-navbar{display:none!important}`）、`:20-26`（`.web-content-offset{padding-left:236px}`） | ≥1024 显示左侧栏、隐藏顶部 Navbar |
| ③ JS 视口分支（用于两套交互模型） | `(min-width:1024px)` | `hooks/use-desktop-viewport.ts:18,40-42`（`useSyncExternalStore`，SSR 返回 `null`）；被 `app/album/page.tsx:101,213-225` 用来切 `WebAlbumWall` / `TravelBook` | ≥1024 桌面分支；`null` = 首帧只渲染中性骨架 |
| ④ 构建期平台分支 | `NEXT_PUBLIC_APP_PLATFORM` | `lib/routes.ts:13-15`；`components/HomePageClient.tsx:36`（壳内不渲染桌面树） | 移动壳专属行为 |

**底部 Tab 在 Web 是否显示？**
- `components/layout/MobileBottomNav.tsx:153`：`className="m2-tabbar m2-tabbar--glass md:hidden"` → **≥768 完全不渲染（CSS 隐）**。
- Tab 只有 4 个：`/`、`/travel`、`/circle`、`/me`（`MobileBottomNav.tsx:71-76`）+ 中央 FAB「出发」。**时间线本来就不在底部 Tab 里**，入口在 `/me` 的抽屉/列表与桌面侧栏。
- 桌面侧栏导航 `components/layout/DesktopChrome.tsx:26-34` 里有 `{ href:'/timeline', label:'时间线', icon: CalendarDays }`（第 4 项）→ **Web 端时间线的主入口就是侧栏**，改版后要保持 `is-active` 命中逻辑（:104-105）。

**768–1023 的空档（现状缺陷，改版要决定怎么填）**：该区间有顶部 Navbar（`md:block`）但**没有**侧栏（`lg:flex`）、也没有底部 Tab（`md:hidden`）。现有 Web 皮肤的处理是先例：`components/web/home/ink-home.css:9-10` 明确写「桌面语言只在 ≥1024 生效；768–1023 走单列可读退化」。**建议时间线沿用同一策略（CSS 单列退化），不要用 `useDesktopViewport` 双树**——时间线不需要两套交互模型，双树会多一份 chunk 且首帧要渲染骨架（`app/album/page.tsx:205-215` 的 P0 教训）。

### 4.5 已有的三个 Web 页面范式（可直接抄结构）

| 页面 | 文件 | 范式 |
| --- | --- | --- |
| 首页 | `app/page.tsx:15-50` → `components/HomePageClient.tsx` → `components/web/home/InkHome.tsx` | Server Component 首帧直出 + `initialData` 下发；客户端 local-first 水合；桌面/移动 **CSS 双树**（`hidden md:block` / `md:hidden`，`HomePageClient.tsx:248-262`）；桌面树 `dynamic()` 单独 chunk（:35） |
| 相册 | `app/album/page.tsx:101,202-241` | `useDesktopViewport()` 三态：`null`→`AlbumWallBoot` 中性骨架；`true`→`WebAlbumWall`（`dynamic ssr:false` + `ErrorBoundary`）；`false`→移动 `TravelBook`；外层 `wa-hide-on-mobile/desktop` 兜底（`components/web/album/web-album.css:1470-1476`） |
| 票据夹 | `components/mobile/tickets/TicketArchive.tsx:30-32,473-482` | 同一个页面内 `dynamic` 换实现 + `WebTicketLineBoot` 占位 |

---

## 5. 样式体系

### 5.1 `tailwind.config.js`（v4 通过 `app/globals.css:16` 的 `@config` 接入）

| 类别 | 内容（行号） |
| --- | --- |
| 断点（**显式契约**） | `sm 640 / md 768 / lg 1024 / xl 1280 / 2xl 1536`（:26-32）；注释说明 `md` = 移动↔桌面分界、`lg` = 笔记本主力档（:14-25） |
| 语义色 `semantic.*` | `bg/surface/surface2/line/text/heading/muted/faint/accent/accentStrong/accentSoft/accentWeak/onAccent` → `var(--semantic-*)`（:48-62）。**新代码首选** |
| 暖陶土 `travel.*` | `cream/ink/dim/sakura/bloom/sky/mist/accent/accentStrong/accentSoft/sand…inkStrong/line`，RGB 通道化保留 `/opacity`（:84-102） |
| 相册暗色 `album.*` | `bg0/bg1/bg2/surface/text1-3/warm/accent*/ok/sync/wait/error`（:130-146）—— 时间线不需要 |
| 标准壳暗色 `shell.*` | `bg/surface/surface2/surface3/text/muted/faint/line`（:151-160），现有页面 `dark:text-shell-text` 等 |
| 字体 | `display`（Noto Serif SC 衬线）、`sans`（PingFang/HarmonyOS 系）、`mono`、`zpix`（:187-192） |
| 字号阶梯 | `display-hero 48 / display-1 36 / display-2 24 / heading 18 / body-lg 18 / caption 12 / data 28`（:193-210） |
| 圆角 | `xl .875rem / 2xl 1.25rem / 3xl 1.75rem`（:217-221） |
| 阴影 | `soft / card / glow-bloom / glow-sky`（:222-227） |
| 缓动 | `ease-out-soft cubic-bezier(.23,1,.32,1)` / `ease-in-out-soft`（:228-231） |
| 动画 | `fade-in / fade-in-up / fade-down / slide-in-right / scale-in` + `textReveal / fadeSlideUp`（:232-270） |

### 5.2 `app/tokens.css` 三层架构（1454 行）

- L1 Primitive `--palette-*`（:18 起）：禁止组件直接引用。
- L2 Semantic `--ui-*`（:668-680 亮色 / :848-860 暗色）：**跨组件唯一消费入口**。
- L3 Skin：`[data-skin="album"|"social"|"space"]` 只重绑 `--ui-*`（:985-1057）。
- Legacy 别名：`--m-*`（:1062+ 亮 / :1257+ 暗）、`--semantic-*`（:995-1007）→ 全部指向 `--ui-*`。

**Web 端时间线可用的稳定 token（挑最常用的）**：

| 用途 | 推荐 token | 亮色值来源 |
| --- | --- | --- |
| 页面底色 | `--ui-bg` / `bg-semantic-bg` | `--palette-travel-cream #FAF6EE` |
| 卡片面 | `--ui-surface` / `--ui-surface2` | 白 / `#FDF5ED` 羊皮纸 |
| 分隔线 | `--ui-line` | `#E8DDD4` |
| 正文 / 标题 / 次要 / 极淡 | `--ui-text` / `--ui-heading` / `--ui-muted` / `--ui-faint` | `#444140` / `#5A4A3A` / `#7D6754` / `#82606C` |
| 强调 / 强强调 / 弱底 | `--ui-accent` / `--ui-accent-strong` / `--ui-accent-weak` | `#B83F63` / `#B93B60` / `#F3D9E2` |
| 强调柔光 | `--ui-accent-soft` | `#C97E55`（陶土） |
| 衬线字体 | `var(--art-serif)` | `--book-serif → 'Source Serif 4'`（`tokens.css:1253`、`globals.css:1902`） |
| 动效时长/缓动 | `--motion-fast/base/slow`、`--motion-ease-out` | `app/motion-tokens.css:8-23` |

> `--m-*`（`--m-bg/--m-text/--m-accent/--m-line/--m-surface-2/--m-faint` 等）**也是全局可用的**（`tokens.css:1062-1101`），所以现有 `app/timeline/page.tsx` 的 `text-[var(--m-text)]` 在桌面照样生效——这正是"桌面看起来还是移动端"的原因之一。

### 5.3 `app/web-v4.css`（292 行）的定位

- 文件头（:1-4）：**"Web V4 — desktop editorial shell + home / page skin；Only visual. Scoped to desktop (>=1024px)"**。
- 整份文件都包在 `@media (min-width: 1024px)` 里（:5），另有一段 `1024–1279` 的收窄版（:285-292）。
- 提供：侧栏变量 `--v4-sidebar:236px`、配色 `--v4-bg #f1ebe2 / --v4-paper #fffdf8 / --v4-ink #1d2a33 / --v4-muted #5f6a6e / --v4-clay #8f5238 / --v4-line #e3dbcf`、衬线 `--v4-serif`（:6-15）。
- 关键规则：`.app-navbar{display:none!important}`（:18）、`.web-content-offset` 左内边距（:20-26）、`#main-content` 去上下 padding（:27）、`.container-page/.container-custom` 提到 1320（:145）、桌面 h1/h2 用衬线（:270-275，**且显式 `:not(:where(.wh-root * / .wt-page * / .wa-root *))`** 避免压平三个 Web 皮肤）。
- **时间线改版若引入自己的皮肤类（建议前缀 `wtl-`，已见 `components/web/timeline/WebTimeline.tsx` 在用 `data-wtl-card`），必须像 `wh-/wt-/wa-` 一样被加进 `web-v4.css:270-275` 的 `:not()` 白名单，否则标题排版会被 v4 的桌面规则覆盖。**

### 5.4 现有 Web 皮肤的命名与约束（照抄即可）

| 皮肤 | 根类 | 变量前缀 | CSS 文件 | 断点 |
| --- | --- | --- | --- | --- |
| 首页 | `.wh-root` | `--wh-*` | `components/web/home/ink-home.css`（968 行） | 桌面语言 ≥1024，768–1023 单列退化（:113、:312、:912） |
| 相册 | `.wa-root` | `--wa-*` | `components/web/album/web-album.css`（1492 行） | ≥1024；`.wa-hide-on-mobile/.wa-hide-on-desktop` 在 :1470-1476 |
| 票据 | `.wt-page` | `--wt-*` | `components/web/tickets/web-tickets.css`（1307 行） | ≥1024 |
| 相册阅读器动效 | — | — | `app/album-motion.css`（730 行） | — |

共同约定（三个文件头注释都写了）：**组件内不写裸 hex/rgba、不写渐变与魔术字号，颜色/渐变/阴影/字号全部收敛在各自的 CSS 文件里**。

### 5.5 设计 token 门禁（`npm run tokens`）

`scripts/check-design-tokens.mjs:22-35` 12 条规则（新代码会被拦）：

1. 组件内硬编码颜色（hex/rgb/rgba） 2. 直接 `import lucide-react`（应走 `components/mobile/Icon`） 3. 非标字号 4. 字符冒充图标 5. 图标尺寸自由取值 6. 非标圆角 7. 组件内直接写渐变（只允许 `--m-grad-hero/scrim/cta`） 8. 引用未定义 CSS 变量 9. 散落的 iOS 系统色/危险红字面量 10. Tailwind `!important` 覆盖 11. `--space-*` 泄漏到空间模块外 12. legacy token（`--album-* / --social-* / --space-*`）新用法。
- 运行方式：`node scripts/check-design-tokens.mjs --check-baseline`（只拦"新增回退"，基线在 `scripts/design-token-baseline.json`）。
- 豁免目录：`components/album/sketchbook|space|pixel|reader`、`components/admin`、`app/admin`（:61-68）。

---

## 6. 交互基础设施（3D / 鼠标跟随 / 动效）

### 6.1 依赖（`package.json:28-92`，全部已装，无需新增）

| 包 | 版本 | 项目内使用面 |
| --- | --- | --- |
| `motion` | ^13.1.0 | **29 个文件**，主力动效库（`motion/react`：`motion`、`AnimatePresence`、`layoutId`、`useMotionValue/useSpring/useTransform`、`useReducedMotion`） |
| `gsap` | ^3.15.0 | **仅 1 处**：`components/album/morphslider/MorphSlider.tsx` |
| `three` | ^0.185.1 | `components/album/space/*`（`galaxyEngine.ts`、`particlePhoto.ts`、`ParticlePhotoBackground.tsx`、`vinylRecord.ts`、`galaxyBackground.ts`） |
| `ogl` | ^1.0.11 | **仅 1 处**：`MorphSlider` |
| `react-virtuoso` | ^4.18.19 | 长列表虚拟化（若时间线条目上千，可考虑） |

### 6.2 现成可复用件（按"离时间线卡片最近"排序）

| 组件 / 工具 | 位置 | 能力 | 复用判断 |
| --- | --- | --- | --- |
| **`TiltCard`** | `components/web/home/ink-ui.tsx:98-154` | 指针 → `--wh-rx/--wh-ry/--wh-mx/--wh-my`，rAF 合并、离开复位、reduced-motion 直接跳过 | ✅ **最省事的"鼠标跟随倾斜"**；只要换掉 CSS 变量前缀/类名 |
| `useInViewOnce` / `Reveal` | `ink-ui.tsx:43-69` / `:71-92` | IntersectionObserver 一次性渐入 + `--wh-reveal-delay` 错峰 | ✅ 时间线条目入场直接用 |
| `useIdleMount` | `ink-ui.tsx:160-183` | 首帧之后 + 空闲才挂载重组件 | ✅ 若加 3D/Canvas 背景 |
| **`AlbumCard`** | `components/web/album/AlbumCard.tsx`（211 行） | hover 7° / press 10° 指针倾斜（写 `--wa-rx/ry/mx/my`，单 rAF）、`IntersectionObserver` 一次性渐入 + 封面懒加载赋 src + 淡入、`data-revealed/data-tilting` 状态属性 | ✅ **最贴近"Web 时间线卡片"的完整范式**（含懒加载与无封面 fallback 首字） |
| `TiltCoverCard` | `components/album/thumb/TiltCoverCard.tsx`（444 行） | 按住拖动捏卡片：弹簧积分（k/c 三档：drag/hover/settle，:77-81）、方向判定（纵向让位滚动）、点击 vs 拖拽 6px 阈值、sheen 高光 | ⚠️ 交互偏触屏（长按），Web 桌面用不上；可借它"欠阻尼回正"的参数 |
| `FloatingDock` | `components/ui/floating-dock.tsx:73-128` | **指针距离 → 缩放/上浮**（`useTransform` + `useSpring`，MAGNIFY_RANGE=120、SCALE=1.16） | ✅ 若做"鼠标跟随"的 dock/年份刻度条，这是现成范式 |
| `hero/pixel 背景` | `components/album/PixelDeskBackground.tsx`、`components/album/space/*` | three/ogl 场景 | ❌ 太重，时间线是长列表 |
| `Stagger` | `components/mobile/Stagger.tsx:17-48` | 给子元素注入递增 `--m-delay` 驱动的 CSS 入场 | ⚠️ 样式在 `mobile.css`（`m-list-item`），Web 可用但需换类 |
| `RemoteImage` | `components/mobile/RemoteImage.tsx` | 变体链 + 逐级回退 + blur 占位 + 本地优先 + `fill` 防 CLS | ✅ 所有缩略图都该走它 |
| `usePrefersReducedMotion` | 两份实现：`ink-ui.tsx:34-40`、`components/web/album/useDesktopViewport.ts:15-26` | `useSyncExternalStore` 订阅 `(prefers-reduced-motion: reduce)` | ✅ 直接用（后者可从 `@/components/web/album/useDesktopViewport` 转出） |
| 动效 token | `app/motion-tokens.css:8-23` | `--motion-fast 140 / base 220 / slow 360` + 两条缓动 + `--motion-rise 12px` + `--motion-stagger 60ms` | ✅ 统一时长 |

### 6.3 复用建议（时间线卡片）

1. **不要引入 three/ogl/gsap**。时间线是长列表 + 文字为主，3D 场景只会拖慢首屏；现有 three 仅在相册银河模式、且强制 `dynamic(ssr:false)`（`app/album/page.tsx:46-49`）。
2. **"3D 悬挂卡片"用纯 CSS `perspective` + `transform: rotateX/rotateY`**，JS 只写 CSS 变量（`TiltCard` 模式），幅度跟随 `AlbumCard`：hover ≤7°、按住 ≤10°。
3. **入场**：`Reveal`/`useInViewOnce` 一次性渐入 + `--motion-stagger` 错峰；不要用 `Stagger`（它的样式绑在移动端 CSS）。
4. **降级**：JS 侧 `usePrefersReducedMotion()` 直接不接管手势（`ink-ui.tsx:114`），CSS 侧再来一层 `@media (prefers-reduced-motion: reduce)`（`web-album.css:1479`、`ink-home.css:952`）。
5. **鼠标跟随高光**用 `radial-gradient(circle at var(--mx) var(--my), …)`（同 `web-album.css:47` 的 `--wa-grad-sheen`），CSS 里定义渐变，组件只写变量。

---

## 7. 风险与限制

### 7.1 CSP（`proxy.ts:16-55`，仅 Web 生效）

```
default-src 'self'
script-src 'self' 'unsafe-inline'        ← 生产；开发额外 'unsafe-eval'
style-src 'self' 'unsafe-inline'
img-src 'self' data: blob: https: http:
media-src 'self' blob: data: https:
font-src 'self' data:
connect-src 'self' https:
worker-src 'self' blob:
frame-src 'self' https://giscus.app
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

对 3D/动效的影响：
- ✅ **WebGL / Canvas / three / ogl 可用**：不需要 eval；shader 是 GPU 编译。
- ✅ `canvas.toDataURL` / `blob:` 纹理缓存可用（`img-src blob:`）。
- ✅ Web Worker 可用（`worker-src 'self' blob:`），离线 Worker `new Worker(blob:)` OK。
- ✅ 内联脚本可用（`'unsafe-inline'` 已在），内联样式同样。
- ❌ **不能用 `eval` / `new Function`**（生产无 `'unsafe-eval'`）：会炸掉的是"用字符串拼函数"的动效库/表达式引擎，以及 **WebAssembly**（需要 `'wasm-unsafe-eval'` 或 `'unsafe-eval'`）—— 所以**不要引入依赖 wasm 的物理/粒子引擎**（如 rapier、wasm 版 GSAP 插件）。
- ❌ 不能内联 `<script>` 从外部域加载（`script-src 'self'`）：任何 CDN 动效库都得走 npm + 自托管。
- ⚠️ 新开第三方域（字体/图片/分析）要同时改 `proxy.ts:20-37`，否则被拦。当前 `img-src https:` 宽松，图片不受限；`connect-src 'self' https:` 允许任意 https 接口。

### 7.2 `MOBILE_EXPORT` 静态导出（`next.config.js`、`scripts/build-mobile.cjs`）

| 事实 | 位置 | 对时间线的影响 |
| --- | --- | --- |
| `output: MOBILE_EXPORT ? 'export' : undefined` | `next.config.js:67` | 静态壳无服务端运行时 |
| `images.unoptimized: true`（导出时） | `next.config.js:73` | `next/image` 退化成裸 `<img>`，**所以项目本来就用 `RemoteImage`** |
| `images.remotePatterns` 白名单来自 `NEXT_PUBLIC_SITE_URL / STORAGE_PUBLIC_BASE_URL / IMAGE_REMOTE_HOSTS`，都缺时回退 `https:**` 并告警 | `next.config.js:33-58` | 只影响 `next/image`；`RemoteImage` 不受限 |
| 构建前把 `app/api`、`app/admin`、`app/dev`、`middleware.ts`、`proxy.ts`、`tests` 移出 | `scripts/build-mobile.cjs:24-37` | **静态壳里没有 CSP/安全头**（proxy 被移出）；也**没有 /api**，所有数据必须走 `apiUrl()` 绝对地址 |
| 注入 `NEXT_PUBLIC_APP_PLATFORM=mobile`、`SKIP_DB_ON_BUILD=1` | `build-mobile.cjs:120-130` | `isMobileShell()` 为 true → `travelDetailHref` 走 `/travel/detail?slug=` |
| 动态路由 `/travel/[slug]` 在静态站取不到文件 | `lib/routes.ts:5-20` 注释 | **时间线卡片链接必须用 `travelDetailHref()`**，不能手拼 `/travel/` + slug |
| 静态导出要求所有页面可在构建期生成 | — | 时间线页是纯客户端（`'use client'` + `useApi`）→ 兼容；若 Web 新组件用 `useSearchParams/usePathname` 需注意 `Suspense` 边界 |
| **禁止把服务端模块 import 进客户端组件** | — | 改版组件里**不要** `import { getTimeline } from '@/lib/modules/timeline/...'`（会拖 prisma 进壳）；只走 `/api/timeline` |

### 7.3 reduced-motion

- JS：`usePrefersReducedMotion()`（§6.2）→ 关闭 JS 驱动的倾斜/位移；已有先例 `TiltCoverCard.tsx:120,257-271`、`ink-ui.tsx:114`。
- CSS：`@media (prefers-reduced-motion: reduce)` 关掉 `transform`/高光（`web-album.css:1479`、`ink-home.css:952`）。
- 现有时间线已有 `motion-safe:animate-pulse`（骨架，`app/timeline/page.tsx:67,177,184-189`）—— 保持这种 `motion-safe:` 前缀习惯。

### 7.4 性能与图片

- 变体 URL 由 `/api/uploads/[...path]` **按需生成**，命中后 `immutable` 长缓存（`proxy.ts:75-82`：`/-(thumbnail|preview|blur)\.(jpg|png|webp)$` → `max-age=31536000, immutable`）。
- 列表首图务必 `variant="thumbnail"`（480px），画册翻页才用 `preview`（1600px）—— 见 `travel-book.service.ts:82-93` 的 `toPhoto`。
- 懒加载：`RemoteImage` 默认 lazy（`priority` 才 eager）；`IntersectionObserver` 进入视口再赋 `src`（`AlbumCard.tsx:64-85`）。
- CLS：`fill` 必须配定尺寸父容器；非 `fill` 给 `width/height`（`RemoteImage.tsx:44-48`）。
- 数据量：`/api/timeline` 最多 2000 条 entry，一次全量渲染；条目过千时考虑 `react-virtuoso`（已装）或按年份分批。
- 首屏 JS：桌面树若单独 `dynamic()`，移动端不会下载（`HomePageClient.tsx:22-36` 的做法）。

### 7.5 SSR / 水合

- 现有 /timeline 是纯客户端页：SSR 只出骨架，首帧无真实内容 → Web 端 FCP 依赖 JS + 一次 `/api/timeline` 往返。若要 Web 首帧直出，可仿 `app/page.tsx:15-50`（Server Component 调 `getTimeline` 下发 `initialData`），但**注意 `/api/timeline` 是公开路径**、页面也要处理未登录。
- 若用 `useDesktopViewport()`：`null`（SSR/首帧）时**只能渲染中性骨架**，不能赌某一侧（`app/album/page.tsx:205-215` 的 P0 事故记录）。
- 静态壳无 SSR → `initialData` 恒为 null，必须保留客户端取数路径。

### 7.6 数据一致性风险（改版最容易被投诉的点）

| 风险 | 说明 | 建议 |
| --- | --- | --- |
| 封面与"设为封面"不一致 | 见 §2.8-1 | 改优先级 |
| 天数两套口径 | 时间线=日期差，画册墙=`TravelDay` 行数（`travel-book.service.ts:180`） | 全站统一或字段换名 |
| 照片数两套口径 | 时间线=`AlbumMedia` 行数；画册墙=回忆照片去重数（`:143-145`） | 用回忆照片数，字段名区分 |
| 草稿是否可见 | 时间线含草稿（无 `confirmedAt` 过滤），画册墙排除草稿 | 若要加「进行中」角标，把 `confirmedAt` 一起下发 |
| 空间成员看不到 | 时间线用 `scopedWhere`，`/api/travels` 用 `spaceScopedWhere` | 与 `/api/travels` 对齐（改用 `spaceScopedWhere`），否则同一趟旅行在列表有、时间线没有 |
| 年份归组时区 | 服务器本地时区取年（`:154`） | 若要稳定，用 UTC 年份或按 `Asia/Shanghai` 固定 |
| 旧 Post 与新 Travel 双计 | 靠 slug 去重（`travelSlugs`，`:111,204`） | 同名不同 slug 会重复出现，接受或加 `date` 近似去重 |
| `id` 冲突 | Post 用 `-1000000` 偏移 | React key 带 type |

### 7.7 验收命令（改版后跑）

```bash
npm run typecheck          # tsc --noEmit
npm run lint               # eslint（warning 预算 460）
npm run tokens:check       # 设计 token 基线门禁（新增页面最容易在这里挂）
npm run test               # vitest（含 tests/security/public-paths.test.ts 对 /api/timeline 的断言）
npm run build              # Web 构建（验证 SSR/动态渲染标记）
```

---

## 8. 附录：文件与行号速查

| 主题 | 文件:行 |
| --- | --- |
| 时间线路由 | `app/api/timeline/route.ts:6,10-13` |
| 时间线服务（当前磁盘） | `lib/modules/timeline/timeline.service.ts:14-41`（类型）、`:57-108`（四路查询）、`:111`（slug 去重集）、`:118-149`（相册聚合）、`:153-157`（push/分组）、`:173-200`（Travel 映射）、`:203-217`（Post）、`:220-233`（Memory）、`:236-241`（排序） |
| 时间线页面 | `app/timeline/page.tsx:17-37,41,48-50,58-72,75-82,111,112-141,122-138,199-233` |
| 时间线缩略图 | `components/timeline/TimelineCover.tsx:10-21` |
| 时间线 metadata | `app/timeline/layout.tsx:1-4` |
| 可见性 | `lib/visibility.ts:6-18`；`lib/modules/access/space-scope.ts`（`spaceScopedWhere`） |
| 公开路径 | `lib/public-paths.ts:49-69`（`/api/timeline` 在 :53） |
| HTTP 缓存 | `lib/http-cache.ts:37-45,48-59` |
| 取数层 | `lib/client/use-api.ts:60,105-127,143-151,153-266`；`lib/client/api.ts:13-20,60-118` |
| API 基址 / 路由 | `lib/api-base.ts:9-18`；`lib/routes.ts:13-25` |
| 桌面壳 | `components/layout/DesktopChrome.tsx:26-34,109,166`；`components/layout/LayoutContent.tsx:66,73-92,127-148` |
| 底部 Tab | `components/layout/MobileBottomNav.tsx:71-76,153` |
| Web 断点 hook | `hooks/use-desktop-viewport.ts:18,40-42`；`hooks/use-is-mobile.ts:5,25-27` |
| Web 皮肤 | `app/web-v4.css:5,18,20-26,145,270-275`；`components/web/home/ink-home.css:1-11`；`components/web/album/web-album.css:1-9,1470-1479` |
| Token | `app/tokens.css:18,668-680,848-860,1062-1101,1253`；`app/motion-tokens.css:8-23`；`tailwind.config.js:26-32,48-62,84-102,151-160,187-270` |
| Travel 读模型 | `lib/modules/travel/travel.service.ts:76-118`（列表，含 days→memories→media）、`:186-221`（`getTravelMemoryPhotos`，THUMBNAIL/PREVIEW 变体 + 去重）；`lib/modules/travel/travel.mapper.ts:51-55,58-106` |
| Travel 接口 | `app/api/travels/route.ts:32-58`；`app/api/travels/by-slug/[slug]/detail/route.ts:64-70,72-119` |
| 照片上传（不建 Album） | `app/api/travels/[id]/photos/route.ts:15,17-29,88-112` |
| Album 读模型 | `lib/modules/album/album.service.ts:17-36,51-54,69-75,77-98,139-154` |
| 画册（Travel Book） | `lib/modules/album/travel-book.service.ts:39-57,95-185,180,194-344,352-358,418-424,434-454` |
| 画册接口 | `app/api/travel-book/route.ts:18-32` |
| 相册接口 | `app/api/album/route.ts:32-40,131-139` |
| Prisma 模型 | `prisma/schema.prisma:438-489`(Travel), `:492-505`(TravelDay), `:508-526`(Location), `:529-559`(Memory), `:562-573`(MemoryMedia), `:576-614`(Media), `:617-630`(MediaVariant), `:633-661`(Album), `:664-674`(AlbumMedia), `:719-735`(TimelineItem), `:281`(Visibility), `:298-310`(MediaType/MediaVariantType) |
| 媒体 URL | `lib/media-url.ts:27-41,50-58`；`lib/media/variant-url.ts:7-9,114-118,126-145`；`components/mobile/RemoteImage.tsx:32-54,56-111` |
| 动效可复用件 | `components/web/home/ink-ui.tsx:34-40,43-69,71-92,98-154,160-183`；`components/web/album/AlbumCard.tsx:20-23,57,64-85,88-124`；`components/ui/floating-dock.tsx:73-128`；`components/album/thumb/TiltCoverCard.tsx:32-44,77-81` |
| 安全头 / 静态导出 | `proxy.ts:16-55,75-82`；`next.config.js:2,33-58,67-74`；`scripts/build-mobile.cjs:24-37,120-130` |
| Token 门禁 | `scripts/check-design-tokens.mjs:22-35,61-68` |
