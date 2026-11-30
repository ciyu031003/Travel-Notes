# Web 端「3D 悬浮卡片时间线」· 设计参考说明

> 归属：Travel-Notes Web 端时间线改造（桌面独立皮肤，≥1024px）
> 参考链接：https://designeer.xyz/finds/hayriyeakguller-2109612639231856876?utm_source=designeer.xyz
> 状态：调研完成，供实现与评审使用
> 采集时间：2026-11-30

---

## 0. 一句话结论

**推荐方案 B：纵向单绳贯穿 + 左右交替悬挂卡片**（每年一个绳上金属年份牌）。关键参数：perspective 1100px，静止倾角 ±1.2°~2.4°，hover 倾角 rotateX ±6° / rotateY ±8°，摆动 spring stiffness 120 / damping 18，卡片 **300×410（1:1.37）**、圆角 24px、内边距 20px、封面图 4:3、圆角 14px、节点纵向间距 ≈ 1.15×卡宽、吊绳 24~56px 交错。

理由：它同时满足「一根线从页面划过」「节点挂下来」「卡片随风/随鼠标晃动」三个诉求，且能用纯 CSS Grid + 一条 1px 绝对定位线实现，天然支持长列表、虚拟化与移动端降级；参考站原版横向晾衣绳（方案 A）作为「每年精选」的局部彩蛋保留。

---

## 1. 证据与采集方式（如实说明）

1. **designeer.xyz 是灵感聚合站**，不是交互本体。该 find 条目内嵌一段 16.4s 的 mp4（.../1.mp4），页面本身只做展示。
2. 通过页面里的外链与正文，定位到**真正的交互组件**：Framer Marketplace 付费组件 **「Hanging Team」**（$12，作者 hayriye akgüller，2026-10-12 上架），官方预览地址 https://diverse-unicorn-464220.framer.app/ 。
3. 结构/尺寸/角度/颜色/字体均为**真实浏览器实测**：在预览页用 DevTools 读取 getBoundingClientRect() 与 getComputedStyle()，并在 1600×1000 视口用真实指针事件采样 rotateZ 随时间变化（Playwright Chromium，deviceScaleFactor=2）。
4. designeer.xyz 聚合页截图由真实 Chrome 截取（其 mp4 预览需要 H.264，Chromium 无该解码器，故未做逐帧导出，改用 live 组件实测代替）。

### 截图清单（均位于仓库根 .review-shots/）

| 文件 | 内容 | 用途 |
| --- | --- | --- |
| web-timeline-ref-01-designeer-page.png | designeer.xyz 条目页整体（左聚合列表 / 右作品预览） | 说明信息源形态 |
| web-timeline-ref-02-live-rest.png | 组件 live 预览 1600×1000 静止态 | 整体节奏、留白 |
| web-timeline-ref-03-section.png | 仅截取 section（3200×2038 @2x） | **主参考图**：绳、挂钩、卡片、字级 |
| web-timeline-ref-04-card-front.png | 单卡正面 566×774 @2x | 卡片内部排版比例 |
| web-timeline-ref-05-hover-flip.png | hover 触发翻面后的卡背（虹彩反光） | 说明「全息」只是小面积彩蛋 |
| web-timeline-ref-06-flip-front.png | hover 时正面 + 虹彩 shimmer 叠加 | 说明 hover 的表面反应 |

主参考图：

![参考 section](../../.review-shots/web-timeline-ref-03-section.png)

单卡正面（内部比例的唯一可靠依据）：

![单卡](../../.review-shots/web-timeline-ref-04-card-front.png)

---

## 2. 参考站结构拆解（实测数据）

### 2.1 页面骨架

- 单屏 section，纯白底（#FFFFFF），无卡片外框、无背景纹理。
- 左上一枚 4px 圆点 + 8px 全大写眉标 OUR STUDIO · THE PEOPLE；其下 50px 双行主标题（第二行换色）；右上 3 行说明文案 +「● 04 PEOPLE, ONE TEAM」状态行。
- 主体为**一条横向绳**，挂着 4 张卡；底部两端各一行 9px 全大写说明（THE PEOPLE MAKE THE WORK. / HOVER TO SHIMMER · CLICK / TAP TO FLIP）。
- **滚动方式：整页固定高度、不滚动（100vh 场景）**；卡片是 hover / click 交互，不是滚动驱动。我们改造成长列表时必须自己定义滚动模型（见 §6）。

### 2.2 线（绳）

| 项 | 实测值 |
| --- | --- |
| 载体 | 内联 svg，976 × 50 |
| 路径 | M 0 13 Q 488 57 976 13（二次贝塞尔） |
| 下垂量 | 端点 y=13、控制点 y=57 → **中点下垂 22px ≈ 宽度的 2.25%** |
| 线宽 | stroke-width: 1.25px（不是 1px，DPR 下更稳） |
| 颜色 | rgb(116,122,140) = #747A8C |
| 末端 | 绳两端直接收在卡片外侧，不做装饰 |

> 结论：**细、灰、微垂**。下垂量很小（2% 左右），靠这一点点弧线获得「被重力拉住」的可信度；千万不要做成大弧吊桥。

### 2.3 节点（挂钩 / 卡扣）

- **圆环**：18.7×18.7px，border-radius 50%，border: 3px solid #C4C9D0，并带 box-shadow: inset 0 0 0 1px rgba(0,0,0,.125), 0 1px 2px rgba(0,0,0,.125)（内描边让环有金属厚度感）。
- **卡扣本体**：23.3 × 7.9px，#C4C9D0，border-radius: 0 0 4px 4px（上平下圆，像夹子夹住卡片）。
- 环下方接**一段短吊绳**连到卡顶，吊绳长度**逐张不同**（相对绳的卡顶偏移实测 66 / 123 / 85 / 119px）→ 高低错落全部来自这里。
- 卡片的旋转原点就在卡顶：transform-origin: 134px 13px（= 卡宽中心，距卡顶 13px），所以是**绕着挂钩摆**，不是绕卡片中心。

### 2.4 卡片

| 项 | 实测值 | 换算 |
| --- | --- | --- |
| 卡片外框 | 282.2 × 386 | **1 : 1.37**（竖版） |
| 圆角 | 24px | 0.085 × 卡宽 |
| 内边距 | 19px | 0.067 × 卡宽 |
| 底色 | rgba(0,0,0,.04) 叠白 = 约 #F5F5F5 | 极浅灰，靠明度差而非描边 |
| 阴影 | 卡体本身无 box-shadow | 靠浅底 + 边缘内描边；不要重投影 |
| 封面图 | 237.6 × 211.5 | **1.12 : 1**（接近方形横图），圆角 14px |
| 元信息行 | 8px / letter-spacing .64px / #7B7B80，左 PEOPLE · STUDIO，右 #01 | 卡片没有标题栏，用一行极小的全大写做「档案标签」 |
| 主标题 | 24px / weight 400 / letter-spacing -1.32px（-0.055em）/ line-height 27.6px | #25252A |
| 副标题 | 13.5px / #6F6F77 / lh 16.2 | 紧贴主标题下方 7px |
| 分隔线 | border-top: 1px solid rgba(39,39,41,.1) | 距正文约 26px |
| 底部动作 | VIEW PROFILE 8px / .8px 字距 + 24.9px 黑色圆钮（#27272E），白色 ↗ | 圆钮是唯一的深色重块 |

### 2.5 卡片间距与节奏

- 4 张卡左边缘：210 / 501 / 818 / 1104 → **中心距 289~316px ≈ 1.02~1.12 × 卡宽**（几乎贴着，靠旋转与吊绳长度差产生层次，而不是靠大间距）。
- 绳与卡顶之间留 22~119px 不等；卡片下沿到 section 底约 290px。
- 标题区（y=65~222）与绳（y=270）之间约 **48px**；文章主体与页面边缘 **160px** 起步留白（1300 内容宽在 1600 视口里）——留白远大于常规后台页面。

### 2.6 字号层级（按 282px 卡宽）

| 层 | 参考字号 | 我们（300px 卡宽） | 用途 |
| --- | --- | --- | --- |
| 眉标 / 序号 | 8px，.8px 字距，全大写 | 9px，.16em | 相册标签、#01 序号 |
| 卡片主标题 | 24px，-0.055em | 24px，中文用 0（见 §7.5） | 文章标题 |
| 卡片副标题 | 13.5px | 14px | 旅行名 / 地点 |
| 卡片元信息 | — | 10px，.04em | 日期、天数 |
| 页面主标题 | 50px / lh 52.5（1.05）/ -2.75px | clamp(40px, 3.4vw, 56px)，serif | 页面标题 |
| 页面导语 | 12px / lh 20.4（1.7）/ #9A9CAB | 13px / lh 1.8 | 说明文案 |
| 页脚微文案 | 9px，.9px | 9px，.18em | 两端说明 |

字体：参考站全站 **Inter**（无衬线）；本仓库 Web V4 是**衬线标题 + 无衬线正文**的编辑风格，落地时按 §5 替换（这是「独立于参考站」的关键差异，不是照抄）。

### 2.7 动效实测

静止角度（4 张卡，实测 matrix 解出）：**-2.2° / +1.5° / -1.1° / +2.0°** —— 正负交替、外侧幅度大内侧小，像被同一阵风吹过。

指针扫过后的响应（1600 视口，真实鼠标事件，逐帧采样 rotateZ）：

- 单张卡角度变化幅度仅 **0.3°~1.5°**（相对各自静止角），**没有夸张的 3D 翻转**；
- 主要回摆约 **400~600ms**，**1.0~1.2s 内完全收敛**，没有明显多次过冲（接近临界阻尼，ζ ≈ 0.8~0.9）；
- 四张卡的相位并不完全一致，产生「风吹过一串卡片」的错落感；
- 真正的 3D 只在 **hover 翻面**时出现：rotateY(180deg)（matrix3d(-1,0,0,0, 0,1,0,0, 0,0,-1,0, 0,0,0,1)），正面/背面 backface-visibility: hidden；
- hover 时卡片表面会叠一层**虹彩（holographic）反光**渐变（见 ref-06），这是该付费组件的卖点之一，**但只用于副交互状态**，主阅读态没有。

我们的取舍：**把摆动幅度放大到 1.5~3°，把 tilt 交给 hover（±6°/±8°），不做翻面**（文章卡翻面没有信息增量，翻面留给「相册预览」可选彩蛋）。

---

## 3. 视觉语言

- **配色（参考站）**：纯白 #FFFFFF 纸面 + 近黑文字 #25252A + 灰阶层级（#7B7B80 / #9A9CAB / #C4C9D0）+ **一点淡紫 #B7B1E6 作强调**（标题第二行），绿色小圆点 #4CAF50 做「在线/就绪」信号。整体**去饱和**，只有一个彩色锚点。
- **配色（本项目落地）**：把「白纸」换成 V4 的暖纸 --v4-paper #FFFDF8，页面底 --v4-bg #F1EBE2，墨色 --v4-ink #1D2A33，绳与挂钩用 --v4-line 深一档（#D8CBB8 / #C9BCAA），强调色用 --v4-clay #8F5238（不要引入参考站的紫色，紫+暖纸会脏）。
- **材质**：卡片是「纸片」，不是玻璃。**禁止**大面积 backdrop-filter。允许的唯一光泽是 hover 时 8~12% 的斜向高光（linear-gradient(115deg, transparent 30%, rgba(255,255,255,.55) 45%, transparent 62%)）缓慢扫过，时长 1.2s，只触发一次。
- **圆角**：卡 24px、图 14px、圆钮 50%；同一页面不要出现 3 种以上圆角档位。
- **阴影**：纸片靠「极浅底 + 1px 内亮边 + 低饱和长投影」建立悬浮感：
  - 静置：0 1px 2px rgba(29,42,51,.05), 0 18px 36px -18px rgba(29,42,51,.20)
  - hover：0 2px 4px rgba(29,42,51,.06), 0 30px 60px -24px rgba(29,42,51,.30)
  - 暗色模式把投影 alpha 减半，改用 rgba(0,0,0,.5)。
- **装饰元素**：只有三样 —— 绳、挂钩、年份金属小牌。**不要**加旅行图标、飞机、虚线、贴纸、胶带、图钉 emoji。

---

## 4. 动效模型与可落地参数

### 4.1 分层：三个 transform 层，互不打架

~~~
.tl-hang     ← 摆动层：rotateZ(θ)，transform-origin 在挂钩点（卡顶上外 13px）
  .tl-tilt   ← 倾斜层：perspective(1100px) rotateX(rx) rotateY(ry) translateZ(z)
    .tl-card ← 卡面本体：只做阴影/边框/高光过渡，不参与 3D
~~~

把 rotateZ 和 rotateX/Y 拆到两层，是为了避免「已旋转的卡再叠加 perspective」造成的四角畸变——这是廉价 3D 感最常见的来源。

### 4.2 摆动（风 / 鼠标）

- 静止角：θ0 = [-2.2°, +1.5°, -1.1°, +2.0°] 循环，**相邻两张符号相反**；幅度随序号轻微收窄（外侧大、内侧小）。
- 呼吸（idle）：rotateZ 在 θ0 ± 0.4° 之间，周期 **9~11s**，ease-in-out，每张卡随机 animation-delay: 0 ~ -11s，让整串不同步。**幅度必须 ≤0.5°**，超过就变成「摇摇乐」。
- hover 目标角：θ = θ0 + clamp(pointerDx / (cardW/2) × 3.2°, -3.2°, +3.2°)。
- 回正/摆动缓动（二选一）：
  - 首选 Framer Motion（依赖已在 package.json：motion@13）：
    spring({ stiffness: 120, damping: 18, mass: 1 }) → ζ≈0.82、固有周期≈574ms、≈1.2s 收敛（与参考站实测一致）。
  - 纯 CSS 近似：transition: rotate 420ms cubic-bezier(.22,1,.36,1)（不要用 ease-in-out，收尾会「粘」）。
- 入场：卡片从 θ0 - 4° 摆到 θ0，同时 translateY(28px) → 0、opacity 0 → 1，时长 **620ms**，cubic-bezier(.2,.7,.2,1)，同屏卡片 **stagger 70ms**（最多 6 张，第 7 张起不延迟）。

### 4.3 3D 倾斜（鼠标）

~~~
.tl-tilt {
  transform-style: preserve-3d;
  transform: perspective(1100px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)) translateZ(0);
  transition: transform 140ms cubic-bezier(.22, .61, .36, 1), box-shadow 320ms ease;
}
.tl-card:hover .tl-tilt {
  transform: perspective(1100px) rotateX(var(--rx)) rotateY(var(--ry)) translateZ(24px);
}
~~~

~~~
// 指针 → 角度（只在 hover: hover 且 pointer: fine 时挂载）
const rx = clamp(((y - cy) / (h / 2)) * -6, -6, 6);   // 上下 ±6°
const ry = clamp(((x - cx) / (w / 2)) *  8, -8, 8);   // 左右 ±8°
// 逐帧 lerp，别直接赋值，否则高频 pointermove 会抖
rxSmooth += (rx - rxSmooth) * 0.12;
~~~

- perspective 取 **900~1200px**（推荐 1100）。低于 800 透视畸变明显、像玩具；高于 1600 没有立体感。
- 上限：**rotateX ≤ 6°、rotateY ≤ 8°、translateZ ≤ 24px**。参考站实测最大只有 ~2°，我们的 6/8 已经是上限，再大即「廉价 3D」。
- 指针离开：目标角归零，spring(160, 20) 或 320ms ease-out。

### 4.4 其它状态

- **hover 高光扫过**：伪元素 ::after 斜向白渐变，transform: translateX(-120%) → 120%，1.2s，ease-out，只跑一次（用 animation + :hover 触发，离开不反向）。
- **按下 / 焦点**：translateZ 24px → 16px、阴影收紧；焦点环 outline: 2px solid var(--v4-clay); outline-offset: 4px，并且键盘 focus 时同样抬升——**不能只靠 hover 表达可点击**。
- **禁用/降级**：@media (prefers-reduced-motion: reduce) → 去掉呼吸、入场位移、tilt、高光，只保留 150ms 透明度；@media (hover: none) → tilt 不挂载，卡片点击直进详情。

### 4.5 性能约束（长列表的生死线）

- 只动 transform / opacity；will-change: transform 只加在 hover/focus 的那一张，离开即移除。
- 同时动画的卡片 **≤ 8 张**；IntersectionObserver 触发入场后立即 unobserve。
- 长列表用 content-visibility: auto; contain-intrinsic-size: 0 1200px 包每个年份块，或直接复用仓库已有的 react-virtuoso（已在依赖里）。
- 绳用 SVG + vector-effect="non-scaling-stroke"，**禁止**用 JS 每帧重算 path。
- 卡片图按显示宽度 2x 取（卡宽 300 → 图 600×450），next/image + sizes="(min-width:1024px) 300px, 100vw"。

---

## 5. 与本仓库现有设计资产的衔接

### 5.1 已经存在的 token（app/web-v4.css，≥1024px 生效）

| token | 值 | 在时间线里的用法 |
| --- | --- | --- |
| --v4-bg | #F1EBE2 | 页面底色 |
| --v4-paper | #FFFDF8 | 卡片纸面（替代参考站的纯白） |
| --v4-ink | #1D2A33 | 标题、卡面主文字 |
| --v4-muted | #5F6A6E | 副标题、元信息 |
| --v4-clay | #8F5238 | 强调色：年份牌、序号、焦点环 |
| --v4-line | #E3DBCF | 分隔线；绳取其深一档 #D8CBB8 |
| --v4-serif | Source Serif 4 / Songti SC / Noto Serif CJK SC | 页面主标题 + 卡片标题 |
| --v4-sidebar | 236px | 判断可用内容宽（容器 1320 − 236 = 1084 实宽） |

### 5.2 可复用的既有版式单元

- .container-page / .container-custom → max-width: 1320px（时间线直接用，不要另起宽度）。
- .v4-eyebrow：10px / letter-spacing .22em / weight 700 / #D7B47B → 直接复用为「TRAVEL ARCHIVE · 2026」眉标。
- .v4-home-copy h1：serif / weight 500 / clamp(46px, 4.7vw, 68px) / letter-spacing .045em → 页面大标题复用，但时间线页建议降到 clamp(40px, 3.4vw, 56px)，给绳留呼吸。
- 既有圆角档位：hero 28px、面板 24px、统计条 21px、普通卡 19px → **卡片用 24px**，正好落在既有档位里，不引入新数字。
- 既有阴影语言：0 14px 36px rgba(80,67,52,.08)、0 16px 42px rgba(80,67,52,.07) → 卡片的「纸片投影」改成暖灰同族即可：0 18px 36px -18px rgba(80,67,52,.18)。
- 暗色：既有 html.dark 用 #1B2229 面 / #2A333B 边 / #F2E9DE 字 → 卡片暗色直接用这三档，绳改 #3A444C。

### 5.3 数据与现状衔接

- 数据源已就绪：/api/timeline 返回 { years: [{ year, entries: [...] }] }，条目字段 cover / title / travelTitle / date / location / mood / description / type('travel'|'memory') / slug。
- 现页面 app/timeline/page.tsx 仍是移动优先实现（LargeTitle / PullToRefresh / Stagger / TimelineCover），桌面只在 header 上有 hidden md:block 分支。**Web 独立皮肤应当是新组件树**：app/timeline/ 下新增 WebTimelineRope（≥1024px 才渲染，或用 CSS 隐藏替换），不要在这份移动实现里塞 3D。
- 字段 → 卡片映射建议：
  - 封面图 ← cover（缺失时用 mood 对应的纯色/渐变占位，别用灰色方块）
  - 卡片主标题 ← title
  - 副标题 ← travelTitle（没有则 location）
  - 眉标 ← type === 'travel' ? 'TRAVEL' : 'MEMORY' + location
  - 序号 ← 该年份内的序号 #01
  - 元信息 ← formatDate(date) + 天数（若接口后续提供）
  - 底部动作 ← 「进入相册 ↗」（对应参考站的圆钮 + 全大写小字）
- 样式落地：新建 app/web-timeline.css（同样以 @media (min-width: 1024px) 包裹），只引用 --v4-*，**不要改 web-v4.css 的既有选择器**（那里有大量 :not(:where(...)) 的权重注释，动它会回归）。

### 5.4 参考站 → 本项目 的刻意差异（不照抄清单）

| 参考站 | 本项目 |
| --- | --- |
| 纯白 + Inter 无衬线 | 暖纸 + serif 标题，呼应 V4 编辑气质 |
| 单屏 4 卡、无滚动 | 长列表、纵向滚动、按年份分段 |
| 装饰性 team 卡、无信息密度 | 文章卡：封面 / 标题 / 旅行名 / 日期 / 地点 |
| 紫 + 全息虹彩 | clay 暖褐强调，无虹彩（仅可选 hover 高光） |
| 翻面展示人物详情 | 不做翻面（翻面留给相册预览彩蛋） |

---

## 6. 三个布局方案

### 方案 A · 横向晾衣绳（参考站原版复刻，每年一条绳）

~~~
 ┌───────────────────────────────────────────────────────────────┐
 │  TRAVEL ARCHIVE · 2026                                          │
 │  今年的 5 段旅程                                                │
 │                                                                 │
 │      ●──────────●───────────●──────────●──────────●   ← 绳 sag 2%
 │      │          │           │          │          │             │
 │    ┌─┴──┐     ┌─┴──┐      ┌─┴──┐     ┌─┴──┐     ┌─┴──┐          │
 │    │卡01│     │卡02│      │卡03│     │卡04│     │卡05│          │
 │    │封面│     │封面│      │封面│     │封面│     │封面│          │
 │    └────┘     └────┘      └────┘     └────┘     └────┘          │
 │    -2.2°      +1.5°       -1.1°      +2.0°      -1.6°           │
 └───────────────────────────────────────────────────────────────┘
   一年一组；组内横向拖拽 / shift+滚轮 / 触控板横滑，超出 6 张时出现分页指示
   多个年份组纵向堆叠，每组上下 padding 96px
~~~

- 优点：与参考站**还原度最高**；绳的下垂、挂钩、吊绳长度差全部成立；实现简单（溢出滚动 + 一组 transform）。
- 缺点：**一年一条绳 ≠ 一根线**，跨年不连续；条目多的年份要横向滚动，桌面端横滑体验一般；每换一年要重新建立「绳」的视觉。
- 适合：数据量小（每年 ≤6 段）、或作为「年度精选」模块。
- 参数：绳宽 = 内容宽 × 0.92，下垂 = 宽度 × 2.2%，卡宽 282~300，节点距 = 1.08 × 卡宽。

### 方案 B · 纵向单绳贯穿 + 左右交替悬挂（推荐）

~~~
                        绳（1px，竖向，逐年 ±48px 平移）
                              │
                    ╭─ 2026 ──┴── 年份金属牌（挂在绳上，随段落偏移）
                    │         │
              ●───────────────┤  ← 挂钩（环 + 卡扣）
              │╲              │
              │ ╲ 吊绳 32px   │   卡片 300×410，rotateZ −2.2°
              │  ╲            │
           ┌──┴───┐           │
           │ 卡 01│───────────┘   左挂：卡片在绳左侧
           │ 封面  │
           │ 标题  │
           └───────┘
                              │
                              ●  ← 挂钩
                              │╲
                              │ ╲ 吊绳 56px
                              │  ╲
                              │ ┌───────┐
                              └─┤ 卡 02 │   右挂：卡片在绳右侧，rotateZ +1.8°
                                │ 封面   │
                                └───────┘
                              │
                    ╭─ 2025 ──┴── 下一段
~~~

**实现骨架（纯 CSS，无需 JS 布局）**

~~~
.tl-section { position: relative; }
.tl-rope {                       /* 一条线，贯穿整段 */
  position: absolute; top: 0; bottom: 0;
  left: calc(50% + var(--rope-shift, 0px));
  width: 1px;
  background: linear-gradient(180deg, transparent, #D8CBB8 6%, #D8CBB8 94%, transparent);
  transform: translateX(-0.5px) rotate(.6deg);   /* .6° 手绘感，不要更多 */
  z-index: 1; pointer-events: none;
}
.tl-row {                        /* 一行一张卡，中间 160px 放绳 */
  display: grid;
  grid-template-columns: 1fr 160px 1fr;
  align-items: start;
  min-height: 470px;             /* 卡高 + 吊绳 + 呼吸 */
}
.tl-row.is-left  .tl-card { grid-column: 1; justify-self: end; }
.tl-row.is-right .tl-card { grid-column: 3; justify-self: start; }
.tl-hook { grid-column: 2; justify-self: center; }
~~~

- **优势**：真正「一根线从页面划过」；天然支持任意条目数（每行一张卡，文档流即可）；移动端只要把 grid-template-columns 改成 1fr、隐藏绳与挂钩，就退化成竖向卡片列表；无 JS 测量、无绝对定位、可直接虚拟化。
- **本仓库落地要点**：年份段落用 --rope-shift: -48px / 0 / +48px 交替，让线在页面中轻微游走（手写时间轴感）。--rope-shift 只加在 section 上，挂钩 left: calc(50% + var(--rope-shift))，线与钩自动同步。
- **风险与对策**：卡片只有一侧有内容，另一侧会显得空 → 空侧放**年份 / 月份大数字（200px 级、低对比 6~8%）**做排版配重，而不是塞更多卡片。

### 方案 C · 粘性 3D 舞台 + 滚动推进（电影感，成本最高）

~~~
 ┌── 100vh sticky 舞台 ─────────────────────────────────────────────┐
 │                                                                    │
 │  2021 ▏            ╭────╮                                          │
 │  2022 ▎        ╭───┤卡 3├───╮      perspective: 1200px             │
 │  2023 ▍   ╭────┤卡 2│    │卡 4│    卡片在 Z 轴排队：                │
 │  2024 ▌   │卡 1│    ╰────┴────╯    depth −420 → 0 → +160           │
 │  2025 ▋   ╰────╯   背景漂浮 2 张缩略卡，opacity .22                 │
 │  2026 █                                                            │
 └────────────────────────────────────────────────────────────────────┘
   竖向滚动 → 横向推进；滚动停下后，当前卡随鼠标 ±6°/±8° 倾斜
~~~

- 优点：最有「作品感」，适合首页首屏 / 精选集；3D 是主角。
- 缺点：与长列表冲突（用户找某年要滚很久）；position: sticky + 滚动驱动动画在移动端要一整套降级；实现与回归成本高；容易滑向「炫技」。
- 建议：**只用作首屏 hero 的可选彩蛋**（最近 3 段），不作为时间线主体。

### 方案对比与推荐

| 维度 | A 横向绳 | **B 纵向长绳** | C 粘性舞台 |
| --- | --- | --- | --- |
| 与「一根线贯穿时间」贴合 | 中（按年断） | **高** | 低 |
| 与参考站还原度 | **高** | 中高 | 低 |
| 长列表（100+ 条） | 差 | **好** | 差 |
| 实现成本 | 低 | **低~中** | 高 |
| 移动端降级 | 中 | **易**（退化为列表） | 难 |
| 信息可读性 | 好 | **好** | 中 |
| 俗气风险 | 低 | **低** | 高 |

**结论：B 为主体，A 作为「年度精选」区块（首页或时间线顶部），C 仅在首屏作为可选 hero。** 三者共用同一套卡片组件与动效参数，只换排布容器。

---

## 7. 实现要点

### 7.1 一棵最小 DOM

~~~
<section class="tl-section" style="--rope-shift: 0px">
  <div class="tl-rope" aria-hidden="true"></div>

  <div class="tl-year">
    <span class="tl-year-plate">2026</span>   <!-- 挂在绳上的年份牌 -->
  </div>

  <article class="tl-row is-left">
    <a class="tl-card" href="/travels/xx" aria-label="走进：草原尽头的黄昏">
      <span class="tl-hook" aria-hidden="true"></span>   <!-- 环 + 卡扣 -->
      <div class="tl-hang" style="--theta: -2.2deg">
        <div class="tl-tilt">
          <div class="tl-face">
            <div class="tl-label"><span>TRAVEL · 呼伦贝尔</span><span>#01</span></div>
            <div class="tl-cover"><img src="…" alt=""></div>
            <h3 class="tl-title">草原尽头的黄昏</h3>
            <p class="tl-sub">2026 夏 · 4 天</p>
            <div class="tl-foot"><span>进入相册</span><span class="tl-dot">↗</span></div>
          </div>
        </div>
      </div>
    </a>
  </article>
</section>
~~~

### 7.2 关键尺寸表（推荐值）

| 项 | 值 | 备注 |
| --- | --- | --- |
| 卡片宽 | clamp(280px, 21vw, 340px)（1320 容器下 ≈300） | 300 是基准，字号按 calc(24px * var(--k)) 缩放，--k = W/300 |
| 卡片高 | 宽 × 1.37 | 内容超出时靠 clamp 行数，不要拉高卡片 |
| 内边距 | 20px | |
| 封面 | 宽 100% - 40px，aspect-ratio: 4 / 3，圆角 14px | 参考站是 1.12:1，旅行照用 4:3 更稳；竖图用 object-position: 50% 40% |
| 卡片圆角 | 24px | |
| 吊绳长 | 24 / 40 / 32 / 56 / 48px 循环 | 制造高低错落 |
| 行间距 | min-height: 1.16 × 卡高 + 吊绳 ≈ 470px | 卡与卡之间呼吸 **≥120px** |
| 中缝宽 | 160px | 绳 + 挂钩 + 摆动余量（±8° 时卡角横移 ≈ 41px） |
| 页面上下留白 | 上 120px / 下 160px | 参考站留白远大于常规页面 |
| 标题区到第一根吊绳 | 96px | |

### 7.3 中缝宽度必须复核

卡片绕顶部挂钩摆 θ 时，卡底横向位移 ≈ 卡高 × sin θ。卡高 410、θ=6° → 43px；加上 tilt 的 8° 视觉溢出，**中缝 160px** 才安全。若中缝收到 120px，大屏 hover 时卡角会压到绳或对侧卡片。

### 7.4 可访问性

- 卡片是 a 元素，整卡可点；aria-label 给「走进 {标题}：{旅行名}」。
- 绳、挂钩、虹彩层全部 aria-hidden="true"；年份用真实标题元素（h2）而不是纯装饰牌。
- 焦点环 2px solid var(--v4-clay)、offset 4px；键盘 focus 时保持卡片正立（倾斜归零）并抬升阴影，避免焦点落在「歪着的卡」上找不到边界。
- 8px 字号只用于**全大写、非关键**的元信息；正文最小 12px（参考站的 8px 在本项目要抬到 9~10px，中文更吃字高）。
- prefers-reduced-motion 全量降级（见 §4.4）。

### 7.5 中文排版注意（与参考站的关键差异）

- 参考站标题 letter-spacing: -1.32px (-0.055em) 是为英文大写字身收敛设计的；**中文不要负字距**，用 0，英文混排段可 -0.01em。
- 标题行高：英文 1.15，中文用 **1.3**；text-wrap: balance 避免最后一行孤字。
- 数字（日期、天数、序号）用 font-variant-numeric: tabular-nums，让纵向对齐。
- 标题用 serif，元信息用无衬线；同一张卡里**不要混三种字体**。
- 中英文之间手动留 1/4 空格或依赖 text-autospace（Safari 支持），不要用全角空格糊。

---

## 8. 不要做什么（具体反例）

1. **不要给每张卡跑一个 rAF 循环**做常驻旋转/漂浮。60 张卡 × 每帧写 transform = 掉帧；呼吸交给 CSS animation，tilt 只给 hover 的那一张。
2. **不要 perspective 小于 800px**，也不要 rotateX/Y 超过 ±8°。超过就是「网页 3D 廉价感」的教科书反面：卡被抓着角甩、文字被透视拉扯。
3. **不要 rotateZ 超过 ±4°**。参考站实测 ±2°，是「被风吹」；±8° 是「要掉了」。
4. **不要做大弧吊桥绳**（下垂超过宽度 5%），也不要用虚线/点线/手绘抖动虚线画绳。1~1.25px 实线、下垂 2%、灰——克制才高级。
5. **不要玻璃拟态堆叠**：backdrop-filter: blur(20px) 卡片 + 半透明 + 发光描边 + 紫色渐变，是 2021 年 Dribbble 味，和「纸片挂在线上」的物理隐喻直接冲突。
6. **不要加贴纸感装饰**：胶带、图钉、机票、邮戳、emoji 图钉、手写体 Wanderlust。时间线本身已经是一个隐喻，再加装饰就是噪声。
7. **不要用无限大幅摆动**（±6° 永久循环 3s）——晕动症、且像廉价 gif。呼吸幅度 ≤0.5°、周期 ≥9s。
8. **不要劫持滚动**做横向推进（方案 C 的常见翻车点）；不要 wheel 事件 preventDefault。
9. **不要一屏挂超过 6 张卡**。超过后必须换行/换段，否则绳变成挂满装饰的圣诞树。
10. **不要卡片宽度超过 380px 或做成 16:9 横卡**——失去「竖版纸片」的悬挂比例，挂起来像公告板。
11. **不要纯黑卡片 + 白描边**做暗色模式；用 #1B2229 面 + #2A333B 边。
12. **不要把 8px 全大写小字用在正文/关键信息**（参考站是装饰性标签，产品页要可读）。
13. **不要彩虹全息反光**铺满卡面。参考站的虹彩是付费组件的卖点，且只出现在 hover 的卡背；我们的阅读态保持哑光纸。

---

## 9. 验收清单

- [ ] 1600 / 1440 / 1280 / 1024 四档宽度下，中缝 ≥160px，卡片不互相压、不压绳、无横向滚动条。
- [ ] 静止时 4 张以上卡片角度不完全一致（-2.2°/+1.5°/-1.1°/+2.0° 循环），但差值 ≤3°。
- [ ] 鼠标扫过：卡片可见轻微摆动（1.5~3°），1.2s 内收敛，无抖动、无回弹过头。
- [ ] hover 单卡：tilt ≤ ±6°/±8°，translateZ ≤ 24px，阴影平滑过渡，不出现四角畸变。
- [ ] 键盘 Tab：每个卡片都有 2px 焦点环，焦点卡自动正立，可 Enter 进入。
- [ ] prefers-reduced-motion: reduce：无摆动、无入场位移、无 tilt，仅 150ms 淡入。
- [ ] 触屏（hover: none）：无 tilt、无伪 hover，点击直达详情。
- [ ] 20 / 100 条数据各测一次：滚动 60fps（DevTools Performance 无 long task > 50ms 堆叠），首屏图片 LCP < 2.5s。
- [ ] 暗色模式：卡片面 #1B2229、绳 #3A444C、对比度 ≥ 4.5:1。
- [ ] 卡片文案超长（标题 20 字 + 旅行名 15 字）：卡片高度不跳动，行数 clamp 2 行 + 省略。
- [ ] 无 backdrop-filter、无无限大幅动画、无 emoji 装饰（对照 §8 逐条自查）。

---

## 10. 落地顺序建议

1. **P0**：方案 B 的静态骨架（Grid 行 + 绳 + 挂钩 + 卡片排版），先把「纸片挂在线上的静态美」做对——80% 的观感在静止态就已经决定。
2. **P1**：静止角度错落 + 入场 stagger + hover 高光扫过；此时不写任何 JS 也能达到参考站 70% 的效果。
3. **P2**：指针 tilt（motion 的 useSpring）+ 呼吸动画 + reduced-motion 降级。
4. **P3**：年份牌挂在绳上的小交互（滚到该年时年份牌轻微摆动）、方案 A 的年度精选区块。

> 顺序原则：**先静态、后动效**。动效只能放大一个已经好看的版式；版式不对时，动效越多越廉价。
