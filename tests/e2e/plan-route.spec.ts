import { test, expect, type Page } from '@playwright/test'

/**
 * 计划路线地图（P2）E2E
 * 原则：不触网（高德脚本 stub），断言真实行为：
 *  · 计划详情里的路线面板：有坐标的块 → 编号点位 + 连线；
 *  · 无 Key / 远端关闭 → 离线路线示意图（同样编号）；
 *  · 「地图加一处」→ 选点后进入路线（预览页验证回调链路）。
 */

const AMAP_STUB = `
window.__amapInitCount = 0
window.__amapMarkerCount = 0
window.AMap = {
  Map: class {
    constructor(el) { window.__amapInitCount += 1; this.el = el }
    add() {} remove() {} destroy() {} resize() {} setCenter() {} setCenter() {}
    setMapStyle() {} setStatus() {} setZoomAndCenter() {} setFitView() {}
    on(event, cb) { if (event === 'complete') setTimeout(cb, 20) }
  },
  Marker: class { constructor() { window.__amapMarkerCount += 1 } setMap() {} setPosition() {} on() {} },
  Polyline: class { constructor() { window.__amapPolylineCount = (window.__amapPolylineCount || 0) + 1 } setMap() {} setPath() {} },
}
`

async function stubFlags(page: Page, enabled: boolean) {
  await page.route('**/api/map/flags', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled, searchEnabled: false, regeoEnabled: false }),
    }),
  )
}

const ROUTE_STUB = {
  legs: [
    { km: 128.4, minutes: 118, path: [{ lat: 39.9, lng: 116.4 }, { lat: 39.93, lng: 116.45 }, { lat: 39.95, lng: 116.5 }] },
    { km: 42.1, minutes: 47, path: [{ lat: 39.95, lng: 116.5 }, { lat: 39.98, lng: 116.55 }, { lat: 40.0, lng: 116.6 }] },
  ],
  degraded: false,
  provider: 'amap',
}

test.describe('计划路线地图', () => {
  // 路径规划一律 stub：e2e 不触网、不消耗高德配额，且结果可断言
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/map/route', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ROUTE_STUB) }),
    )
  })

  test('有坐标的块显示编号点位与路线，可折叠', async ({ page }) => {
    await stubFlags(page, true)
    await page.route('**/webapi.amap.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: AMAP_STUB }),
    )
    await page.goto('/dev/ui/plan-route')
    const panels = page.locator('.plan-route-panel')
    // 两个路线面板 + 3D 打卡旗演示 + 城市景点演示
    await expect(panels).toHaveCount(4)
    const first = panels.first()
    await expect(first.getByText('路线地图')).toBeVisible()
    await expect(first.getByText('3 处')).toBeVisible()
    await expect(first.getByTestId('trip-route-map')).toBeVisible()
    // 编号点位/路线：stub 不渲染 custom content，改为断言 SDK 调用次数
    // （两个面板都会挂地图：3+3 个 marker、2 条路线）
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapMarkerCount?: number }).__amapMarkerCount || 0)).toBeGreaterThanOrEqual(3)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapPolylineCount?: number }).__amapPolylineCount || 0)).toBeGreaterThanOrEqual(1)
    // 相邻点距离/耗时：3 个点 → 2 段
    await expect(first.locator('.plan-route-leg')).toHaveCount(2)
    await expect(first.locator('.plan-route-leg').first()).toContainText('公里 ·')

    // 真实驾车路线（stub /api/map/route）：距离/耗时换成真实值，且拿到真实线路点
    const legsBox = first.getByTestId('plan-route-legs')
    await expect(legsBox).toHaveAttribute('data-real-route', '1', { timeout: 20_000 })
    await expect(first.locator('.plan-route-leg').first()).toContainText('128 公里')
    await expect(first.locator('.plan-route-leg').first()).toContainText('1 小时 58 分钟')

    // 折叠后地图消失、再展开回来
    await first.locator('.plan-route-toggle').click()
    await expect(first.getByTestId('trip-route-map')).toHaveCount(0)
    await first.locator('.plan-route-toggle').click()
    await expect(first.getByTestId('trip-route-map')).toBeVisible()
  })

  test('无 Key / 远端关闭时显示离线路线示意图', async ({ page }) => {
    await stubFlags(page, false)
    await page.goto('/dev/ui/plan-route')
    const panels = page.locator('.plan-route-panel')
    await expect(panels.first().getByTestId('trip-route-map')).toBeVisible()
    await expect(panels.first().getByText('离线路线示意图')).toBeVisible()
    await expect(panels.first().getByTestId('trip-offline-map')).toBeVisible()
  })

  test('3D 打卡旗：×N 次数徽章与庆祝粒子', async ({ page }) => {
    await stubFlags(page, false)
    await page.goto('/dev/ui/plan-route')
    const demo = page.locator('section[aria-label="3D 打卡旗演示"]')
    await expect(demo.getByTestId('checkin-flag')).toHaveCount(3)
    // 同一地点去过多次：旗旁挂 ×3 / ×2（SVG <text>，用 DOM 断言而不是 getByText：
    // Playwright 的文本引擎对 SVG text 节点的可见性判断不稳定，实测会误判"不可见"）
    const badges = await demo.evaluate((el) =>
      Array.from(el.querySelectorAll('text')).map((node) => node.textContent || ''),
    )
    expect(badges).toContain('×3')
    expect(badges).toContain('×2')
    await expect(demo.getByTestId('checkin-confetti')).toHaveCount(1)
  })

  test('已完成的块在地图上插旗打卡并放庆祝粒子', async ({ page }) => {
    await stubFlags(page, false)
    await page.goto('/dev/ui/plan-route')
    const first = page.locator('.plan-route-panel').first()
    await expect(first.getByText('已打卡 1')).toBeVisible()
    await expect(first.getByTestId('checkin-flag')).toHaveCount(1)
    // 庆祝粒子是一次性的：进入页面时存在，动画结束后 DOM 仍在（fill=freeze）
    await expect(first.getByTestId('checkin-confetti')).toHaveCount(1)
  })

  test('地图加一处：选点后加入路线（预览页回调）', async ({ page }) => {
    await stubFlags(page, false)
    await page.goto('/dev/ui/plan-route')
    const first = page.locator('.plan-route-panel').first()
    await first.getByRole('button', { name: /地图加一处/ }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('textbox').fill('大理')
    await expect(dialog.getByText('本地城市（离线可用）')).toBeVisible()
    await dialog.getByRole('button', { name: /^大理/ }).first().click()
    await expect(dialog).toHaveCount(0)
    await expect(first.getByText('4 处')).toBeVisible()
  })
})