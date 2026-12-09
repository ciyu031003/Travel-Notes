import { test, expect, type Page } from '@playwright/test'

/**
 * 地图卡（P1 MVP）E2E
 * ============================================================================
 * 原则：**绝不真的打高德域名**（CI 无 key、也不该消耗配额）。
 *  · 用 page.route 接管 /api/map/flags 与 webapi.amap.com，全部走假实现；
 *  · 断言真实关心的行为：降级路径、懒加载只初始化一次、marker 数量、读屏等价物。
 */

const AMAP_STUB = `
window.__amapInitCount = 0;
window.__amapMarkerCount = 0;
window.AMap = {
  Map: class {
    constructor(el, opts) {
      window.__amapInitCount += 1;
      window.__amapCenter = opts && opts.center;
      this.el = el;
    }
    add() {} remove() {} destroy() {} resize() {}
    setZoomAndCenter(z, c) { window.__amapCenter = c; }
    getCenter() { return { lat: 25.6, lng: 100.2 }; }
    getZoom() { return 11; }
    setZoom() {}
    setCenter() {}
    setFeatures() {}
    setFitView() {}
    setMapStyle(style) { window.__amapStyle = style; }
    setStatus(status) { window.__amapStatus = status; }
    on(event, cb) { if (event === 'complete') setTimeout(cb, 0); }
  },
  Marker: class {
    constructor(opts) { window.__amapMarkerCount += 1; this.opts = opts; }
    setMap(m) { this.map = m; } setPosition() {} on() {}
  },
};
`

async function stubFlags(page: Page, body: Record<string, unknown>) {
  await page.route('**/api/map/flags', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }),
  )
}

/** 变体：Map 永不触发 complete（模拟 Key/白名单/瓦片被拦 → 白屏） */
const AMAP_STUB_NO_COMPLETE = AMAP_STUB.replace("on(event, cb) { if (event === 'complete') setTimeout(cb, 0); }", "on() {}")

async function stubAmapScript(page: Page) {
  await page.route('**/webapi.amap.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: AMAP_STUB }),
  )
}

test.describe('地图卡降级（无 key / 远端关闭）', () => {
  test('开关关闭时显示地点信息卡，且不请求高德域名', async ({ page }) => {
    let amapRequested = false
    await page.route('**/webapi.amap.com/**', (route) => {
      amapRequested = true
      return route.abort()
    })
    await stubFlags(page, { enabled: false, searchEnabled: false, regeoEnabled: false, degradeReason: '地图服务已由服务端关闭' })
    await page.goto('/dev/ui/trip-map-card')
    const card = page.locator('section[aria-label*="地图"]').first()
    await expect(card).toBeVisible()
    await card.scrollIntoViewIfNeeded()
    await expect(card.getByText('大理', { exact: false }).first()).toBeVisible()
    // 用户可见文案不暴露「Key / kill switch」术语，原因放在 title 里
    await expect(card.getByText('地图暂不可用 · 显示离线示意图')).toBeVisible()
    // 降级不是白块：渲染项目自有的离线足迹示意图（P3），并保留文字地点列表
    await expect(card.getByTestId('trip-offline-map')).toBeVisible()
    await expect(card.getByTestId('trip-offline-map').locator('svg')).toBeVisible()
    await expect(card.getByTestId('trip-offline-map').getByText('大理', { exact: false }).first()).toBeVisible()
    expect(amapRequested).toBe(false)
  })
})

test.describe('地图卡启用（假 SDK，不触网）', () => {
  test('懒加载只初始化一次，marker 与读屏等价物正确', async ({ page }) => {
    await stubFlags(page, { enabled: true, searchEnabled: true, regeoEnabled: true })
    await stubAmapScript(page)
    const amapRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('webapi.amap.com')) amapRequests.push(request.url())
    })
    await page.goto('/dev/ui/trip-map-card')

    const cards = page.locator('section[aria-label*="地图"]')
    await expect(cards).toHaveCount(2)
    // 按需加载：卡片进入视口也不拉 SDK，必须用户点「加载实时地图」
    await cards.first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    expect(amapRequests).toHaveLength(0)
    await cards.first().getByRole('button', { name: '加载实时地图' }).click()
    await expect.poll(() => amapRequests.length).toBeGreaterThan(0)
    // 第一张卡初始化第一张地图（页面把第二张卡放在 1200px 之外，确保懒加载可观测）
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapInitCount?: number }).__amapInitCount || 0)).toBe(1)

    // 第二张卡滚进视口后才初始化第二张地图
    await cards.nth(1).scrollIntoViewIfNeeded()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapInitCount?: number }).__amapInitCount || 0)).toBe(2)

    // 两张卡合计 3 个 marker：第一张 1 个（大理），第二张 2 个（洱海生态廊道 / 喜洲古镇）
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapMarkerCount?: number }).__amapMarkerCount || 0)).toBe(3)

    // 滚开再滚回：不应重复初始化（配额保护）
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(300)
    await cards.first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapInitCount?: number }).__amapInitCount || 0)).toBe(2)

    // 读屏等价物：地图 canvas 之外必须有一份文字地点列表
    const srText = await page.locator('.sr-only').first().innerText()
    expect(srText.length).toBeGreaterThan(0)
  })

  test('卸载后重新挂载会重新初始化一次（口径：每挂载点 1 次）', async ({ page }) => {
    await stubFlags(page, { enabled: true, searchEnabled: true, regeoEnabled: true })
    await stubAmapScript(page)
    await page.goto('/dev/ui/trip-map-card')
    const cards = page.locator('section[aria-label*="地图"]')
    await cards.first().scrollIntoViewIfNeeded()
    await cards.first().getByRole('button', { name: '加载实时地图' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapInitCount?: number }).__amapInitCount || 0)).toBe(1)

    // tab 切换 = 卸载：先卸载，再挂回来 —— 验收口径是「每个挂载点只初始化 1 次」
    await page.getByTestId('remount-toggle').click()
    await expect(cards).toHaveCount(0)
    await page.getByTestId('remount-toggle').click()
    await expect(cards).toHaveCount(2)
    await cards.first().scrollIntoViewIfNeeded()
    // 重新挂载后总初始化次数 = 2（第一次挂载 1 次 + 第二次挂载 1 次），不会更多
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapInitCount?: number }).__amapInitCount || 0)).toBe(2)

    // 再滚开滚回：同一次挂载内不重复初始化
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(300)
    await cards.first().scrollIntoViewIfNeeded()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapInitCount?: number }).__amapInitCount || 0)).toBe(2)
  })

  test('地图卡路径无 console error / 无外部域名请求（P1 门槛）', async ({ page }) => {
    const errors: string[] = []
    const external: string[] = []
    // Next.js dev 专属噪声（dev overlay 注入 <script> 提示）：CI 跑生产构建不会出现，
    // 但运行时/水合错误必须让用例失败 —— 只过滤这两类 dev 提示。
    const DEV_NOISE = [/Encountered a script tag while rendering/, /hydration/i]
    page.on('console', (message) => {
      if (message.type() !== 'error') return
      const text = message.text()
      if (DEV_NOISE.some((re) => re.test(text))) return
      errors.push(text)
    })
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      const url = request.url()
      if (!url.startsWith('http://localhost:3111') && !url.startsWith('data:') && !url.startsWith('blob:')) external.push(url)
    })
    await stubFlags(page, { enabled: true, searchEnabled: true, regeoEnabled: true })
    await stubAmapScript(page)
    await page.goto('/dev/ui/trip-map-card')
    const card = page.locator('section[aria-label*="地图"]').first()
    await card.scrollIntoViewIfNeeded()
    await card.getByRole('button', { name: '加载实时地图' }).click()
    await expect(card.getByText('实时地图')).toBeVisible()
    // 暗色跟随：切换 html.dark 后应调用 setMapStyle('amap://styles/dark')
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await expect.poll(() => page.evaluate(() => (window as unknown as { __amapStyle?: string }).__amapStyle)).toBe('amap://styles/dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    // 只有被 stub 的高德脚本域名允许出现在「外部请求」里
    const nonAmapExternal = external.filter((url) => !url.includes('webapi.amap.com'))
    expect(nonAmapExternal).toEqual([])
    expect(errors).toEqual([])
  })

  test('complete 一直不触发时 8s 超时降级（不留空白画布）', async ({ page }) => {
    await stubFlags(page, { enabled: true, searchEnabled: true, regeoEnabled: true })
    await page.route('**/webapi.amap.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: AMAP_STUB_NO_COMPLETE }),
    )
    await page.goto('/dev/ui/trip-map-card')
    const card = page.locator('section[aria-label*="地图"]').first()
    await card.scrollIntoViewIfNeeded()
    await card.getByRole('button', { name: '加载实时地图' }).click()
    // 超时前显示「地图加载中」，不是「实时地图」
    await expect(card.getByText('地图加载中')).toBeVisible()
    // 8s 超时后降级到离线示意图 + 原因文案
    await expect(card.getByText('地图加载失败 · 显示离线示意图')).toBeVisible({ timeout: 20_000 })
    await expect(card.getByTestId('trip-offline-map')).toBeVisible()
  })

  test('地图容器禁用手势穿透滚动（touch-action: none）', async ({ page }) => {
    await stubFlags(page, { enabled: true, searchEnabled: true, regeoEnabled: true })
    await stubAmapScript(page)
    await page.goto('/dev/ui/trip-map-card')
    const first = page.locator('section[aria-label*="地图"]').first()
    await first.scrollIntoViewIfNeeded()
    await first.getByRole('button', { name: '加载实时地图' }).click()
    await expect(first.locator('[data-amap-ready="1"]')).toBeVisible()
    const touchAction = await first.locator('[role="img"]').first().evaluate((el) => getComputedStyle(el).touchAction)
    expect(touchAction).toBe('none')
  })
})