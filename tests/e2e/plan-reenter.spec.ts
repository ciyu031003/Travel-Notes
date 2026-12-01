import { test, expect, type Page } from '@playwright/test'

/**
 * 计划「二次进入」回归（O2 §5）：空间 → 计划 → 返回 → 再进，5 轮不回归。
 *
 * 为什么单独写这条：2026-11 修过「列表→详情→返回→再进」进不去的问题
 * （/space/plans 是同一路由的 query 变化，旧实现只在 mount 时读一次地址栏）。
 * 本轮的拖拽/滑动手势都挂在详情页的 DOM 上，任何「卸载不干净 / 事件监听泄漏 /
 * 地址栏状态缓存」都可能让同一个 bug 换个形态回来。所以用真实浏览器跑 5 轮：
 *   ① 空间列表 → 空间详情（/space/…）
 *   ② 空间详情里点计划卡片 → 计划详情（?plan=）
 *   ③ 返回 → 空间详情；再点同一张卡片 → 详情（第二次进入必须还是同一条计划）
 *   ④ 计划列表（?slug=）→ 详情 → 返回 → 列表 → 换一条计划 → 详情 → 返回
 *      —— 这一段覆盖 use-plan-location 的修复点：同 pathname 的 query 变化
 * 每轮断言：URL 与页面内容一致、无横向溢出、无应用级 console error。
 */
const ROUNDS = 5

interface SpaceLite {
  id: number
  slug: string
  name: string
}
interface PlanLite {
  id: number
  title: string
  destination: string | null
}

async function pickFixture(page: Page): Promise<{ space: SpaceLite; plans: PlanLite[] }> {
  const spacesRes = await page.request.get('/api/spaces')
  expect(spacesRes.ok(), 'GET /api/spaces').toBeTruthy()
  const spacesJson = (await spacesRes.json()) as { spaces?: SpaceLite[] }
  const spaces = spacesJson.spaces ?? []
  for (const space of spaces) {
    const plansRes = await page.request.get('/api/spaces/' + space.id + '/plans')
    if (!plansRes.ok()) continue
    const plansJson = (await plansRes.json()) as { plans?: PlanLite[] }
    const all = plansJson.plans ?? []
    // 只取「有日程（days 非空）」的计划：没有日程的旧计划详情页没有天切换器，
    // 不适合作为「再进以后还能操作」的回归对象。
    const withDays: PlanLite[] = []
    for (const plan of all) {
      const detailRes = await page.request.get('/api/spaces/' + space.id + '/plans/' + plan.id)
      if (!detailRes.ok()) continue
      const detail = (await detailRes.json()) as { days?: unknown[] }
      if (Array.isArray(detail.days) && detail.days.length > 0) withDays.push(plan)
      if (withDays.length >= 2) break
    }
    if (withDays.length >= 2) return { space, plans: withDays }
  }
  throw new Error('这套数据里没有「至少 2 条计划」的空间，无法做二次进入回归')
}

function appErrorsOf(errors: string[]): string[] {
  // 本地 dev 的实时协同 WS（ws://localhost:1234）被 CSP connect-src 拦截是**环境基线**
  // （生产用 wss 域名；本轮不重启/不新增实时服务）。只过滤这一条，其余 console error 一律算失败。
  return errors.filter(
    (text) =>
      !/Content-Security-Policy/i.test(text) &&
      !/WebSocket connection/i.test(text) &&
      !/ws:\/\/localhost:1234/i.test(text),
  )
}

test.describe('计划二次进入回归（5 轮）', () => {
  test('空间 → 计划 → 返回 → 再进，5 轮都能正确进入/返回', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    page.on('pageerror', (error) => errors.push('pageerror: ' + error.message))

    const { space, plans } = await pickFixture(page)
    const planA = plans[0]
    const planB = plans[1]
    const listUrl = '/space/plans?slug=' + encodeURIComponent(space.slug)
    const hero = page.locator('.plan-hero')
    const dayTabs = page.locator('.plan-day-tab')
    // 按 id 定位卡片，不依赖列表顺序（列表按创建时间排，测试不该假设顺序）
    const cardA = page.locator('a[href*="plan=' + planA.id + '"]')
    const cardB = page.locator('a[href*="plan=' + planB.id + '"]')

    for (let round = 1; round <= ROUNDS; round += 1) {
      // ── ① 空间列表 → 空间详情 ───────────────────────────────────────────
      await page.goto('/space', { waitUntil: 'domcontentloaded' })
      const spaceLink = page.locator('a[href*="/space/' + space.slug + '"], a[href*="slug=' + space.slug + '"]').first()
      await expect(spaceLink, '空间列表里应有目标空间').toBeVisible()
      await spaceLink.click()
      await expect(page).toHaveURL(/\/space\/(?!plans|detail)/)

      // ── ② 空间详情 → 计划详情（第一次进入）─────────────────────────────
      await expect(cardA, '空间详情里应有目标计划卡片').toBeVisible()
      await cardA.click()
      await expect(hero).toBeVisible()
      await expect(dayTabs.first()).toBeVisible()
      await expect(page).toHaveURL(new RegExp('plan=' + planA.id))
      await expect(hero.locator('.plan-hero-title')).toHaveText(planA.destination || planA.title)

      // ── ③ 返回 → 空间详情 → 再进同一条计划 ─────────────────────────────
      await page.getByRole('button', { name: '返回' }).first().click()
      await expect(cardA, '返回后应回到空间详情').toBeVisible()
      await expect(hero).toHaveCount(0)
      await cardA.click()
      await expect(hero).toBeVisible()
      await expect(page).toHaveURL(new RegExp('plan=' + planA.id))
      await expect(hero.locator('.plan-hero-title')).toHaveText(planA.destination || planA.title)

      // ── ④ 计划列表 ↔ 详情（use-plan-location 的同一路由 query 变化）─────
      await page.goto(listUrl, { waitUntil: 'domcontentloaded' })
      await expect(cardA, '计划列表应渲染出卡片').toBeVisible()
      await cardA.click()
      await expect(hero).toBeVisible()
      await expect(page).toHaveURL(new RegExp('plan=' + planA.id))
      await page.getByRole('button', { name: '返回' }).first().click()
      await expect(cardA, '从详情返回列表').toBeVisible()
      await expect(page).not.toHaveURL(/plan=\d+/)
      await cardB.click()
      await expect(hero).toBeVisible()
      await expect(page).toHaveURL(new RegExp('plan=' + planB.id))
      await expect(hero.locator('.plan-hero-title')).toHaveText(planB.destination || planB.title)
      await page.getByRole('button', { name: '返回' }).first().click()
      await expect(cardA).toBeVisible()
      await expect(page).not.toHaveURL(/plan=\d+/)

      // 无横向溢出（390 宽）
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, '第 ' + round + ' 轮横向溢出 px').toBeLessThanOrEqual(0)
    }

    const appErrors = appErrorsOf(errors)
    expect(appErrors, appErrors.join('\n')).toHaveLength(0)
  })
})
