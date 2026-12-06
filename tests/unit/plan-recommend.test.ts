import { describe, expect, it } from 'vitest'
import {
  buildImportSpots,
  formatPlanItemTime,
  groupImportByDay,
  importDateRange,
  isImportablePoint,
  mapPlanRecommendRows,
  mapRecommendRows,
  isPlaceholderPlanItem,
  planItemKindOf,
  previewDays,
  RECOMMEND_HOT_THRESHOLD,
  RECOMMEND_WEIGHTS,
  scoreRecommendedPlan,
  isHotRecommendedPlan,
  type RecommendRow,
} from '@/lib/modules/space/plan-recommend'

const row = (over: Partial<RecommendRow> = {}): RecommendRow => ({
  id: 1,
  slug: 'yun-nan-3-tian',
  title: '云南 3 天',
  location: '云南 · 大理',
  owner: { username: 'alice', nickname: '小 A' },
  days: [
    { sortOrder: 0, itineraryItems: [{ title: '洱海骑行', type: 'SPOT', location: { name: '洱海', latitude: 25.7, longitude: 100.2 } }] },
    { sortOrder: 1, itineraryItems: [{ title: '大理古城', type: 'SPOT', location: { name: '大理古城', latitude: 25.6, longitude: 100.16 } }] },
  ],
  ...over,
})

describe('mapRecommendRows', () => {
  it('映射行程项、作者名、天数与地点数', () => {
    const [plan] = mapRecommendRows([row()], { keyword: '大理', days: 3 })
    expect(plan.travelId).toBe(1)
    expect(plan.authorName).toBe('小 A')
    expect(plan.days).toBe(2)
    expect(plan.itemCount).toBe(2)
    expect(plan.items[0]).toEqual({ dayIndex: 0, title: '洱海骑行', type: 'SPOT', place: '洱海', lat: 25.7, lng: 100.2 })
  })

  it('无坐标时用城市中心兜底；空行程直接丢弃', () => {
    const withFallback = mapRecommendRows(
      [row({ days: [{ sortOrder: 0, itineraryItems: [{ title: '古城漫步', location: null }] }] })],
      { fallbackCenter: { lat: 25.6, lng: 100.2 } },
    )
    expect(withFallback[0].items[0]).toMatchObject({ title: '古城漫步', lat: 25.6, lng: 100.2 })

    const empty = mapRecommendRows([row({ days: [] })])
    expect(empty).toEqual([])
  })

  it('排序：地点名命中 > 天数接近 > 地点数', () => {
    const closer = mapRecommendRows([row({ id: 1, title: 'A', days: [row().days[0], row().days[1], row().days[0]] })], { days: 3 })[0]
    const farther = mapRecommendRows([row({ id: 2, title: 'B', days: [row().days[0]] })], { days: 3 })[0]
    expect(closer.score).toBeGreaterThan(farther.score)
  })

  it('limit 生效', () => {
    const rows = [row({ id: 1 }), row({ id: 2 }), row({ id: 3 }), row({ id: 4 })]
    expect(mapRecommendRows(rows, { limit: 2 })).toHaveLength(2)
  })
})

describe('buildImportSpots', () => {
  it('按名字+坐标去重、跳过无坐标项、最多 12 处', () => {
    const spots = buildImportSpots({
      items: [
        { dayIndex: 0, title: '洱海', type: 'SPOT', place: '洱海', lat: 25.7, lng: 100.2 },
        { dayIndex: 0, title: '洱海', type: 'SPOT', place: '洱海', lat: 25.7, lng: 100.2 },
        { dayIndex: 1, title: '只有文本没有坐标', type: 'SPOT' },
      ],
    })
    expect(spots).toEqual([{ name: '洱海', lat: 25.7, lng: 100.2 }])
  })
})

describe('importDateRange', () => {
  it('按天数生成从今天起的区间', () => {
    const range = importDateRange(3, new Date(2026, 11, 5))
    expect(range).toEqual({ startDate: '2026-12-05', endDate: '2026-12-07' })
  })
})
describe('公开计划来源（mapPlanRecommendRows）', () => {
  it('映射计划天与块，source=plan，保留坐标与块类型', () => {
    const [plan] = mapPlanRecommendRows(
      [
        {
          id: 77,
          title: '大理慢计划',
          destination: '云南 · 大理',
          createdBy: 'bob',
          days: [
            { sortOrder: 0, items: [{ title: '古城早餐', kind: 'FOOD', place: '人民路', lat: 25.6032, lng: 100.2671 }] },
            { sortOrder: 1, items: [{ title: '洱海骑行', kind: 'SPOT', place: '洱海', lat: 25.7489, lng: 100.1782 }] },
          ],
        },
      ],
      { keyword: '大理', days: 2 },
    )
    expect(plan.source).toBe('plan')
    expect(plan.sourceId).toBe(77)
    expect(plan.authorName).toBe('bob')
    expect(plan.items.map((item) => item.type)).toEqual(['FOOD', 'SPOT'])
    expect(plan.items[1]).toMatchObject({ dayIndex: 1, title: '洱海骑行', lat: 25.7489, lng: 100.1782 })
  })

  it('空计划丢弃；缺坐标的块保留但无坐标', () => {
    expect(mapPlanRecommendRows([{ id: 1, title: 'x', destination: '大理', days: [] }])).toEqual([])
    const [plan] = mapPlanRecommendRows([
      { id: 2, title: 'y', destination: '大理', days: [{ sortOrder: 0, items: [{ title: '只有文字' }] }] },
    ])
    expect(plan.items[0].lat).toBeUndefined()
  })
})

describe('groupImportByDay', () => {
  it('按天分组、跳过无坐标项、同坐标去重', () => {
    const groups = groupImportByDay({
      items: [
        { dayIndex: 0, title: 'A', place: 'A', type: 'SPOT', lat: 1, lng: 2 },
        { dayIndex: 0, title: 'A', place: 'A', type: 'SPOT', lat: 1, lng: 2 },
        { dayIndex: 1, title: 'B', place: 'B', type: 'FOOD', lat: 3, lng: 4 },
        { dayIndex: 1, title: 'C', type: 'SPOT' },
      ],
    })
    expect(groups).toEqual([
      { dayIndex: 0, items: [{ name: 'A', lat: 1, lng: 2, kind: 'SPOT' }] },
      { dayIndex: 1, items: [{ name: 'B', lat: 3, lng: 4, kind: 'FOOD' }] },
    ])
  })
})

describe('planItemKindOf', () => {
  it('已知类型映射，未知按 SPOT', () => {
    expect(planItemKindOf('FOOD')).toBe('FOOD')
    expect(planItemKindOf('transport')).toBe('TRANSPORT')
    expect(planItemKindOf('SOMETHING')).toBe('SPOT')
    expect(planItemKindOf(null)).toBe('SPOT')
  })
})
describe('isPlaceholderPlanItem', () => {
  it('引擎骨架占位块识别（不导入）', () => {
    expect(isPlaceholderPlanItem({ title: '待定出发地 → 云南 大理' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '云南 · 大理（酒店位置）' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '云南 · 大理（本地菜…）' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '云南 · 大理', place: '云南 · 大理（具体待定）' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '退房（行李可寄存前台）', place: '云南 · 大理（酒店）' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '入住 大理 酒店', place: '云南 · 大理（酒店）' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '找一家本地菜', place: '云南 · 大理（本地菜）' })).toBe(true)
    expect(isPlaceholderPlanItem({ title: '古城早餐', place: '人民路' })).toBe(false)
  })

  it('真实地点保留（哪怕名字带括号）', () => {
    expect(isPlaceholderPlanItem({ title: '大理古城（南门）', place: '大理古城（南门）' })).toBe(false)
    expect(isPlaceholderPlanItem({ title: '洱海骑行', place: '洱海生态廊道' })).toBe(false)
    expect(isPlaceholderPlanItem({ title: '人民路小吃' })).toBe(false)
  })
})

describe('mapPlanRecommendRows 过滤占位块', () => {
  it('占位块不进推荐，真实块保留', () => {
    const [plan] = mapPlanRecommendRows([
      {
        id: 9,
        title: '大理计划',
        destination: '大理',
        days: [
          {
            sortOrder: 0,
            items: [
              { title: '待定出发地 → 云南 大理', place: '云南 · 大理（具体待定）', lat: 25.6, lng: 100.2 },
              { title: '大理古城', place: '大理古城', lat: 25.6065, lng: 100.2676 },
            ],
          },
        ],
      },
    ])
    expect(plan.items).toHaveLength(1)
    expect(plan.items[0].title).toBe('大理古城')
  })
})
describe('导入时间轴（保留原时间，落到目标天的同一时刻）', () => {
  it('计划来源带 startAt/endAt，groupImportByDay 一并带出', () => {
    const [plan] = mapPlanRecommendRows([
      {
        id: 1,
        title: '带时间的计划',
        destination: '大理',
        days: [
          {
            sortOrder: 0,
            items: [
              {
                title: '古城早餐',
                place: '人民路',
                lat: 25.6,
                lng: 100.2,
                startAt: '2026-12-20T09:30:00.000Z',
                endAt: '2026-12-20T10:10:00.000Z',
              },
            ],
          },
        ],
      },
    ])
    expect(plan.items[0].startAt).toBe('2026-12-20T09:30:00.000Z')
    const [group] = groupImportByDay(plan)
    expect(group.items[0]).toMatchObject({ name: '人民路', startAt: '2026-12-20T09:30:00.000Z' })
  })

  it('旅行来源 startTime/endTime 同样带出（墙上时间按 UTC 取）', () => {
    const [plan] = mapRecommendRows([
      {
        id: 2,
        slug: 'x',
        title: '旅行',
        location: '大理',
        days: [
          {
            sortOrder: 0,
            itineraryItems: [
              { title: '洱海骑行', type: 'SPOT', startTime: '2026-11-02T08:15:00.000Z', location: { name: '洱海', latitude: 25.7, longitude: 100.2 } },
            ],
          },
        ],
      },
    ])
    expect(plan.items[0].startAt).toBe('2026-11-02T08:15:00.000Z')
  })

  it('formatPlanItemTime / previewDays', () => {
    expect(formatPlanItemTime('2026-12-20T09:30:00.000Z')).toBe('09:30')
    expect(formatPlanItemTime(undefined)).toBe('')
    expect(formatPlanItemTime('oops')).toBe('')
    const days = previewDays({
      items: [
        { dayIndex: 0, title: '古城早餐', type: 'FOOD', startAt: '2026-12-20T09:30:00.000Z' },
        { dayIndex: 0, title: '人民路', type: 'SPOT', place: '人民路' },
        { dayIndex: 1, title: '洱海骑行', type: 'SPOT', place: '洱海', startAt: '2026-12-21T08:00:00.000Z' },
        { dayIndex: 1, title: '退房（行李可寄存前台）', type: 'HOTEL', place: '云南 · 大理（酒店）' },
      ],
    })
    expect(days).toHaveLength(2)
    expect(days[0].items[0]).toEqual({ time: '09:30', title: '古城早餐' })
    expect(days[1].items[0].time).toBe('08:00')
  })
})
describe('导入时拦截异常坐标（>500km 不入标记）', () => {
  const anchor = { lat: 25.6065, lng: 100.2676 } // 大理
  it('isImportablePoint：同城保留、跨省/0,0 丢弃、无 anchor 时全部保留', () => {
    expect(isImportablePoint({ lat: 25.8496, lng: 100.1265 }, anchor)).toBe(true)
    expect(isImportablePoint({ lat: 45.8038, lng: 126.535 }, anchor)).toBe(false)
    expect(isImportablePoint({ lat: 0, lng: 0 }, anchor)).toBe(false)
    expect(isImportablePoint({ lat: 0, lng: 0 }, null)).toBe(true)
  })

  it('buildImportSpots / groupImportByDay 都按 anchor 过滤', () => {
    const plan = {
      items: [
        { dayIndex: 0, title: '大理古城', type: 'SPOT', lat: 25.6065, lng: 100.2676 },
        { dayIndex: 0, title: '洱海', type: 'SPOT', lat: 25.7489, lng: 100.1782 },
        { dayIndex: 1, title: '异常点', type: 'SPOT', lat: 45.8, lng: 126.5 },
      ],
    }
    expect(buildImportSpots(plan, { anchor })).toHaveLength(2)
    const groups = groupImportByDay(plan, { anchor })
    expect(groups).toHaveLength(1)
    expect(groups[0].items.map((item) => item.name)).toEqual(['大理古城', '洱海'])
  })
})

describe('被导入次数（importedCount）', () => {
  it('计划来源透出 importedCount，旅行来源为 0/undefined', () => {
    const [plan] = mapPlanRecommendRows([
      { id: 5, title: '公开计划', destination: '大理', importedCount: 7, days: [{ sortOrder: 0, items: [{ title: '古城', place: '古城', lat: 25.6, lng: 100.2 }] }] },
    ])
    expect(plan.importedCount).toBe(7)
    const [travel] = mapRecommendRows([
      { id: 6, slug: 'x', title: '旅行', location: '大理', days: [{ sortOrder: 0, itineraryItems: [{ title: '古城', location: { name: '古城', latitude: 25.6, longitude: 100.2 } }] }] },
    ])
    expect(travel.importedCount).toBe(0)
  })
})
describe('旅行来源的被导入次数', () => {
  it('公开旅行的 importedCount 透出（旅行圈行程也能统计被导入）', () => {
    const [travel] = mapRecommendRows([
      {
        id: 1,
        slug: 'dali',
        title: '大理的风与海',
        location: '大理',
        importedCount: 5,
        days: [{ sortOrder: 0, itineraryItems: [{ title: '古城', location: { name: '古城', latitude: 25.6, longitude: 100.2 } }] }],
      },
    ])
    expect(travel.importedCount).toBe(5)
  })
})
describe('推荐排序权重', () => {
  it('目的地命中优先于热度：冷门同城行程仍排在有热度的异地行程前面', () => {
    const local = scoreRecommendedPlan({ keywordHit: true, daysDelta: 0, itemCount: 4, importedCount: 0 })
    const remote = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 8, importedCount: 8 })
    expect(local).toBeGreaterThan(remote)
  })

  it('天数一致加分、差一天扣分，且热度封顶', () => {
    const exact = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 5 })
    const off = scoreRecommendedPlan({ keywordHit: false, daysDelta: 1, itemCount: 5 })
    expect(exact - off).toBe(RECOMMEND_WEIGHTS.daysExact + RECOMMEND_WEIGHTS.daysDeltaPenalty)
    const hot9 = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 0, importedCount: 9 })
    const hot100 = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 0, importedCount: 100 })
    expect(hot100).toBe(hot9)
    expect(hot100 - scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 0 })).toBe(RECOMMEND_WEIGHTS.popularityCap)
  })

  it('热门阈值', () => {
    expect(isHotRecommendedPlan({ importedCount: RECOMMEND_HOT_THRESHOLD - 1 })).toBe(false)
    expect(isHotRecommendedPlan({ importedCount: RECOMMEND_HOT_THRESHOLD })).toBe(true)
    expect(isHotRecommendedPlan({})).toBe(false)
  })

  it('mapPlanRecommendRows 排序：同目的地时热度高的在前', () => {
    const rows = [
      { id: 1, title: '冷门', destination: '大理', importedCount: 0, days: [{ sortOrder: 0, items: [{ title: 'A', place: 'A', lat: 25.6, lng: 100.2 }] }] },
      { id: 2, title: '热门', destination: '大理', importedCount: 8, days: [{ sortOrder: 0, items: [{ title: 'B', place: 'B', lat: 25.6, lng: 100.2 }] }] },
    ]
    const result = mapPlanRecommendRows(rows, { keyword: '大理', limit: 2 })
    expect(result[0].title).toBe('热门')
  })
})
describe('预算接近度加权', () => {
  it('用户预算与行程预算接近时加分，差距大时不加分', () => {
    const near = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 5, userBudget: 3000, planBudget: 3200 })
    const far = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 5, userBudget: 3000, planBudget: 9000 })
    const none = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 5 })
    expect(near).toBeGreaterThan(far)
    expect(far).toBe(none)
    expect(near - none).toBeLessThanOrEqual(RECOMMEND_WEIGHTS.budgetCloseness)
  })

  it('只有一边有预算时不计预算分', () => {
    const onlyUser = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 5, userBudget: 3000 })
    const base = scoreRecommendedPlan({ keywordHit: false, daysDelta: 0, itemCount: 5 })
    expect(onlyUser).toBe(base)
  })

  it('mapPlanRecommendRows：预算接近的行程排前，并透出 budget', () => {
    const rows = [
      { id: 1, title: '贵行程', destination: '大理', budget: 12000, days: [{ sortOrder: 0, items: [{ title: 'A', place: 'A', lat: 25.6, lng: 100.2 }] }] },
      { id: 2, title: '合适行程', destination: '大理', budget: 3100, days: [{ sortOrder: 0, items: [{ title: 'B', place: 'B', lat: 25.6, lng: 100.2 }] }] },
    ]
    const result = mapPlanRecommendRows(rows, { keyword: '大理', limit: 2, userBudget: 3000 })
    expect(result[0].title).toBe('合适行程')
    expect(result[0].budget).toBe(3100)
  })
})
