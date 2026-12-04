import { test, expect, type Page } from '@playwright/test'

/**
 * 城市景点地图 E2E
 * ---------------------------------------------------------------------------
 *  · 选城 → 地图自动对准该城市 + 著名景点 3D 图标（5A 数字徽章 / 游乐园过山车）；
 *  · 高德 JS 与 /api/map/city-highlights 全部 stub（测试不触网）；
 *  · 降级：接口不可用时给出人话提示，离线图仍显示城市范围。
 */

const AMAP_STUB = `
window.__amapInitCount = 0
window.__amapMarkerCount = 0
window.__markerClickers = []
window.AMap = {
  Map: class {
    constructor(el) { window.__amapInitCount += 1; this.el = el }
    add() {} remove() {} destroy() {} resize() {} setCenter() {} setMapStyle() {} setStatus() {} setZoomAndCenter() {} setFitView() {}
    on(event, cb) { if (event === 'complete') setTimeout(cb, 20) }
  },
  Marker: class {
    constructor(opts) { window.__amapMarkerCount += 1; this.opts = opts; this.handlers = {} }
    setMap() {} setPosition() {}
    on(evt, cb) {
      this.handlers[evt] = cb
      if (evt === 'click') window.__markerClickers.push(cb)
    }
  },
  Polyline: class { constructor() {} setMap() {} setPath() {} },
}
`

const PAYLOAD = {
  city: '北京',
  center: { lat: 39.904179, lng: 116.407387 },
  counts: { fiveA: 3, themePark: 2, scenic: 18 },
  degraded: false,
  provider: 'amap',
  attractions: [
    { id: 'b1', name: '故宫博物院', lat: 39.9163, lng: 116.3972, category: 'five-a' },
    { id: 'b2', name: '天坛公园', lat: 39.8822, lng: 116.4066, category: 'five-a' },
    { id: 'b3', name: '颐和园', lat: 39.9999, lng: 116.2755, category: 'five-a' },
    { id: 'b4', name: '北京欢乐谷', lat: 39.8673, lng: 116.4969, category: 'theme-park' },
    { id: 'b5', name: '石景山游乐园', lat: 39.9129, lng: 116.2237, category: 'theme-park' },
    { id: 'b6', name: '天安门广场', lat: 39.9055, lng: 116.3976, category: 'scenic' },
  ],
}

async function stubNetwork(page: Page, options: { enabled: boolean; degraded?: boolean }) {
  await page.route('**/webapi.amap.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: AMAP_STUB }),
  )
  await page.route('**/api/map/flags', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: options.enabled, searchEnabled: false, regeoEnabled: false }),
    }),
  )
  if (options.degraded) {
    await page.route('**/api/map/city-highlights**', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ city: '北京', center: null, attractions: [], counts: { fiveA: 0, themePark: 0, scenic: 0 }, degraded: true, reason: '未启用' }),
      }),
    )
    return
  }
  await page.route('**/api/map/city-highlights**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOAD) }),
  )
}

test.describe('城市景点地图', () => {
  test('选城后显示 3D 景点图标：5A 数字徽章 + 游乐园过山车 + 图例数量', async ({ page }) => {
    await stubNetwork(page, { enabled: true })
    await page.goto('/dev/ui/plan-route')
    const section = page.locator('section[aria-label="城市景点演示"]')
    await expect(section.getByTestId('city-highlights-map')).toBeVisible()
    const legend = section.getByTestId('city-highlights-legend')
    await expect(legend).toContainText('5A ×3')
    await expect(legend).toContainText('游乐园 ×2')
    await expect(legend).toContainText('景点 ×18')
    // 地图上：3 个 5A 合成一个带数字的徽章 + 2 个游乐园 + 1 个普通景点 = 4 个 marker
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapMarkerCount?: number }).__amapMarkerCount || 0)).toBeGreaterThanOrEqual(4)
  })

  test('离线降级时：3D 图标以环形悬浮层展示（5A 数字徽章仍可读）', async ({ page }) => {
    await stubNetwork(page, { enabled: false })
    await page.goto('/dev/ui/plan-route')
    const section = page.locator('section[aria-label="城市景点演示"]')
    await expect(section.getByTestId('trip-offline-map')).toBeVisible()
    const ring = section.getByTestId('offline-attraction-ring')
    await expect(ring).toBeVisible()
    // 3 个 5A 合成一枚徽章，数字 3 由 React 直接渲染（SVG text）
    const badges = await ring.evaluate((el) => Array.from(el.querySelectorAll('text')).map((n) => n.textContent || ''))
    expect(badges).toContain('3')
    expect(badges).toContain('5A')
  })

  test('景点接口不可用时给出提示，并退回离线示意图', async ({ page }) => {
    await stubNetwork(page, { enabled: false, degraded: true })
    await page.goto('/dev/ui/plan-route')
    const section = page.locator('section[aria-label="城市景点演示"]')
    await expect(section.getByTestId('city-highlights-map')).toBeVisible()
    await expect(section.getByText(/暂时拿不到这座城市的景点数据/)).toBeVisible()
    await expect(section.getByTestId('trip-offline-map')).toBeVisible()
  })
})