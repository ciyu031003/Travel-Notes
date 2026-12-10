/**
 * 中间件公开路径白名单（唯一事实源，middleware.ts 与安全测试共用）。
 *
 * 两级模型：
 * - PUBLIC_PATHS：完全公开（不区分方法），如登录/注册/健康检查/上传静态资源。
 * - PUBLIC_READ_PATHS：公开内容读路径 —— 游客可浏览公开内容（产品规则：记录需登录）。
 *   仅放行 GET/HEAD/OPTIONS；写方法（POST/PUT/DELETE）仍需登录（走中间件登录重定向）。
 *   数据可见性仍由各 API 的 scopedWhere 保证（匿名只返回公开内容）。
 */

export const PUBLIC_PATHS = [
  '/login',
  // 法律页面（隐私政策 / 用户协议 / 帮助与支持）：**必须匿名可访问**。
  // App Store 5.1.1 要求隐私政策链接可公网访问，审核员是未登录状态点开的；
  // 若被登录门禁重定向到 /login，审核会以「隐私政策不可访问」直接驳回。
  // 国内 APP 备案核验同理（备案信息里填的就是这三个地址）。
  '/privacy',
  '/terms',
  '/support',
  '/download',
  '/admin/login',
  '/admin/setup',
  '/admin/change-password',
  '/forgot-password',
  '/api/login',
  '/api/check-auth',
  '/api/logout',
  '/api/verify-album-password',
  '/api/admin/login',
  '/api/admin/check',
  '/api/admin/logout',
  '/api/admin/setup',
  // '/api/admin/settings' 有意不在公开列表：全部子路由各自 requireAuth（不应整段公开）
  // P0-2：旧的管理员强改密端点已删除（账号接管链），不要再加回白名单。
  '/api/forgot-password',
  '/api/register',
  '/api/version',
  // 地图能力开关：只返回布尔（enabled/searchEnabled/regeoEnabled），不含任何密钥；
  // 公开是为了 dev 预览台 / 未登录时也能安全降级（否则拿到登录页 HTML → JSON 解析失败）。
  '/api/map/flags',
  '/api/health',
  // 客户端崩溃上报（D 新增，P1-25 配套；1.29.0 定名 client-error）：会话过期/未登录时
  // 也必须能上报，否则最需要诊断的崩溃场景恰好被中间件拦掉。仅放行精确路径，
  // 见 EXACT_ONLY_PUBLIC_PATHS。
  '/api/diagnostics/client-error',
  // P1a 协同：实时服务（独立 Node 进程，没有用户会话）提交 Yjs 快照 / 读取初始快照。
  // 只放行这个**精确前缀**，端点内部用 x-collab-secret 常量时间比较自守卫（见
  // app/api/internal/plan-doc/[planId]/route.ts）；不要泛化成 /api/internal/*。
  '/api/internal/plan-doc',
  // 行程生命周期 cron（V3）：只放行这一个精确路径；路由内用 x-trip-secret 常量时间校验。
  '/api/internal/trip-lifecycle',
  '/api/uploads',
  '/uploads',
  '/_next',
]

/**
 * 公开内容读路径（游客只读浏览；写操作仍要求登录）。
 * 与 scopedWhere 可见性模型一致：匿名请求只返回「公开/可见」内容，不泄露私人数据。
 */
export const PUBLIC_READ_PATHS = [
  // 首页聚合 / 旅行 / 时间线 / 看板
  '/api/home',
  '/api/travels',
  '/api/timeline',
  '/api/dashboard',
  // 碎碎念 / 搜索
  '/api/moments',
  '/api/search',
  // 旅行圈（Feed / 用户主页）
  '/api/social/posts',
  '/api/social/users',
  // 画册 / 相册（相册由 album_token 自守卫，未解锁 403 走解锁弹层）
  '/api/travel-book',
  '/api/album',
  // 纪念日 / 弹幕 / RSS / 历史图片（内容图）
  '/api/anniversaries',
  '/api/danmaku',
  '/api/images',
  '/feed.xml',
]

/**
 * 旅行圈页面（R2 路由加固）：**公开内容本来就是给游客看的**，页面不该再挡一道登录。
 * 只放行 feed 与「某条旅行故事」详情 `/circle/<id>`；
 * `/circle/user/<id>`（别人的资料页）与写操作一律仍需登录。
 *
 * 单独写一个函数而不是往 PUBLIC_PATHS 里加前缀：后者会把 `/circle/user/1`
 * 也一起放行（`/circle/` 前缀匹配），那是对游客泄露用户资料页。
 */
export function isPublicCirclePage(pathname: string): boolean {
  if (pathname === '/circle') return true
  if (pathname.startsWith('/circle/user')) return false
  return /^\/circle\/[^/]+$/.test(pathname)
}

/**
 * 只允许精确匹配的公开路径（不做前缀泛化）。
 * 为什么：`/api/diagnostics/client-error` 是崩溃上报端点，放行它是为了让未登录/会话过期时也能上报；
 * 若按前缀放行 `/api/diagnostics/*`，以后该前缀下新增的敏感子路由（如 admin 查询）会不知不觉变成匿名可访问。
 * （1.29.0 修正：端点定名 `/api/diagnostics/client-error` 后这里必须同步——此前旧路径
 * `/api/diagnostics` 在白名单里，实际端点 307 到登录页，匿名上报全丢。）
 */
const EXACT_ONLY_PUBLIC_PATHS = new Set<string>(['/api/diagnostics/client-error'])

/** 段边界匹配：/api/login 命中 /api/login 与 /api/login/x，但不误放 /api/login-xyz；精确路径见上 */
export function isPublicPath(pathname: string): boolean {
  if (EXACT_ONLY_PUBLIC_PATHS.has(pathname)) return true
  return PUBLIC_PATHS.some(
    (p) =>
      !EXACT_ONLY_PUBLIC_PATHS.has(p) &&
      (pathname === p || pathname.startsWith(p.endsWith('/') ? p : p + '/')),
  )
}

/**
 * 静态资源路径判定（middleware matcher 的代码内版本）。
 *
 * 背景：matcher 曾用「路径含点即排除」（`.*\..*`），任何带点动态段
 * （如 /travel/x.y、/api/social/posts/1.json）都会整条绕过中间件登录门禁。
 * 现改为只豁免已知静态扩展名，且 /api/ 一律不豁免——API 数据安全不受影响；
 * 页面路径即使被 Next 以带点 slug 命中，也只是客户端壳，数据仍由 API 层门禁。
 */
const STATIC_ASSET_RE = new RegExp(
  '\\.(?:png|jpg|jpeg|gif|svg|webp|avif|ico|css|js|mjs|map|txt|xml|json|webmanifest|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|wasm)$',
  'i',
)

export function isStaticAssetPath(pathname: string): boolean {
  if (pathname.startsWith('/api/')) return false
  return STATIC_ASSET_RE.test(pathname)
}

function isPublicReadPath(pathname: string): boolean {
  return PUBLIC_READ_PATHS.some((p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : p + '/'))
}

/**
 * 开发工具页（`/dev/ui` 组件预览台）——**只在非生产环境**公开。
 *
 * 为什么需要：预览台本身已有 `page.tsx` 的 `notFound()` 守卫（生产构建下 404，
 * 除非显式 `DEV_UI=1`），但它不在登录白名单里，于是本地/CI 只要没有数据库
 * （登录接口 500），开发者**连自己的预览台都打不开**。
 *
 * 为什么不写进 `PUBLIC_PATHS`：那是无条件白名单。若有人用 `DEV_UI=1` 构建生产包，
 * 预览台就变成公开页面了。这里按 `NODE_ENV` 收口，生产一律返回 false，保持原有门禁。
 */
export function isDevToolPath(pathname: string): boolean {
  if (process.env.NODE_ENV === 'production') return false
  return pathname === '/dev/ui' || pathname.startsWith('/dev/ui/')
}

/** 中间件最终判定：完全公开 或 公开内容读请求 或 开发工具页（仅非生产） */
export function isPublicRequest(pathname: string, method: string): boolean {
  if (isPublicPath(pathname)) return true
  if (isDevToolPath(pathname)) return true
  const isRead = method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
  if (!isRead) return false
  // 旅行圈页面：游客可读，交互（点赞/评论/收藏）仍需登录
  if (isPublicCirclePage(pathname)) return true
  return isPublicReadPath(pathname)
}