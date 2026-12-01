/**
 * 「纪念日 / 相册口令」日期口径（O1）。
 *
 * 相册口令 = 纪念日那一天。纪念日记录是按**本地日历日**写入的
 * （2023-05-20 00:00 +08:00 存成 2023-05-19T16:00Z），而 /api/anniversaries
 * 下发的是 toISOString() 的 UTC 串 —— 直接 slice(0,10) 会得到 2023-05-19，
 * 比纪念日管理/纪念日卡片上显示的日期早一天，用户照着看到的日期输入必然打不开锁。
 *
 * 服务端口径（app/api/verify-album-password）：按**服务端本地日历日**取口令，
 * 同时兼容旧的 UTC 日期写法。这里用同一套本地日历日取法，展示和服务端对得上。
 */

/** 任意日期串（'YYYY-MM-DD' 或带时间的 ISO）→ 本地日历日 'YYYY-MM-DD'；解析失败返回 '' */
export function localDayKey(value?: string | null): string {
  if (!value) return ''
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return y + '-' + m + '-' + day
}

/**
 * 纪念日列表 → 本地日历日（升序去重）。
 * 服务端兜底口令取的是「最早的一条记录」，这里排序后取第一个与服务端一致。
 */
export function sortedLocalDayKeys(items: Array<{ date?: string | null } | null | undefined>): string[] {
  const keys = new Set<string>()
  for (const item of items) {
    const key = localDayKey(item?.date)
    if (key) keys.add(key)
  }
  return Array.from(keys).sort()
}
