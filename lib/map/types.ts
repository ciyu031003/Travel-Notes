/**
 * 地图域 · 公共类型（高德接入 P1 起）
 * ============================================================================
 * 设计要点（见 docs/design/高德地图集成-可行性与分阶段方案-v2.md）：
 *  · 坐标只允许 GCJ-02 落库（高德唯一真值），WGS-84 仅在转换入口出现；
 *  · PlaceRef 是「用户确认过的地点」，不是高德 POI 原始记录 —— 协议 3.5 禁止
 *    存储/缓存服务数据，所以这里只留展示与导航必需字段；
 *  · MapProvider 是供应商抽象：首版实现是 JS API（components/map），
 *    将来若换原生 SDK 或自研离线图，只替换实现，UI 不动。
 */

/** 坐标体系（源数据侧：EXIF/GPS/公开数据是 wgs84；落库侧一律 gcj02） */
export type CoordSys = 'gcj02' | 'wgs84'

/** 地点来源：amap=用户在高德检索/点选中确认；manual=手输；photo=照片 EXIF（本机）；city=本地城市表 */
export type PlaceSource = 'amap' | 'manual' | 'photo' | 'city'

/**
 * 用户确认过的地点（唯一值对象）。
 * - lat/lng **一律为 GCJ-02**（coordSys 收紧成字面量，从类型上杜绝混用；
 *   海外坐标由 gcj02.ts 判定为境外后原样保留，语义仍标 gcj02 —— P1.5 回填时一并细化）
 */
export interface PlaceRef {
  name: string
  address?: string
  lat: number
  lng: number
  coordSys: 'gcj02'
  source: PlaceSource
  city?: string
  province?: string
  district?: string
}

/** 地图上的一个标记 */
export interface MapMarker {
  /** 稳定 id（用于增量更新/去重，不落库） */
  id: string
  place: PlaceRef
  /** 标记下方文字（默认用 place.name） */
  label?: string
  /** 图标种类：景点高亮层用（5A / 游乐园 / 其他景点）；不传走默认点位 */
  kind?: 'five-a' | 'theme-park' | 'scenic'
  /** 聚合数量：同一分类的多个景点合在一个徽章上时显示数字（默认 1） */
  count?: number
}

/** 地图初始化参数 */
export interface MapInitOptions {
  center: { lat: number; lng: number }
  zoom?: number
  /** 暗色主题（跟随 html.dark） */
  dark?: boolean
  /** 低端机 / reduce-motion：锁 2D、禁动画 */
  liteMode?: boolean
}

/** 供应商抽象（首版用 AMap JS API 实现；原生 SDK / 离线图只需要换实现） */
export interface MapProvider {
  readonly name: 'amap' | 'offline'
  mount(container: HTMLElement, options: MapInitOptions): Promise<void>
  setMarkers(markers: MapMarker[]): void
  setCenter(center: { lat: number; lng: number }, zoom?: number): void
  resize(): void
  destroy(): void
}

/** 地图能力状态（用于 UI 降级与远端开关） */
export interface MapCapabilities {
  /** 是否已配置 JS API key（构建期注入） */
  keyConfigured: boolean
  /** 远端开关：地图是否可用（配额事故/政策变化时由服务端关闭） */
  enabled: boolean
  /** 检索是否可用（服务端代理，配额告急时可单独关） */
  searchEnabled: boolean
  /** 逆地理是否可用 */
  regeoEnabled: boolean
  /** 降级原因（给 UI 展示，人话） */
  degradeReason?: string
}

/** 默认能力（未配置 key 时的安全缺省：全部降级） */
export const MAP_CAPABILITIES_DEGRADED: MapCapabilities = Object.freeze({
  keyConfigured: false,
  enabled: false,
  searchEnabled: false,
  regeoEnabled: false,
  degradeReason: '尚未配置高德地图 Key',
} as MapCapabilities)