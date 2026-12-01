import { describe, expect, it } from 'vitest'
import {
  clamp,
  countValueAt,
  easeOutCubic,
  lerp,
  stackLayerLayout,
  tiltFromPointer,
} from '@/components/motion/motion-math'

/**
 * 动效原语的纯函数单测（M1）
 * ---------------------------------------------------------------------------
 * 只测几何/缓动这些「能算错」的地方；DOM 行为（rAF、IO、指针事件）留给
 * /dev/ui/motion-preview 的人工/截图验证，不在 node 环境里造假 DOM。
 */

describe('clamp', () => {
  it('夹在区间内', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
  })

  it('NaN / Infinity 不会漏进 CSS 变量', () => {
    expect(clamp(Number.NaN, 2, 8)).toBe(2)
    expect(clamp(Number.POSITIVE_INFINITY, 2, 8)).toBe(8)
    expect(clamp(Number.NEGATIVE_INFINITY, 2, 8)).toBe(2)
  })
})

describe('lerp / easeOutCubic', () => {
  it('lerp 端点与中点', () => {
    expect(lerp(0, 10, 0)).toBe(0)
    expect(lerp(0, 10, 1)).toBe(10)
    expect(lerp(0, 10, 0.5)).toBe(5)
  })

  it('easeOut 端点精确，中段快于线性（快起慢收）', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
    // 越界输入被夹住，不会返回负数或 >1
    expect(easeOutCubic(-1)).toBe(0)
    expect(easeOutCubic(2)).toBe(1)
  })

  it('countValueAt 单调且落点正确', () => {
    expect(countValueAt(0, 100, 0)).toBe(0)
    expect(countValueAt(0, 100, 1)).toBe(100)
    const samples = [0.1, 0.3, 0.6, 0.9].map((p) => countValueAt(20, 80, p))
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]).toBeGreaterThan(samples[i - 1])
    }
    // 金额（¥1280）这类非 0 起点的值也应落在两端之间
    expect(countValueAt(1280, 1360, 0)).toBe(1280)
    expect(countValueAt(1280, 1360, 1)).toBe(1360)
  })
})

describe('tiltFromPointer', () => {
  const size = { width: 300, height: 200 }

  it('中心不倾斜，四角打到上限', () => {
    expect(tiltFromPointer({ x: 150, y: 100, ...size, maxTilt: 6 })).toEqual({ rx: 0, ry: 0 })
    const topLeft = tiltFromPointer({ x: 0, y: 0, ...size, maxTilt: 6 })
    expect(topLeft.rx).toBe(6)
    expect(topLeft.ry).toBe(-6)
    const bottomRight = tiltFromPointer({ x: 300, y: 200, ...size, maxTilt: 6 })
    expect(bottomRight.rx).toBe(-6)
    expect(bottomRight.ry).toBe(6)
  })

  it('越界坐标被 clamp，不会超过 maxTilt', () => {
    const far = tiltFromPointer({ x: 9999, y: -9999, ...size, maxTilt: 6 })
    expect(Math.abs(far.ry)).toBeLessThanOrEqual(6)
    expect(Math.abs(far.rx)).toBeLessThanOrEqual(6)
  })

  it('maxTilt 可调；maxTiltY 可单独给', () => {
    expect(tiltFromPointer({ x: 0, y: 0, ...size, maxTilt: 3 }).ry).toBe(-3)
    const split = tiltFromPointer({ x: 0, y: 0, ...size, maxTilt: 6, maxTiltY: 8 })
    expect(split.rx).toBe(6)
    expect(split.ry).toBe(-8)
  })

  it('尺寸为 0 时返回 0，不产生 NaN', () => {
    expect(tiltFromPointer({ x: 10, y: 10, width: 0, height: 0, maxTilt: 6 })).toEqual({ rx: 0, ry: 0 })
  })

  it('指针在中线上下各半格时角度成比例（线性映射）', () => {
    // y = 50 是 200 高的 1/4 → ny = -0.5 → rx = +3
    expect(tiltFromPointer({ x: 150, y: 50, ...size, maxTilt: 6 }).rx).toBeCloseTo(3, 6)
    // x = 225 是 300 宽的 3/4 → nx = 0.5 → ry = +3
    expect(tiltFromPointer({ x: 225, y: 100, ...size, maxTilt: 6 }).ry).toBeCloseTo(3, 6)
  })
})

describe('stackLayerLayout', () => {
  it('最上层无旋转/无偏移/不缩放', () => {
    expect(stackLayerLayout(0, 3)).toMatchObject({ offsetY: 0, rotate: 0, scale: 1, zIndex: 3 })
  })

  it('3 层内旋转 ≤ ±3°、偏移 6~10px、缩放递减、z-index 递减', () => {
    const layers = [0, 1, 2].map((d) => stackLayerLayout(d, 3))
    for (const layer of layers) {
      expect(Math.abs(layer.rotate)).toBeLessThanOrEqual(3)
    }
    expect(layers[1].offsetY).toBe(8)
    expect(layers[2].offsetY).toBe(16)
    expect(layers[1].scale).toBeLessThan(1)
    expect(layers[2].scale).toBeLessThan(layers[1].scale)
    expect(layers[0].zIndex).toBeGreaterThan(layers[1].zIndex)
    expect(layers[1].zIndex).toBeGreaterThan(layers[2].zIndex)
  })

  it('相邻层旋转方向相反（±3° 交替）', () => {
    expect(stackLayerLayout(1, 3).rotate).toBe(-3)
    expect(stackLayerLayout(2, 3).rotate).toBe(3)
  })

  it('非法 depth 归零，不会出 NaN / 负 z-index', () => {
    expect(stackLayerLayout(-1, 3)).toMatchObject({ offsetY: 0, rotate: 0, scale: 1 })
    expect(stackLayerLayout(Number.NaN, 3)).toMatchObject({ offsetY: 0 })
    expect(stackLayerLayout(9, 3).zIndex).toBeGreaterThanOrEqual(1)
  })
})
