import { describe, it, expect, beforeEach } from 'vitest'
import { armMapRuntime, isMapRuntimeArmed, resetMapRuntimeForTests } from '@/lib/map/use-map-runtime'

describe('地图运行时按需启用', () => {
  beforeEach(() => {
    resetMapRuntimeForTests()
  })

  it('默认不启用（App 打开不加载高德 SDK）', () => {
    expect(isMapRuntimeArmed()).toBe(false)
  })

  it('启用后保持启用，且重复调用幂等', () => {
    armMapRuntime()
    expect(isMapRuntimeArmed()).toBe(true)
    armMapRuntime()
    expect(isMapRuntimeArmed()).toBe(true)
  })
})
