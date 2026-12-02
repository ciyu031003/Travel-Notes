import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/map/flags/route'

/** 地图开关接口（I4）：enabled 只表达远端 kill switch，不判 key；且绝不返回密钥 */
describe('GET /api/map/flags', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('未配置任何 key 时 enabled 仍为 true（key 由客户端构建期判断）', async () => {
    vi.stubEnv('AMAP_MAP_ENABLED', undefined as unknown as string)
    vi.stubEnv('AMAP_WEB_KEY', undefined as unknown as string)
    const res = await GET()
    const body = await res.json()
    expect(body.enabled).toBe(true)
    expect(body.searchEnabled).toBe(false)
    expect(body.regeoEnabled).toBe(false)
    expect(body.degradeReason).toBeUndefined()
  })

  it('kill switch（AMAP_MAP_ENABLED=0）优先级最高：全部关闭并给原因', async () => {
    vi.stubEnv('AMAP_MAP_ENABLED', '0')
    vi.stubEnv('AMAP_WEB_KEY', 'web-key-should-not-leak')
    const res = await GET()
    const body = await res.json()
    expect(body.enabled).toBe(false)
    expect(body.searchEnabled).toBe(false)
    expect(body.degradeReason).toContain('关闭')
    expect(JSON.stringify(body)).not.toContain('web-key-should-not-leak')
  })

  it('服务端有 Web 服务 key 时开启检索/逆地理', async () => {
    vi.stubEnv('AMAP_MAP_ENABLED', '1')
    vi.stubEnv('AMAP_WEB_KEY', 'web-key')
    const body = await (await GET()).json()
    expect(body.enabled).toBe(true)
    expect(body.searchEnabled).toBe(true)
    expect(body.regeoEnabled).toBe(true)
    expect(JSON.stringify(body)).not.toContain('web-key')
  })

  it('响应不允许被共享缓存（含用户相关的开关）', async () => {
    const res = await GET()
    expect(res.headers.get('Cache-Control')).toContain('private')
  })
})
