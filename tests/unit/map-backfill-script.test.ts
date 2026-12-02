import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { loadCitiesGcj, matchCityByText } = require('../../scripts/backfill-travel-coords.cjs') as {
  loadCitiesGcj: () => Array<{ id: string; name: string; lat: number; lng: number }>
  matchCityByText: (text: string, cities: Array<{ id: string; name: string; lat: number; lng: number }>) =>
    | { id: string; name: string; lat: number; lng: number }
    | null
}

/**
 * 回填脚本单测（P1.5）：
 *  · 城市表来自构建期产物 data/cities-gcj.v1.json（GCJ-02 预转换），脚本不再自己转换；
 *  · 匹配规则与 data/cities.ts 的 findCityByName 保持一致。
 */
describe('backfill loadCitiesGcj', () => {
  it('读取预转换城市表：数量合理、坐标已是 GCJ-02（与 WGS 城市表有偏移）', () => {
    const cities = loadCitiesGcj()
    expect(cities.length).toBeGreaterThan(300)
    const dali = cities.find((city) => city.name === '大理')
    expect(dali).toBeTruthy()
    // data/cities.ts 的 WGS 值：25.5927 / 100.233；GCJ 预转换后应明显不同（约 0.003/0.001）
    expect(Math.abs((dali?.lat || 0) - 25.5927)).toBeGreaterThan(0.001)
    expect(Math.abs((dali?.lng || 0) - 100.233)).toBeGreaterThan(0.0005)
  })
})

describe('backfill matchCityByText', () => {
  const cities = [
    { id: 'dali', name: '大理', lat: 25.58967, lng: 100.2341 },
    { id: 'nanjing', name: '南京', lat: 32.05822, lng: 118.80208 },
    { id: 'xiamen', name: '厦门', lat: 24.4789, lng: 118.0868 },
  ]

  it('精确 / 前缀+行政后缀 / 后缀 / 包含 四种规则', () => {
    expect(matchCityByText('大理', cities)?.name).toBe('大理')
    expect(matchCityByText('南京市玄武区', cities)?.name).toBe('南京')
    expect(matchCityByText('福建 · 厦门', cities)?.name).toBe('厦门')
    expect(matchCityByText('鼓浪屿厦门', cities)?.name).toBe('厦门')
  })

  it('未命中返回 null（回填时保持 NULL 坐标）', () => {
    expect(matchCityByText('青海湖', cities)).toBeNull()
    expect(matchCityByText('', cities)).toBeNull()
    expect(matchCityByText('不存在的火星基地', cities)).toBeNull()
  })
})
