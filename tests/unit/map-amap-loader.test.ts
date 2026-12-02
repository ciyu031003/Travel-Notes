import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadAmap,
  isAmapConfigured,
  readAmapKeyFromEnv,
  readAmapSecurityCodeFromEnv,
  resetAmapLoaderForTests,
  type AmapNamespace,
} from '@/lib/map/amap-loader'

const fakeAmap = { Map: class {}, Marker: class {} } as unknown as AmapNamespace

describe('amap-loader', () => {
  beforeEach(() => {
    resetAmapLoaderForTests()
    vi.unstubAllEnvs()
  })

  it('未配置 key 时直接降级，不调用 injector（也不发请求）', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', '')
    const injector = vi.fn(async () => fakeAmap)
    const result = await loadAmap({ injector })
    expect(result.amap).toBeNull()
    expect(result.reason).toContain('Key')
    expect(injector).not.toHaveBeenCalled()
    expect(isAmapConfigured()).toBe(false)
  })

  it('单飞：并发 10 次只加载一次，且拿到同一个结果', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', 'test-key')
    let calls = 0
    const injector = async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 10))
      return fakeAmap
    }
    const results = await Promise.all(Array.from({ length: 10 }, () => loadAmap({ injector })))
    expect(calls).toBe(1)
    results.forEach((r) => expect(r.amap).toBe(fakeAmap))
  })

  it('不同签名（不同安全密钥）不共享单飞，互不干扰', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', 'test-key')
    const calls: string[] = []
    const injector = async (config: { securityJsCode?: string }) => {
      calls.push(config.securityJsCode || 'none')
      await new Promise((r) => setTimeout(r, 5))
      return fakeAmap
    }
    await Promise.all([
      loadAmap({ injector, securityJsCode: 'sc-a' }),
      loadAmap({ injector, securityJsCode: 'sc-b' }),
      loadAmap({ injector, securityJsCode: 'sc-a' }),
    ])
    expect(calls.filter((c) => c === 'sc-a')).toHaveLength(1)
    expect(calls.filter((c) => c === 'sc-b')).toHaveLength(1)
  })

  it('失败后清空单飞，下一次可以重试成功', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', 'test-key')
    let calls = 0
    const flaky = async () => {
      calls += 1
      if (calls === 1) throw new Error('网络错误')
      return fakeAmap
    }
    const first = await loadAmap({ injector: flaky })
    expect(first.amap).toBeNull()
    expect(first.reason).toContain('网络错误')
    const second = await loadAmap({ injector: flaky })
    expect(second.amap).toBe(fakeAmap)
    expect(calls).toBe(2)
  })

  it('injector 抛非 Error 时也有可读原因（不把 undefined 抛给 UI）', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', 'test-key')
    const injector = async (): Promise<AmapNamespace> => {
      throw 'boom'
    }
    const result = await loadAmap({ injector })
    expect(result.amap).toBeNull()
    expect(result.reason).toBe('高德地图加载失败')
  })

  it('node 环境（无 window/document）使用默认注入器时安全降级', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', 'test-key')
    const result = await loadAmap()
    expect(result.amap).toBeNull()
    expect(result.reason).toBe('非浏览器环境')
  })

  it('key / 安全密钥从 env 读取并去掉空白', async () => {
    vi.stubEnv('NEXT_PUBLIC_AMAP_JS_KEY', '  abc123  ')
    vi.stubEnv('NEXT_PUBLIC_AMAP_SECURITY_CODE', '  sc-xyz  ')
    expect(readAmapKeyFromEnv()).toBe('abc123')
    expect(readAmapSecurityCodeFromEnv()).toBe('sc-xyz')
    expect(isAmapConfigured()).toBe(true)
  })
})
