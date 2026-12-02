import { defineConfig } from '@playwright/test'

/**
 * E2E 冒烟测试（Playwright）。
 * - 跑本地 dev（webServer 自动起，端口 3111 避开常用 3000），需本地 MySQL（.env DATABASE_URL）。
 * - 全局 setup 注册专用账号 e2e_runner 并写入 storageState（HttpOnly cookie）。
 * - 用例文件用 .spec.ts，与 vitest（*.test.ts）天然隔离。
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 25_000 },
  fullyParallel: false,
  workers: 1,
  // 本地保留 1 次重试：dev/生产构建冷编译时中国地图、相册路由可达 15s+，抖动来自机器而非产品。
  // CI 一律 0 次：重试会把真实 flaky 掩盖成绿，冒烟 job 的职责就是把不稳定暴露出来（P1-25）。
  retries: process.env.CI ? 0 : 1,
  reporter: [['list']],
  outputDir: './test-results/e2e',
  use: {
    baseURL: 'http://localhost:3111',
    storageState: './tests/e2e/.auth/state.json',
    viewport: { width: 1280, height: 720 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    locale: 'zh-CN',
    // Service Worker 会拦截 fetch，导致 page.route() 注入的响应被绕过
    // （且 SW 缓存会让用例跨次运行互相污染）。测试里一律屏蔽 SW：
    // 每次都是真实网络行为，断言才可信。
    serviceWorkers: 'block',
  },
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  webServer: {
    // 冒烟跑生产构建：无 dev 按需编译/HMR 退化，结果稳定（本地复跑时若已有服务在 3111 则直接复用）
    command: 'npx next build && npx next start -p 3111',
    url: 'http://localhost:3111/login',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    // 视觉基线（task-32）覆盖 /dev/ui* 预览台：生产构建默认 404，测试服务显式开启。
    // AMAP key 是构建期注入的：不给 dummy key 时 isAmapConfigured() 恒 false，
    // 地图卡的「启用」用例根本不会挂载 AmapView（CI 干净构建必失败）。
    // 用例内部一律 route stub 高德域名，不会真的请求外部。
    env: { DEV_UI: '1', NEXT_PUBLIC_AMAP_JS_KEY: 'e2e-dummy-key', NEXT_PUBLIC_AMAP_SECURITY_CODE: 'e2e-dummy-sc' },
  },
})