import { describe, it, expect } from 'vitest'
import { buildPlanIcs, escapeIcs } from '@/lib/modules/trips/ics'

describe('计划导出 ICS', () => {
  it('每天一个全天事件，日期与行程描述正确', () => {
    const ics = buildPlanIcs(
      {
        id: 12,
        title: '大理 3 天',
        startDate: '2026-12-20',
        endDate: '2026-12-22',
        days: [
          { id: 1, date: '2026-12-20', title: '古城', summary: '抵达', items: [{ title: '入住', place: '大理古城', startAt: '15:00' }] },
          { id: 2, date: '2026-12-21', title: '洱海', items: [] },
        ],
      },
      new Date('2026-12-09T00:00:00Z'),
    )
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('DTSTART;VALUE=DATE:20261220')
    expect(ics).toContain('DTEND;VALUE=DATE:20261221')
    expect(ics).toContain('SUMMARY:大理 3 天 · 古城')
    expect(ics).toContain('DESCRIPTION:抵达\\n15:00 入住 · 大理古城')
    expect(ics).toContain('UID:plan-12-day-1@travel-notes')
    expect(ics.endsWith('\r\n')).toBe(true)
  })

  it('转义逗号/分号/换行/反斜杠', () => {
    expect(escapeIcs('a,b;c\nd\\e')).toBe('a\\,b\\;c\\nd\\\\e')
  })

  it('没有天时返回合法空日历', () => {
    const ics = buildPlanIcs({ id: 1, title: '空', days: [] })
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).not.toContain('BEGIN:VEVENT')
  })
})
