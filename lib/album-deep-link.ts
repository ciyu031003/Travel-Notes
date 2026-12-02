/**
 * 画册深链：/album?book=<bookKey>。
 * 首页画册目录（桌面 HomeBooks / 移动端 HomeMobile）与画册墙共用一个口径，
 * 打开画册即直达对应城市/旅行画册。
 */
import { ALBUM_MODE_KEYS, type AlbumModeKey } from './album-modes'

export function albumDeepLink(bookKey: string): string {
  return `/album?book=${encodeURIComponent(bookKey)}`
}

/** 从当前页面 URL 解析 ?book= 参数（客户端专用，SSR/静态导出无 window 时返回 null）。 */
export function readBookKeyFromUrl(search: string): string | null {
  if (!search) return null
  try {
    const params = new URLSearchParams(search.slice(search.indexOf('?') + 1))
    return params.get('book')
  } catch {
    return null
  }
}

/**
 * 相册页「视图深链」（2026-12-02 · 遗留点 P2-7「相册深链未支持」）
 * ============================================================================
 * 支持三类参数，互相独立：
 *   ?mode=pixel|space|book   直开某个模式（画册/像素/银河）；
 *   ?city=<城市名或 postSlug> 像素模式 + 选中该城市（数据到位后再落选中）；
 *   ?archive=1               再直接打开该城市的旅行档案（空间相册 → 某次旅行的档案）。
 *   ?book=<bookKey>          画册模式直达某本书（原有能力，保持不变）。
 *
 * 例：/album?city=大理&archive=1（空间页「查看相册」→ 直接落到那次旅行的档案）
 */
export interface AlbumViewDeepLink {
  bookKey: string | null
  mode: AlbumModeKey | null
  city: string | null
  archive: boolean
}

export function readAlbumViewDeepLink(search: string): AlbumViewDeepLink {
  const empty: AlbumViewDeepLink = { bookKey: null, mode: null, city: null, archive: false }
  if (!search) return empty
  try {
    const query = search.includes('?') ? search.slice(search.indexOf('?') + 1) : search
    const params = new URLSearchParams(query)
    const rawMode = params.get('mode')
    const mode =
      rawMode && (ALBUM_MODE_KEYS as readonly string[]).includes(rawMode) ? (rawMode as AlbumModeKey) : null
    const rawCity = params.get('city')
    return {
      bookKey: params.get('book'),
      mode,
      city: rawCity && rawCity.trim() ? rawCity.trim() : null,
      archive: params.get('archive') === '1',
    }
  } catch {
    return empty
  }
}

/** 构造「直达某城市旅行档案」的深链（空间相册、星图点选等入口用） */
export function albumArchiveDeepLink(cityName: string): string {
  return `/album?city=${encodeURIComponent(cityName)}&archive=1`
}
