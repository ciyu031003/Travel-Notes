import { describe, it, expect, vi } from 'vitest'
import { normalizePlanItemDetail, planItemTicketSummary, detailKey } from '@/lib/modules/space/plan-item-detail.types'
import { buildConvertedTravelDays, composeItineraryNotes, composeTravelDescription } from '@/lib/modules/space/space-plan.service'

/**
 * A · 计划块「交通 / 票务」明细（SpacePlanItem.detail）单测。
 *
 * 覆盖用户原话里的三件事：
 *   ① 能填高铁还是火车票 → mode 白名单（飞机/高铁/火车/自驾/混合）+ 各方式字段语义；
 *   ② 填的内容能存住 → normalize 只保留白名单字段、去空、按方式清掉无关字段；
 *   ③ 转旅行记录能带过去 → composeItineraryNotes / buildConvertedTravelDays 把票面拼进行程备注。
 *
 * 纯函数测试：mock '@/lib/db' 只是为了让 service 模块能 import（不会真的连库）。
 */
vi.mock('@/lib/db', () => ({ prisma: {} }))

describe('normalizePlanItemDetail · 票务字段归一化', () => {
  it('空值 / 非法值 → null（老计划没有 detail，行为不变）', () => {
    expect(normalizePlanItemDetail(undefined)).toBeNull()
    expect(normalizePlanItemDetail(null)).toBeNull()
    expect(normalizePlanItemDetail('')).toBeNull()
    expect(normalizePlanItemDetail('not-json')).toBeNull()
    expect(normalizePlanItemDetail([])).toBeNull()
    expect(normalizePlanItemDetail({})).toBeNull()
  })

  it('保留高铁票面字段，丢掉未知键与空串', () => {
    const detail = normalizePlanItemDetail({
      mode: 'hsr',
      carrierNo: '  G7301 ',
      fromStation: '上海虹桥',
      toStation: '杭州东',
      seat: '二等座 5车12F',
      mileageKm: 180.456,
      evil: 'x',
      route: '   ',
    })
    expect(detail).toEqual({
      mode: 'HSR',
      carrierNo: 'G7301',
      fromStation: '上海虹桥',
      toStation: '杭州东',
      seat: '二等座 5车12F',
      mileageKm: undefined,
      route: undefined,
    })
    expect(Object.keys(detail!)).not.toContain('evil')
  })

  it('自驾：路线 + 里程（保留一位小数），非法里程丢弃', () => {
    expect(normalizePlanItemDetail({ mode: 'DRIVE', route: '上海 → 莫干山', mileageKm: '392.56' })).toMatchObject({
      mode: 'DRIVE',
      route: '上海 → 莫干山',
      mileageKm: 392.6,
    })
    expect(normalizePlanItemDetail({ mode: 'DRIVE', mileageKm: -1 })?.mileageKm).toBeUndefined()
  })

  it('JSON 字符串输入（jsonStrings 适配器）也能解析', () => {
    expect(normalizePlanItemDetail(JSON.stringify({ mode: 'FLIGHT', carrierNo: 'MU5101' }))).toEqual({
      mode: 'FLIGHT',
      carrierNo: 'MU5101',
      fromStation: undefined,
      toStation: undefined,
      seat: undefined,
      route: undefined,
      mileageKm: undefined,
    })
  })

  it('切换方式后不保留上一种方式的字段（自驾 ↔ 高铁）', () => {
    // 自驾块改成高铁：里程/路线必须清掉，否则卡片上会出现「高铁 · 392 km」
    expect(normalizePlanItemDetail({ mode: 'HSR', route: '上海 → 莫干山', mileageKm: 392 })).toMatchObject({
      mode: 'HSR',
      route: undefined,
      mileageKm: undefined,
    })
    // 高铁块改成自驾：航班号/座位清掉
    expect(normalizePlanItemDetail({ mode: 'DRIVE', carrierNo: 'G1', seat: '12A' })).toMatchObject({
      mode: 'DRIVE',
      carrierNo: undefined,
      seat: undefined,
    })
  })

  it('未知交通方式不落库（不合法值丢弃，不猜）', () => {
    expect(normalizePlanItemDetail({ mode: 'ROCKET', seat: '12A' })).toMatchObject({ mode: undefined, seat: '12A' })
  })

  it('detailKey：字段顺序无关，空与 null 等价', () => {
    expect(detailKey({ mode: 'HSR', carrierNo: 'G1' })).toBe(detailKey({ carrierNo: 'G1', mode: 'HSR' }))
    expect(detailKey(null)).toBe('')
    expect(detailKey(undefined)).toBe('')
  })
})

describe('planItemTicketSummary · 票面摘要', () => {
  it('高铁：方式 + 车次 + 站名 + 座位', () => {
    expect(
      planItemTicketSummary({ mode: 'HSR', carrierNo: 'G7301', fromStation: '上海虹桥', toStation: '杭州东', seat: '二等座 5车12F' }),
    ).toBe('高铁 · G7301 · 上海虹桥 → 杭州东 · 二等座 5车12F')
  })

  it('飞机：航班号 + 机场', () => {
    expect(planItemTicketSummary({ mode: 'FLIGHT', carrierNo: 'MU5101', fromStation: '浦东机场 T2' })).toBe(
      '飞机 · MU5101 · 浦东机场 T2 出发',
    )
  })

  it('自驾：路线 + 里程', () => {
    expect(planItemTicketSummary({ mode: 'DRIVE', route: '上海 → 莫干山', mileageKm: 220 })).toBe(
      '自驾 · 上海 → 莫干山 · 约 220 km',
    )
  })

  it('没填 → 空串（卡片上不渲染空行）', () => {
    expect(planItemTicketSummary(null)).toBe('')
    expect(planItemTicketSummary({})).toBe('')
  })
})

describe('composeItineraryNotes · 转换旅行记录时带上票务', () => {
  it('交通块：票务摘要 + 票价（不是笼统的「预算」）', () => {
    const notes = composeItineraryNotes({
      kind: 'TRANSPORT',
      title: '上海 → 杭州',
      startAt: null,
      endAt: null,
      place: '上海虹桥 → 杭州东',
      costCents: 7350,
      note: null,
      detail: { mode: 'HSR', carrierNo: 'G7301', fromStation: '上海虹桥', toStation: '杭州东', seat: '二等座 5车12F' },
      sortOrder: 0,
      mediaIds: [],
    })
    expect(notes).toContain('票务：高铁 · G7301 · 上海虹桥 → 杭州东 · 二等座 5车12F')
    expect(notes).toContain('票价：¥73.5')
    expect(notes).not.toContain('预算：')
  })

  it('非交通块仍用「预算」，没有 detail 也不受影响', () => {
    const notes = composeItineraryNotes({
      kind: 'FOOD',
      title: '面线糊',
      startAt: null,
      endAt: null,
      place: '西街',
      costCents: 8800,
      note: '加醋肉',
      sortOrder: 0,
      mediaIds: [],
    })
    expect(notes).toContain('预算：¥88')
    expect(notes).not.toContain('票务：')
  })

  it('buildConvertedTravelDays：票务信息落到 ItineraryItem.notes', () => {
    const days = buildConvertedTravelDays(
      { startDate: '2026-12-18T00:00:00.000Z', endDate: '2026-12-20T00:00:00.000Z' },
      [
        {
          date: '2026-12-18',
          title: '抵达景德镇',
          theme: null,
          summary: null,
          sortOrder: 0,
          items: [
            {
              kind: 'TRANSPORT',
              title: '上海 → 景德镇',
              startAt: '2026-12-18T09:00',
              endAt: '2026-12-18T12:30',
              place: '上海虹桥 → 景德镇北',
              costCents: 12800,
              note: null,
              detail: { mode: 'HSR', carrierNo: 'G1651', fromStation: '上海虹桥', toStation: '景德镇北', seat: '二等座 3车08A' },
              sortOrder: 0,
              mediaIds: [],
            },
          ],
        },
      ],
    )
    expect(days[0].items[0]).toMatchObject({ type: 'TRANSPORT', title: '上海 → 景德镇' })
    expect(days[0].items[0].notes).toContain('票务：高铁 · G1651 · 上海虹桥 → 景德镇北 · 二等座 3车08A')
    expect(days[0].items[0].notes).toContain('票价：¥128')
  })
})

describe('composeTravelDescription · 计划级出发地 / 交通方式带到旅行', () => {
  it('备注 + 「从上海出发 · 交通方式：高铁」', () => {
    expect(composeTravelDescription('三天两晚', { departureCity: '上海', transportMode: 'HSR' })).toBe(
      '三天两晚\n\n从 上海 出发 · 交通方式：高铁',
    )
  })

  it('没有 meta 时退化成备注', () => {
    expect(composeTravelDescription('随便走走', null)).toBe('随便走走')
    expect(composeTravelDescription(null, null)).toBeNull()
  })
})
