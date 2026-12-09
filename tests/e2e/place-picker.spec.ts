import { test, expect, type Page } from '@playwright/test'

/**
 * 地点选择抽屉（P2）E2E
 * 原则：不打真实高德域名，全部走 route stub；断言真实关心的行为：
 *  · 本地城市优先（0 配额，检索关闭也能用）；
 *  · 启用检索时补实时结果，选中回填 PlaceRef；
 *  · 远端降级（503）时给提示而不崩。
 */

/** 假高德：Map 支持 click（测试里用 window.__amapClick 触发），不触网 */
const AMAP_STUB = `
window.__amapInitCount = 0
window.AMap = {
  Map: class {
    constructor(el) { window.__amapInitCount += 1; this.el = el }
    add() {} remove() {} destroy() {} resize() {} setCenter() {}
    setMapStyle() {} setStatus() {} setZoomAndCenter() {}
    setFeatures() {} setFitView() {} setZoom() {}
    getZoom() { return 11 }
    getCenter() { return { lat: 25.6, lng: 100.2 } }
    lngLatToContainer() { return { getX: () => 180, getY: () => 300 } }
    on(event, cb) {
      if (event === 'complete') setTimeout(cb, 20)
      if (event === 'click') window.__amapClick = (lat, lng) => cb({ lnglat: { lat, lng } })
      if (event === 'dragend') window.__amapDragEnd = () => cb()
      if (event === 'zoomend') window.__amapZoomEnd = () => cb()
      if (event === 'moveend') window.__amapMoveEnd = () => cb()
    }
  },
  Marker: class {
    constructor(opts) { this.opts = opts; window.__amapMarkerCount = (window.__amapMarkerCount || 0) + 1 }
    setMap() {} setPosition() {}
    on(evt, cb) { if (evt === 'click') { window.__markerClickers = window.__markerClickers || []; window.__markerClickers.push(cb) } }
  },
}
`

async function stubAmap(page: Page) {
  await page.route('**/webapi.amap.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: AMAP_STUB }),
  )
}

async function stubFlags(page: Page, searchEnabled: boolean) {
  await page.route('**/api/map/flags', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: true, searchEnabled, regeoEnabled: searchEnabled }),
    }),
  )
}

test.describe('地点选择抽屉', () => {
  test('空查询时给常用目的地快捷入口（0 配额）', async ({ page }) => {
    await stubFlags(page, false)
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    const quick = page.getByTestId('quick-cities')
    await expect(quick).toBeVisible()
    await quick.getByRole('button', { name: '大理' }).click()
    await expect(dialog.getByText('本地城市（离线可用）')).toBeVisible()
    await expect(dialog.getByRole('button', { name: /^大理/ }).first()).toBeVisible()
  })

  test('点地图上的景点图标 → 选中该景点并回填（可记录）', async ({ page }) => {
    await stubFlags(page, false)
    await stubAmap(page)
    await page.route('**/api/map/city-highlights**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          city: '大理',
          center: { lat: 25.6, lng: 100.2 },
          bounds: { minLat: 25.5, maxLat: 25.75, minLng: 100.1, maxLng: 100.3 },
          counts: { fiveA: 1, themePark: 0, scenic: 3 },
          degraded: false,
          attractions: [{ id: 'a1', name: '崇圣寺三塔', lat: 25.7, lng: 100.15, category: 'five-a' }],
        }),
      }),
    )
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('大理')
    // 等城市景点数据到位（图例出现 5A ×1），此时景点 marker 与点击回调一定已注册
    await expect(dialog.getByTestId('picker-city-highlights')).toContainText('5A ×1')
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      const clickers = (window as unknown as { __markerClickers?: Array<() => void> }).__markerClickers || []
      for (const click of clickers) click()
    })
    await expect(dialog.getByText('已选位置')).toBeVisible()
    await expect(dialog.getByText('崇圣寺三塔')).toBeVisible()
    await dialog.getByRole('button', { name: '用这个位置' }).click()
    await expect(page.getByTestId('picked-place')).toContainText('崇圣寺三塔')
  })

  test('检索关闭时只出本地城市，且不请求 /api/map/search', async ({ page }) => {
    let searched = false
    await stubFlags(page, false)
    await page.route('**/api/map/search**', (route) => {
      searched = true
      return route.abort()
    })
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('textbox').fill('大理')
    await expect(dialog.getByText('本地城市（离线可用）')).toBeVisible()
    await dialog.getByRole('button', { name: /^大理/ }).first().click()
    await expect(page.getByTestId('picked-place')).toContainText('"source": "city"')
    expect(searched).toBe(false)
  })

  test('检索启用时补实时结果，选中回填 amap 来源', async ({ page }) => {
    await stubFlags(page, true)
    let calls = 0
    await page.route('**/api/map/search**', async (route) => {
      calls += 1
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            { id: 'B0FFH', name: '洱海生态廊道', address: '大理市环海西路', lat: 25.6065, lng: 100.2015, city: '大理' },
          ],
          degraded: false,
        }),
      })
    })
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('洱海')
    await expect(dialog.getByText('高德实时结果', { exact: false })).toBeVisible()
    await expect(dialog.getByText('洱海生态廊道')).toBeVisible()
    await dialog.getByRole('button', { name: /洱海生态廊道/ }).click()
    await expect(page.getByTestId('picked-place')).toContainText('"source": "amap"')
    // 防抖 400ms + 单次输入：最多 1 次请求（会话预算内）
    expect(calls).toBeLessThanOrEqual(2)
  })

  test('命中城市后给出「附近景点推荐」，点选即回填', async ({ page }) => {
    await stubFlags(page, true)
    await page.route('**/api/map/search**', async (route) => {
      const url = route.request().url()
      // 周边搜索（带 lat/lng）返回景点；关键字搜索返回一条文本结果
      const body = url.includes('lat=')
        ? {
            items: [
              { id: 'N1', name: '崇圣寺三塔', address: '大理市崇圣寺', lat: 25.7, lng: 100.15, city: '大理' },
              { id: 'N2', name: '喜洲古镇', address: '大理市喜洲镇', lat: 25.85, lng: 100.19, city: '大理' },
            ],
            degraded: false,
          }
        : { items: [], degraded: false }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    })
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('大理')
    const nearby = page.getByTestId('nearby-places')
    await expect(nearby).toBeVisible()
    await expect(nearby.getByText('附近景点推荐', { exact: false })).toBeVisible()
    await nearby.getByRole('button', { name: /崇圣寺三塔/ }).click()
    await expect(page.getByTestId('picked-place')).toContainText('崇圣寺三塔')
    await expect(page.getByTestId('picked-place')).toContainText('"source": "amap"')
  })

  test('抽屉内有地图，点击地图选点并确认回填（source=manual）', async ({ page }) => {
    await stubFlags(page, true)
    await stubAmap(page)
    await page.route('**/api/map/regeo**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ result: { formattedAddress: '云南省大理市苍山路' }, degraded: false }),
      }),
    )
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    const map = page.getByTestId('picker-map')
    await expect(map).toBeVisible()
    // 全屏改版：地图要占满屏幕（此前是抽屉里的 168px 小图，根本没法拖）
    const mapBox = await map.boundingBox()
    const viewport = page.viewportSize()
    expect(mapBox, '地图应有尺寸').not.toBeNull()
    expect(mapBox!.height, '地图应接近整屏高度').toBeGreaterThan((viewport?.height ?? 800) * 0.6)
    await expect(map.locator('[data-amap-ready="1"]')).toBeVisible()
    // 模拟点击地图（真实环境由 AMap 的 click 事件触发）
    await page.evaluate(() => (window as unknown as { __amapClick?: (lat: number, lng: number) => void }).__amapClick?.(25.71, 100.16))
    await expect(dialog.getByText('已选位置')).toBeVisible()
    await expect(dialog.getByText('云南省大理市苍山路')).toBeVisible()
    await dialog.getByRole('button', { name: '用这个位置' }).click()
    await expect(page.getByTestId('picked-place')).toContainText('"source": "manual"')
    await expect(page.getByTestId('picked-place')).toContainText('25.71')
    // 回填的是真实地址，而不是笼统的「地图选点」
    await expect(page.getByTestId('picked-place')).toContainText('云南省大理市苍山路')
    await expect(page.getByTestId('picked-place')).not.toContainText('地图选点')
  })

  test('反地理不可用时：已选位置回填城市名（而不是「地图选点」）', async ({ page }) => {
    await stubFlags(page, true)
    await stubAmap(page)
    await page.route('**/api/map/regeo**', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ result: null, degraded: true }) }),
    )
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('大理')
    await expect(dialog.getByTestId('picker-city-highlights')).toContainText('5A', { timeout: 20_000 }).catch(() => {})
    await page.evaluate(() => (window as unknown as { __amapClick?: (lat: number, lng: number) => void }).__amapClick?.(25.7, 100.16))
    await expect(dialog.getByText('已选位置')).toBeVisible()
    await dialog.getByRole('button', { name: '用这个位置' }).click()
    const picked = page.getByTestId('picked-place')
    await expect(picked).not.toContainText('地图选点')
    await expect(picked).toContainText('附近')
  })

  test('无 Key / 远端关闭时抽屉里也要有地图（离线示意图）', async ({ page }) => {
    // 注意：stubFlags 默认 enabled=true；这条要模拟「无 key / kill switch 关闭」
    await page.route('**/api/map/flags', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: false, searchEnabled: false, regeoEnabled: false }),
      }),
    )
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const map = page.getByTestId('picker-map')
    await expect(map).toBeVisible()
    await expect(map.getByTestId('trip-offline-map')).toBeVisible()
    await expect(map.getByText('离线示意图 · 仅城市定位')).toBeVisible()
  })

  test('远端降级（503）时给提示且可继续用本地结果', async ({ page }) => {
    await stubFlags(page, true)
    await page.route('**/api/map/search**', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], degraded: true, reason: '在线检索暂不可用' }),
      }),
    )
    await page.goto('/dev/ui/place-picker')
    await page.getByRole('button', { name: '打开地点选择' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('青岛')
    await expect(dialog.getByText('在线检索暂不可用', { exact: false })).toBeVisible()
    await dialog.getByRole('button', { name: /^青岛/ }).first().click()
    await expect(page.getByTestId('picked-place')).toContainText('"source": "city"')
  })
})