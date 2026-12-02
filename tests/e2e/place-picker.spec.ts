import { test, expect, type Page } from '@playwright/test'

/**
 * 地点选择抽屉（P2）E2E
 * 原则：不打真实高德域名，全部走 route stub；断言真实关心的行为：
 *  · 本地城市优先（0 配额，检索关闭也能用）；
 *  · 启用检索时补实时结果，选中回填 PlaceRef；
 *  · 远端降级（503）时给提示而不崩。
 */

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