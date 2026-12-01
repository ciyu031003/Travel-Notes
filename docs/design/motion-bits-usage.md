# 动效原语使用手册（M1 · 2026-12-02）

> 归属：Web / 移动端共用的 6 个动效原语；后续「空间卡片、时间线卡片、统计条、相册胶片带」都从这里取。
> 代码：`components/motion/*.tsx`、`app/motion-bits.css`（样式）、`components/motion/motion-math.ts`（纯函数）
> 预览台：`/dev/ui/motion-preview`（仅开发环境；亮/暗、低端机开关都在页头）
> 选型依据：`docs/design/open-source-motion-picks.md`（Aceternity / React Bits 取形，不引库）

## 0. 一句话

六个原语都**只用 transform / opacity**，时长/缓动取 `app/motion-tokens.css` 的
`--motion-fast|base|slow` 与 `--motion-ease-*`，样式全在 `app/motion-bits.css`（class 前缀 `.mb-`），
组件内不写裸 hex / rgba / 渐变字符串。触屏、`prefers-reduced-motion`、`html.low-end` 三条降级线
在 JS（不挂监听）+ CSS（兜底）两侧同时生效。

| # | 原语 | 文件 | 主要用途 | 动的东西 |
|---|---|---|---|---|
| 1 | TiltCard | `components/motion/TiltCard.tsx` | 空间卡片、计划卡、相册封面 | transform（rotateX/Y） |
| 2 | SpotlightCard | `components/motion/SpotlightCard.tsx` | 卡片按压/悬停光斑、Bento 块 | opacity（光斑） |
| 3 | CountUp | `components/motion/CountUp.tsx` | 统计条、Bento 数字 | 文本（rAF 插值） |
| 4 | RevealOnScroll | `components/motion/RevealOnScroll.tsx` | 列表/段落入场 | transform + opacity |
| 5 | StackCards | `components/motion/StackCards.tsx` | 空间模块「最近旅行/计划/相册」堆叠预览 | 静态 transform（点击回调） |
| 6 | MarqueeStrip | `components/motion/MarqueeStrip.tsx` | 相册横向胶片带、分类栏 | transform（CSS keyframes） |

导出方式：每个文件既有 **named export**（`import { TiltCard } from '@/components/motion/TiltCard'`）
也有 **default export**（`import TiltCard from '@/components/motion/TiltCard'`），两种写法都能用。

---

## 1. TiltCard

```tsx
<TiltCard
  className="rounded-[20px]"      // 外观（圆角/底色/边框）由调用方给，组件不管视觉
  maxTilt={6}                     // 可选，默认 6；rotateX / rotateY 同幅
  glare                           // 可选，指针跟随高光（默认关）
  disabled={false}                // 可选，关闭交互但保留外观
  onPress={() => router.push('/travel/xx')}  // 可选；非 button 标签会自动补 role/tabIndex/Enter/Space
  as="div"                        // 可选：div | button | article | section | li | a，默认 div
  aria-label="走进：草原尽头的黄昏"
>
  {children}
</TiltCard>
```

**实现**：pointermove → `getBoundingClientRect()` → `tiltFromPointer()`（纯函数，可单测）→
每帧最多一次 rAF 写 `--mb-tilt-rx / --mb-tilt-ry`；`transform: perspective(1000px) rotateX() rotateY()`
在 CSS 里，transition 用 `--motion-base` + `--motion-ease-out`。指针离开 / 失焦 / 卸载都会把变量归零并
`cancelAnimationFrame`。

**性能注意**
- pointermove 不直接写样式（高频事件会抖动），只记坐标；一帧一次写入；
- 没有 `will-change` 常驻、没有 box-shadow 动画；
- 一批卡片里只有指针下的那一个会写 transform（其余保持静止）；
- 高光是一层 `radial-gradient` 的 `::before` 等价物（组件里的 `span[aria-hidden]`），跟着 `--mb-glare-x/y` 移动，
  不做 `backdrop-filter`。

**降级**
- `(hover: hover) and (pointer: fine)` 不满足（触屏）→ 不挂 pointermove，保持平面；
- `prefers-reduced-motion: reduce` → 不挂监听，CSS 里 transform 归零；
- `html.low-end` → 同 reduce-motion，并且高光层 `display:none`；
- 触屏的等价反馈是「点按」（onPress）+ 卡片自身 hover 态不参与信息表达。

**可复用场景**：空间页卡片、计划卡、相册封面、Bento 格子（`maxTilt={4}` 更克制）、导出/分享卡片。

---

## 2. SpotlightCard

```tsx
<SpotlightCard
  className="rounded-[20px] border border-[var(--m-line)] bg-[var(--m-surface)] p-4"
  spotlight                       // 可选，默认 true；false = 完全不挂监听
  radius={280}                    // 可选，光斑半径 px，默认 280
>
  {children}
</SpotlightCard>
```

**实现**：pointermove → `--mb-spot-x/--mb-spot-y`（百分比）+ `--mb-spot-opacity`，
光斑是 CSS `radial-gradient(circle var(--mb-spot-r) at ...)` 画在 `::before`（`z-index:-1` + `isolation:isolate`），
不改动任何子元素定位。离开淡出（`--motion-slow`）。

**性能注意**
- 与 Tilt 同款「一帧一次」写入；
- 用伪元素而不是新增 DOM 节点，不增加布局对象；
- 光斑是纯 opacity 动画，不触发重绘大面积（radial-gradient 由合成层外的 paint 承担，只有 opacity 变化）；
- 不叠 `filter: blur`（低端机上最贵的一类）。

**降级**
- 触屏：没有 hover，改为**长按 450ms 才点亮**，松手即灭；不劫持滚动（没有 preventDefault）；
- `prefers-reduced-motion` / `html.low-end` → JS 不挂监听 + CSS 隐藏光斑；
- 卡面必须自带半透明/浅底才看得见光斑（纯白实底上光斑只提亮边缘）。

**可复用场景**：Bento 模块块、计划卡、设置项、相册分组封面、空状态卡片。

---

## 3. CountUp

```tsx
<CountUp
  value={1280}
  durationMs={900}                                 // 可选，默认 900；≤0 直接显示终值
  format={(n) => '¥ ' + Math.round(n).toLocaleString('en-US')}  // 可选
  className="font-semibold"
/>
```

**实现**：`requestAnimationFrame` + `countValueAt()`（内部 easeOutCubic）。`format` 收到的是**插值中的数字**
（可能是小数），需要取整/千分位在 format 里做，这样金额、百分比、天数都能共用。

**SSR / 水合**：首帧 state 初值就是 `value`，服务端输出终值；effect 里才从 0（或上一个值）滚上来，
因此不存在「服务端 0 / 客户端终值」的水合不一致。

**性能 / 生命周期**
- 只在该组件自身 `setState`，不会带动父级重渲染；
- `value` / `durationMs` 变化或卸载时 `cancelAnimationFrame`，不会有两个 rAF 并行；
- 数字用 `font-variant-numeric: tabular-nums`（`.mb-countup`），滚动时宽度不抖。

**降级**：`prefers-reduced-motion: reduce` 或 `durationMs <= 0` → 不建动画，直接显示终值。

**可复用场景**：统计条、Bento 数字、旅行天数/照片数、花费合计、年度回顾。

---

## 4. RevealOnScroll

```tsx
<RevealOnScroll delay={0} y={12} once className="…">
  {children}
</RevealOnScroll>
```

**实现**：`IntersectionObserver`（`threshold: 0.15`、`rootMargin: '0px 0px -8% 0px'`）+ CSS transition
（`--motion-slow`，delay 由 `--mb-reveal-delay` 给）。**不用 framer-motion**。

- `once`（默认 true）：进入即 `disconnect()`，来回滚动不重播、不持续消耗回调；
- `once={false}`：离开视口后重新隐藏；
- 同屏多块错峰用 `delay={0|60|120}`（`--motion-stagger = 60ms` 对齐）。

**无 JS 也安全**：隐藏态由 JS 写入的 `data-mb-hidden="true"` 触发，SSR 首帧没有这个属性 →
内容默认可读（脚本失败不会出现整页空白）。首帧隐藏用`useLayoutEffect`在 paint 前完成，避免「先看到内容再缩回去」。

**性能注意**
- 一个元素一个 observer 实例（不是每屏一个），进入即断开；
- 只过渡 opacity + transform，且 y 默认 12px（不大幅位移）；
- 不要在长列表里给上百个元素各挂一个且 `once={false}`（会持续回调）；长列表用 `once`。

**降级**：`prefers-reduced-motion` / `html.low-end` → 不设隐藏属性，内容直接可见（CSS 也兜底为无过渡）。

**可复用场景**：章节入场、卡片列表、统计条、空状态、任何「滚动到位才出现」的块。

---

## 5. StackCards

```tsx
<StackCards
  items={[{ key: 'travel', node: <Card /> }, { key: 'plan', node: <Card /> }, { key: 'album', node: <Card /> }]}
  onSelect={(key) => router.push('/space/' + key)}   // 可选；点击最上层 / Enter / Space
  maxVisible={3}                                     // 可选，默认 3，上限 3
  className="…"
  ariaLabel="最近的空间模块"
/>
```

**层级几何**（`stackLayerLayout()`，已被单测覆盖）：

| depth | rotate | offsetY | scale | z-index |
|---|---|---|---|---|
| 0（最上层） | 0° | 0 | 1 | 3 |
| 1 | -3° | +8px | .955 | 2 |
| 2 | +3° | +16px | .91 | 1 |

**交互 / 无障碍**
- 只有最上层可交互：低层 `pointer-events:none` + `aria-hidden`（读屏不会读三份）；
- 最上层包一层 `role="button" tabIndex={0}`，Enter / Space 与点击同路径；
- 点击**只回调** `onSelect(key)`，不内部改序 —— 顺序由消费方数据决定（做「点开进列表」或「换成下一张」都能接）。

**性能**：静态 transform（不跑动画），reduce-motion / low-end 只是去掉 transition。

**可复用场景**：空间页「最近旅行 / 计划 / 相册」堆叠入口、相册封面堆叠、卡片列表的「多张待读」。

---

## 6. MarqueeStrip

```tsx
<MarqueeStrip speed="normal" fade className="…">
  {chips}   {/* 横向芯片/卡片/文字都行，间距由 --mb-marquee-gap 控制 */}
</MarqueeStrip>
```

**实现**：一个轨道（`.mb-marquee__viewport`）里放**两份** children，`@keyframes` 从 `translate3d(0,0,0)`
到 `translate3d(-50%,0,0)` 线性无限循环 —— 两份等宽，-50% 正好是一份，首尾无缝。纯 CSS，无 JS 定时器。

- `speed`：只有 `normal`（26s）/ `slow`（44s）两档，不给任意 duration；
- `fade`：两侧用 `mask-image` 渐隐（`--mb-marquee-fade: 40px`）；
- hover / 键盘 `focus-within` 暂停（`animation-play-state: paused`），读完再走；
- 第二份内容 `aria-hidden`，读屏不会读两遍。

**性能**：单个合成层 transform 动画，无 layout / paint；不常驻 `will-change`。

**降级**：`prefers-reduced-motion` / `html.low-end` → `animation:none`、去掉 mask、隐藏第二份、允许横向拖动（静态但可用）。

**可复用场景**：相册胶片带、分类/标签栏、城市名跑马灯、首页公告条。

---

## 7. 集成注意（会踩的坑）

1. **必须先有样式**：`app/motion-bits.css` 由 `app/globals.css` 的 `@import './motion-bits.css'` 引入（在
   `motion-tokens.css` 之后）。组件本身不带样式，单独拷组件不拷 CSS 会"没反应"。
2. **尺寸由调用方给**：TiltCard / SpotlightCard 是透明包装，圆角、底色、边框、内边距、高度都写在
   `className` 上。TiltCard 的圆角需要 `border-radius` 继承给高光层（`.mb-tilt__glare` 用 `border-radius: inherit`），
   所以**把圆角写在 TiltCard 的 className 上**而不是里面那层。
3. **SpotlightCard 的卡面不要纯白实底**：光斑是白色叠加，纯白底上几乎不可见；用 `--m-surface-2` /
   `--ui-surface` 这类浅色面即可。
4. **StackCards 的 node 里不要放可交互组件**：最上层已经被包成 `role="button"`，里面再嵌 button/a 会形成
   嵌套交互（HTML 不合法、键盘焦点顺序乱）。whole-card 可点就足够。
5. **每屏动画对象 ≤ 6**：Marquee 一条轨道算 1 个；Reveal 一个块算 1 个；Tilt 只有指针下的那个在动。
   一屏别同时放 4 个 marquee + 6 个 tilt。
6. **不要给原语加 `will-change`**：需要时在交互期间用属性/class 临时加，离开移除（现有实现没有常驻）。
7. **reduce-motion 验证**不能只看视觉：用 Playwright 的 `reducedMotion: 'reduce'` 或 DevTools 的
   Rendering → Emulate CSS media feature，确认 tilt/光斑/marquee 全部静止、Reveal 直接可见。
8. **低端机验证**：控制台跑 `document.documentElement.classList.add('low-end')`（或预览页右上角开关），
   刷新后 tilt/光斑/marquee 应全部关闭。

## 8. 验收自测（M1）

- `npx tsc --noEmit` → 0 error；`npx eslint components/motion app/dev/ui/motion-preview tests/unit/motion-bits.test.ts` → 0 error；
- `npx vitest run tests/unit/motion-bits.test.ts` → 全绿（纯函数：clamp / easeOutCubic / tiltFromPointer / stackLayerLayout / countValueAt）；
- `/dev/ui/motion-preview` 在 390×844、320 宽、亮/暗、reduce-motion、低端机五种状态下：
  无横向溢出、console 0 error、六个 demo 全部可见（reduce/低端机下无动画）；
- 滚动整页时 `PerformanceObserver('longtask')` 无 >50ms 任务（见任务报告中的实测数据）。


## 9. M1 实测记录（2026-12-02）

环境：`next dev` 16.4.2（Turbopack）`http://localhost:3111/dev/ui/motion-preview`，Playwright Chromium，
390×844 / 320×700，deviceScaleFactor 1，截图 JPEG q60。

> 注意：必须用 **localhost** 而不是 127.0.0.1 打开 dev 页面。Next 16 dev 默认把非 localhost 来源的
> dev 资源（`/_next/hmr` 等）当跨源请求拦掉，页面会「能看但永不水合」（所有组件都不响应交互）。

**滚动性能**（整页 2098px，3 次滚动各 2.4s，`PerformanceObserver({type:'longtask'})`）：

| 轮次 | 帧数 | 平均帧间隔 | p95 | 最大 | >50ms long task |
|---|---|---|---|---|---|
| 1 | 144 | 16.68ms | 17.8ms | 18.9ms | 0 |
| 2 | 145 | 16.64ms | 17.9ms | 18.6ms | 0 |
| 3 | 145 | 16.65ms | 17.8ms | 18.4ms | 0 |

**交互 / 行为实测**

| 项 | 结果 |
|---|---|
| Tilt 指针移动 | `--mb-tilt-rx: 3.36deg`、`--mb-tilt-ry: 3.84deg`、高光 opacity 1（maxTilt=6 内） |
| Tilt 指针离开 | rx/ry 归零 `0deg`，高光 opacity 0 |
| Tilt 键盘 | `role=button` 聚焦 + Enter → onPress 回调文本变化；点击同样触发 |
| Spotlight 指针 | `--mb-spot-x: 60.00% / y: 50.00%`，opacity 1；离开淡出 |
| Spotlight 触屏长按 | pointerdown 600ms 后 opacity 1，pointerup 后回到 0 |
| Stack 键盘 / 点击 | Enter 与点击都回调 `onSelect('travel')`；3 层 transform = 0° / -3°+8px+.9537 / +3°+16px+.9088，z-index 3/2/1 |
| Marquee hover | `animation-play-state: paused`；两份内容（4 个 group / 2 条轨道） |
| Reveal | 初始 `data-mb-hidden=true` opacity 0；滚入后 false + opacity 1；滚开再回来仍 false（once 生效）；delay 0 / 0.06s / 0.12s |
| CountUp | 挂载 900ms 后 42 / 128 / 1360（SSR 首帧即终值） |

**降级矩阵实测**

| 场景 | tilt | spotlight | marquee | reveal | 横向溢出 |
|---|---|---|---|---|---|
| 亮色 390 / 320 / 暗色 390 | on，transform 有值 | block，opacity 1 | 26s 循环 | 滚入触发 | 0 |
| `prefers-reduced-motion: reduce` | off / `transform:none` | `::before display:none` | `animation:none`，第二份隐藏 | 直接可见（无 hidden 属性） | 0 |
| `html.low-end`（首帧就带标，用 `hardwareConcurrency=2` 模拟） | off | 隐藏 | 停转、第二份隐藏 | `data-mb-hidden=false`、transition 0s | 0 |
| `html.low-end`（页面内切换，Preview 开关） | off | 隐藏 | 停转 | CSS 兜底 opacity 1 / transform none | 0 |

**Console**：以上全部场景 console error = 0（已过滤 dev HMR 跨源告警与 React DevTools 提示）。

**截图**（`.review-shots/`，均 deviceScaleFactor 1 / JPEG q60）：

| 文件 | 内容 |
|---|---|
| m1-motion-390-light.jpg | 亮色 390 顶部：Tilt（hover 高光）+ Spotlight + CountUp |
| m1-motion-390-mid.jpg | 亮色 390 中段：CountUp 三格 + StackCards + Marquee 两条 |
| m1-motion-390-reveal.jpg | 亮色 390 底部：Reveal 三块（已触发，错峰 0/60/120ms） |
| m1-motion-390-dark.jpg | 暗色 390 顶部（html.dark） |
| m1-motion-320-light.jpg | 320 宽窄屏，无横向溢出 |
| m1-motion-reduce.jpg | prefers-reduced-motion: reduce（全量静止） |
| m1-motion-lowend.jpg | html.low-end（右上角开关，低端机降级） |
