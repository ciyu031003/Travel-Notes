/**
 * 高德 JS API 2.0 单飞加载器（地图域唯一入口）
 * ============================================================================
 * 关键约束（方案 v2 §3 D7 / D2）：
 *  · **单飞**：同一 (key, version, securityJsCode, timeout) 签名并发调用只注入一次
 *    script、复用同一个 Promise —— 「地图图面初始化」按次计费，React 反复挂载绝不能重复加载；
 *  · **可降级**：未配置 key / 脚本加载超时 / 运行环境不支持时返回 { amap: null }，
 *    调用方切换到自有足迹图（绝不白屏、绝不抛到 ErrorBoundary）；
 *  · **失败可重试**：失败后从单飞表移除并清理残留 script，下一次调用重新注入；
 *  · **可测试**：允许注入 injector，CI 里永远不真的打高德域名。
 *
 * 安全密钥（securityJsCode）口径：
 *  · 2021-12-02 之后申请的 key 需要它，否则地图/服务类能力会失败；
 *  · 本项目 D2 的最终形态是「检索/逆地理走自有服务端代理」，安全密钥只留服务端；
 *    地图渲染本身仍需要前端带 securityJsCode（高德不支持纯服务端渲染地图）；
 *  · 因此这里支持两种来源：显式 options > 构建期 env（NEXT_PUBLIC_AMAP_SECURITY_CODE）。
 *    生产若改用高德「代理服务器转发」模式，则不要配 env，改由 /api/map/* 代理承担检索签名。
 */

/** 高德 Pixel（lngLatToContainer 返回值；只声明 getX/getY） */
export interface AmapPixel {
  getX(): number
  getY(): number
}

/** 高德 Map 实例的最小可用接口（只声明本项目用到的能力，避免引入 @types 依赖） */
export interface AmapMapLike {
  add(overlay: unknown): void
  remove(overlay: unknown): void
  destroy(): void
  resize(): void
  setZoomAndCenter(zoom: number, center: [number, number]): void
  setCenter(center: [number, number]): void
  /** 指定显示范围（中国全境一次入画；resize 后重算） */
  setBounds(bounds: [[number, number], [number, number]], immediately?: boolean, avoid?: number[]): void
  /** 2.0 正式方法：切换 POI/道路/建筑等底图元素 */
  setFeatures(features: string[]): void
  getZoom(): number
  setZoom(zoom: number): void
  /** 当前中心（LngLat；兼容 properties 与 getLat/getLng 两种形态） */
  getCenter(): unknown
  /** 经纬度 → 容器像素坐标（卡片层投影的唯一来源） */
  lngLatToContainer(lnglat: [number, number]): AmapPixel
  on(event: string, handler: (...args: unknown[]) => void): void
  off(event: string, handler: (...args: unknown[]) => void): void
  /** 把全部 overlay 收进视野（多点路线时用）；老版本可能没有 */
  setFitView?(overlays?: unknown[], immediately?: boolean, avoid?: number[], maxZoom?: number): void
  /** 2.0 支持；老版本可能没有，调用处用可选链兜底 */
  setMapStyle?(style: string): void
  /** 控制旋转/俯仰/动画开关（低端机锁 2D 时用） */
  setStatus?(status: Record<string, unknown>): void
}

/** 高德 Marker 实例的最小接口 */
export interface AmapMarkerLike {
  setMap(map: unknown): void
  setPosition(position: [number, number]): void
  on(event: string, handler: (...args: unknown[]) => void): void
}

/** AMap 命名空间（只声明本项目用到的构造器/方法） */
export interface AmapNamespace {
  Map: new (container: HTMLElement | string, options?: Record<string, unknown>) => AmapMapLike
  Marker: new (options?: Record<string, unknown>) => AmapMarkerLike
  plugin?: (names: string | string[], ready: () => void) => void
  /** 折线（地图路线）；老版本 SDK 可能没有，调用处用 typeof 判断 */
  Polyline?: new (options?: Record<string, unknown>) => { setMap(map: unknown): void; setPath(path: Array<[number, number]>): void }
}

export interface AmapLoaderConfig {
  key: string
  securityJsCode?: string
  version?: string
  timeoutMs?: number
}

export interface AmapLoadResult {
  amap: AmapNamespace | null
  /** 降级原因（给 UI 展示） */
  reason?: string
}

declare global {
  interface Window {
    AMap?: AmapNamespace
    _AMapSecurityConfig?: { securityJsCode?: string }
  }
}

const DEFAULT_VERSION = '2.0'
const DEFAULT_TIMEOUT_MS = 8000

/** 进行中的加载：按签名分桶（不同 security/timeout 不会互相复用/互相干扰） */
const pendingLoads = new Map<string, Promise<AmapLoadResult>>()
/** 已注入但尚未成功的 script（失败/超时时要移除，避免重试叠加） */
const inflightScripts = new Map<string, HTMLScriptElement>()

export function readAmapKeyFromEnv(): string {
  const raw = process.env.NEXT_PUBLIC_AMAP_JS_KEY
  return typeof raw === 'string' ? raw.trim() : ''
}

export function readAmapSecurityCodeFromEnv(): string {
  const raw = process.env.NEXT_PUBLIC_AMAP_SECURITY_CODE
  const code = typeof raw === 'string' ? raw.trim() : ''
  // 安全密钥带 NEXT_PUBLIC_ 前缀会被打进客户端 bundle：仅限本地 dev / Spike。
  // 生产最终形态是「检索走服务端代理」，地图渲染若必须带 SCode，也应在构建时明确接受该风险。
  if (code && process.env.NODE_ENV === 'production') {
    console.warn(
      '[map] NEXT_PUBLIC_AMAP_SECURITY_CODE 会被打包进客户端（任何用户可读）。' +
        '生产请评估是否改用服务端代理（/api/map/*），或接受「域名白名单 + 仅自用」的风险。',
    )
  }
  return code
}

/** 是否已配置 key（决定 UI 是否尝试加载地图） */
export function isAmapConfigured(): boolean {
  return readAmapKeyFromEnv().length > 0
}

/** 签名：只有四项一致才共享同一次加载 */
export function amapLoaderSignature(config: AmapLoaderConfig): string {
  return [config.key, config.version || '', config.securityJsCode || '', String(config.timeoutMs || '')].join('|')
}

/** 默认注入器：向 document 注入 webapi.amap.com 的 script，超时/报错即失败并清理节点 */
function defaultInjector(config: AmapLoaderConfig): Promise<AmapNamespace> {
  return new Promise<AmapNamespace>((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('非浏览器环境'))
      return
    }
    if (window.AMap) {
      resolve(window.AMap)
      return
    }
    if (config.securityJsCode) {
      window._AMapSecurityConfig = { securityJsCode: config.securityJsCode }
    }

    const version = config.version || DEFAULT_VERSION
    const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
    const signature = amapLoaderSignature(config)
    const script = document.createElement('script')
    let settled = false

    const cleanup = () => {
      if (script.parentNode) script.parentNode.removeChild(script)
      inflightScripts.delete(signature)
    }

    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('高德地图脚本加载超时'))
    }, timeoutMs)

    script.src =
      'https://webapi.amap.com/maps?v=' + encodeURIComponent(version) + '&key=' + encodeURIComponent(config.key)
    script.async = true
    script.onload = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      inflightScripts.delete(signature)
      if (window.AMap) resolve(window.AMap)
      else reject(new Error('高德地图脚本已加载但 AMap 未就绪'))
    }
    script.onerror = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      cleanup()
      reject(new Error('高德地图脚本网络错误'))
    }

    inflightScripts.set(signature, script)
    document.head.appendChild(script)
  })
}

/**
 * 加载高德 JS API（单飞 + 失败可重试 + 永不抛）。
 * 未配置 key 时直接返回降级结果，不产生任何网络请求。
 */
export async function loadAmap(
  options: Partial<AmapLoaderConfig> & {
    injector?: (config: AmapLoaderConfig) => Promise<AmapNamespace>
  } = {},
): Promise<AmapLoadResult> {
  const key = (options.key ?? readAmapKeyFromEnv()).trim()
  if (!key) return { amap: null, reason: '尚未配置高德地图 Key' }

  const config: AmapLoaderConfig = {
    key,
    securityJsCode: (options.securityJsCode ?? readAmapSecurityCodeFromEnv()).trim() || undefined,
    version: options.version || DEFAULT_VERSION,
    timeoutMs: options.timeoutMs || DEFAULT_TIMEOUT_MS,
  }
  const signature = amapLoaderSignature(config)
  const existing = pendingLoads.get(signature)
  if (existing) return existing

  const injector = options.injector || defaultInjector
  const task = injector(config)
    .then<AmapLoadResult>((amap) => ({ amap }))
    .catch<AmapLoadResult>((error: unknown) => {
      const message = error instanceof Error ? error.message : '高德地图加载失败'
      return { amap: null, reason: message }
    })
    .finally(() => {
      // 无论成功失败都从单飞表移除：失败允许重试；成功时 window.AMap 已在，重复调用是廉价的
      pendingLoads.delete(signature)
    })
  pendingLoads.set(signature, task)
  return task
}

/** 测试专用：重置单飞状态与残留 script 记录 */
export function resetAmapLoaderForTests(): void {
  pendingLoads.clear()
  Array.from(inflightScripts.values()).forEach((script) => {
    if (script.parentNode) script.parentNode.removeChild(script)
  })
  inflightScripts.clear()
}