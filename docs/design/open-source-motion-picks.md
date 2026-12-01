# 移动端可移植开源组件选型（2026-12）

参考站点：reactbits.dev、awwwards.com、recent.design、designeer.xyz。后三者是灵感/作品集站，**可移植的实体是它们展示的组件库**：
React Bits（215+，MIT + Commons Clause）、Aceternity UI（114，MIT，shadcn CLI，Tailwind v4 + framer-motion）、Magic UI（MIT，shadcn 复制即用）。

## 授权口径

- Aceternity / Magic UI：MIT，可商用、可改；我们用 **取形不用库**（按效果用自己的 token CSS 重写），不新增依赖。
- React Bits：MIT + Commons Clause —— Commons Clause 只限制「把组件本身当商品出售」，用在 App 内没问题；同样取形重写，不引源码。
- 所有实现只用 `transform` / `opacity` / CSS 变量；不引 three.js / canvas / WebGL / 大体积动画库（Capacitor WebView 与低端机要稳）。

## 选型与落点

| # | 效果（出处） | 落点 | 实现要点 |
|---|---|---|---|
| 1 | TiltedCard / 3d-card（React Bits、Aceternity） | 空间卡片、计划卡、相册封面 | 指针 tilt 用 CSS 变量；触屏不启用 tilt，改滚动驱动；≤6° |
| 2 | apple-cards-carousel（Aceternity） | **移动端时间线 3D 悬浮卡片** | scroll-snap 纵向轨道 + 逐卡 rotateX/translateZ/scale/opacity 深度衰减，rAF 节流，只动 transform |
| 3 | card-stack（Aceternity） | 空间模块「最近旅行/计划/相册」堆叠预览 | 3 层堆叠 + 轻微旋转/偏移，点开进列表；reduce-motion 静态 |
| 4 | container-scroll-animation / parallax-scroll | 空间页 Hero | 已有视差基础上补 8–12% 位移与遮罩，滚动进度用 IntersectionObserver |
| 5 | infinite-moving-cards / marquee | 相册横向胶片带、分类栏 | CSS `@keyframes` 无限滚动 + 两侧渐隐，hover/聚焦暂停 |
| 6 | bento-grid | 我的空间模块总览 | 记录/计划/相册三块不等宽 Bento + 数字 CountUp |
| 7 | card-spotlight | 卡片按压/悬停光斑 | 指针坐标写 `--mx/--my`，光斑用 `radial-gradient`；触屏长按才出现 |
| 8 | CountUp / SplitText | 统计数字、标题入场 | rAF 数字滚动；标题按词淡入（不做逐字，避免长中文抖动） |

## 移动端硬约束（验收项）

- 390×844 / 360 / 320 宽无横向溢出；亮/暗两套；`prefers-reduced-motion` 全量静态化；
- 每屏动画对象 ≤ 6，只动 transform/opacity，禁 will-change 常驻；滚动监听 rAF 节流，卸载即解绑；
- 触屏无 hover 依赖：所有 hover 效果必须有「点按/滚动」等价反馈；
- 低端机（html.low-end）去模糊与光斑，降级为纯色/描边。