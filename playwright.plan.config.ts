import { defineConfig } from '@playwright/test'

/**
 * O2 计划二次进入回归（「空间 → 计划 → 返回 → 再进」× 5 轮）。
 *
 * 为什么单独一份 config：
 *   默认的 playwright.config.ts 的 webServer 是 `npx next build && next start`，
 *   而本轮硬约束是「不跑 next build」。这份配置直连本地 dev（3111），
 *   已有服务就复用；没有才用 `npx next dev` 起一个（不产出构建产物）。
 *
 * 运行：npx playwright test --config=playwright.plan.config.ts
 * 前置：node .tmp/mint-auth.mjs（写 tests/e2e/.auth/state.json 登录态）
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'plan-reenter.spec.ts',
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: './test-results/plan-reenter',
  use: {
    baseURL: 'http://localhost:3111',
    storageState: './tests/e2e/.auth/state.json',
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN',
    colorScheme: 'light',
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npx next dev -p 3111',
    url: 'http://localhost:3111/login',
    reuseExistingServer: true,
    timeout: 180_000,
  },
})
