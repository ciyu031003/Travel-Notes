'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { CountUp } from '@/components/motion/CountUp'
import { MarqueeStrip } from '@/components/motion/MarqueeStrip'
import { RevealOnScroll } from '@/components/motion/RevealOnScroll'
import { SpotlightCard } from '@/components/motion/SpotlightCard'
import { StackCards } from '@/components/motion/StackCards'
import { TiltCard } from '@/components/motion/TiltCard'

/**
 * 动效原语预览台（/dev/ui/motion-preview，仅开发环境）
 * ---------------------------------------------------------------------------
 * 目的：六个原语各自一个 demo + 降级开关，截图/手测都用这一页：
 *   · 亮/暗切换（改 html.dark，和真实主题同一条路径）；
 *   · 「低端机」开关（改 html.low-end，模拟 app/layout.tsx 的能力探测结果）；
 *   · reduce-motion 无法用 JS 伪造 —— 用 DevTools Rendering 面板或 Playwright 的
 *     reducedMotion: 'reduce' 打开本页，同一页即可验证全量静止。
 *
 * 页面不接业务、不请求接口，纯本地状态。
 */

type SectionProps = { title: string; note?: string; children: ReactNode; id?: string }

function Section({ title, note, children, id }: SectionProps) {
  return (
    <section className="mt-8" id={id}>
      <h2 className="text-[15px] font-bold text-[var(--m-text)]">{title}</h2>
      {note ? <p className="mt-1 text-[11px] leading-[1.7] text-[var(--m-muted)]">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** demo 用的纸片卡：颜色/圆角全部走 token，不在 tsx 里写裸色值 */
function DemoCard({ eyebrow, title, sub, glyph }: { eyebrow: string; title: string; sub: string; glyph?: string }) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[20px] border border-[var(--m-line)] bg-[var(--m-surface-2)] p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--m-muted)]">{eyebrow}</span>
        {glyph ? (
          <span aria-hidden="true" className="text-[18px] leading-none text-[var(--m-accent)]">
            {glyph}
          </span>
        ) : null}
      </div>
      <p className="mt-6 text-[18px] font-semibold leading-[1.35] text-[var(--m-text)]">{title}</p>
      <p className="mt-1 text-[13px] leading-5 text-[var(--m-muted)]">{sub}</p>
    </div>
  )
}

const STACK_ITEMS = [
  {
    key: 'travel',
    node: (
      <DemoCard eyebrow="TRAVEL" title="草原尽头的黄昏" sub="2026 夏 · 呼伦贝尔 · 4 天" glyph="↗" />
    ),
  },
  {
    key: 'plan',
    node: <DemoCard eyebrow="PLAN" title="国庆 · 帕米尔环线" sub="待出发 · 3 段行程" glyph="·" />,
  },
  {
    key: 'album',
    node: <DemoCard eyebrow="ALBUM" title="北疆的十二天" sub="286 张照片 · 已归档" glyph="·" />,
  },
]

const MARQUEE_CHIPS = ['新疆 · 独库公路', '广东 · 广州', '浙江 · 杭州', '福建 · 厦门', '新疆 · 喀什', '青海 · 青海湖', '云南 · 大理']

const REVEAL_BLOCKS = [
  { delay: 0, title: '第一块 · delay 0', note: '进入视口时才上浮 12px + 淡入，播完就 unobserve。' },
  { delay: 60, title: '第二块 · delay 60ms', note: '同屏三块错峰 0/60/120ms，节奏像列表依次"落位"。' },
  { delay: 120, title: '第三块 · delay 120ms', note: 'reduce-motion 下三块直接可见，不设隐藏属性。' },
]

export default function MotionPreview() {
  const [dark, setDark] = useState(false)
  const [lowEnd, setLowEnd] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  // 低端机模拟：只加/去 class，走的是和 app/layout.tsx 能力探测同一条 CSS/JS 分支
  useEffect(() => {
    const rootEl = document.documentElement
    const initial = rootEl.classList.contains('low-end')
    rootEl.classList.toggle('low-end', lowEnd || initial)
    return () => {
      rootEl.classList.toggle('low-end', initial)
    }
  }, [lowEnd])

  return (
    <main
      className="min-h-dvh w-full bg-[var(--m-bg)] pb-20 text-[var(--m-text)]"
      data-preview="motion-bits"
    >
      <header className="sticky top-0 z-30 border-b border-[var(--m-line)] bg-[var(--m-bg)]/92 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[430px] items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[18px] font-bold">动效原语预览</h1>
            <p className="mt-0.5 text-[11px] text-[var(--m-muted)]">Tilt / Spotlight / CountUp / Reveal / Stack / Marquee</p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              onClick={() => setLowEnd((v) => !v)}
              className="rounded-[10px] border border-[var(--m-line)] bg-[var(--m-surface-2)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--m-text)]"
              data-testid="toggle-lowend"
              aria-pressed={lowEnd}
            >
              {lowEnd ? '低端机 ✓' : '低端机'}
            </button>
            <button
              type="button"
              onClick={() => setDark((v) => !v)}
              className="rounded-[10px] border border-[var(--m-line)] bg-[var(--m-surface-2)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--m-text)]"
              data-testid="toggle-dark"
              aria-pressed={dark}
            >
              {dark ? '亮色' : '暗色'}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[430px] px-4 pt-4">
        <p className="text-[13px] leading-5 text-[var(--m-muted)]">
          六个原语都是自己写的（形状参考 Aceternity / React Bits，不引库）：只动 transform / opacity、时长走
          motion token、触屏与 reduce-motion 全部降级。桌面鼠标可试 tilt 与光斑，触屏请按住卡片试长按光斑。
        </p>

        <Section
          id="tilt"
          title="1 · TiltCard"
          note="鼠标在卡面移动 → ±6° 倾斜 + 指针高光；触屏 / reduce-motion / 低端机不倾斜。点击有 onPress 回调。"
        >
          <div data-demo="tilt">
            <TiltCard
              className="block"
              maxTilt={6}
              glare
              onPress={() => setSelected('tilt')}
              aria-label="示例卡：草原尽头的黄昏"
            >
              <DemoCard eyebrow="TILT · HOVER ME" title="草原尽头的黄昏" sub="指针移动时卡面跟着转，高光落在指针处" glyph="↗" />
            </TiltCard>
            <p className="mt-2 text-[11px] text-[var(--m-muted)]" aria-live="polite" data-testid="tilt-result">
              {selected === 'tilt' ? '已触发 onPress（点击 / 回车 / 空格）' : '点一下卡片试试 onPress'}
            </p>
          </div>
        </Section>

        <Section
          id="spotlight"
          title="2 · SpotlightCard"
          note="指针坐标写 --mb-spot-x/y，光斑是 CSS radial-gradient（radius=280）；触屏长按 450ms 才出现；低端机关闭。"
        >
          <div data-demo="spotlight">
            <SpotlightCard
              className="rounded-[20px] border border-[var(--m-line)] bg-[var(--m-surface)] p-4"
              spotlight
              radius={280}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--m-muted)]">
                  SPOTLIGHT
                </span>
                <span className="text-[11px] text-[var(--m-muted)]">radius 280</span>
              </div>
              <p className="mt-4 text-[16px] font-semibold leading-[1.4] text-[var(--m-text)]">把指针移到卡片上</p>
              <p className="mt-1 text-[13px] leading-5 text-[var(--m-muted)]">
                光斑跟着指针走，离开淡出；触屏上按住不放 450ms 才点亮。
              </p>
            </SpotlightCard>
          </div>
        </Section>

        <Section
          id="countup"
          title="3 · CountUp"
          note="rAF + easeOutCubic（900ms）；SSR 首帧直接是终值；reduce-motion 直接显示终值；卸载即 cancelAnimationFrame。"
        >
          <div data-demo="countup" className="grid grid-cols-3 gap-2.5">
            {[
              { label: '旅行', value: 42, suffix: '次' },
              { label: '记录', value: 128, suffix: '篇' },
              { label: '照片', value: 1360, suffix: '张' },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface)] px-3 py-3 text-center"
              >
                <div className="text-[24px] font-bold leading-[1.1] text-[var(--m-text)]">
                  <CountUp value={item.value} durationMs={900} />
                </div>
                <div className="mt-1 text-[11px] text-[var(--m-muted)]">
                  {item.label} · {item.suffix}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2.5 rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface-2)] px-3 py-2.5 text-[13px] text-[var(--m-text)]">
            带 format 的金额：
            <CountUp
              className="ml-1 font-semibold"
              value={1280}
              durationMs={900}
              format={(n) => '¥ ' + Math.round(n).toLocaleString('en-US')}
            />
          </div>
        </Section>

        <Section
          id="stack"
          title="4 · StackCards"
          note="3 层堆叠：±3° + 每层 8px 偏移 + 缩放递减；只有最上层可点/可聚焦，Enter/Space 与点击同路径。"
        >
          <div data-demo="stack">
            <StackCards items={STACK_ITEMS} maxVisible={3} onSelect={(key) => setSelected(key)} ariaLabel="最近的空间模块" />
            <p className="mt-2 text-[11px] text-[var(--m-muted)]" aria-live="polite" data-testid="stack-result">
              {selected && selected !== 'tilt' ? '已选择：' + selected : '点最上层卡片，回调 onSelect(key)'}
            </p>
          </div>
        </Section>

        <Section
          id="marquee"
          title="5 · MarqueeStrip"
          note="纯 CSS 一个轨道两份内容，0 → -50% 无缝循环；hover / focus 暂停；reduce-motion 与低端机静止且可横向拖动。"
        >
          <div data-demo="marquee" className="space-y-2.5">
            <MarqueeStrip speed="normal" fade>
              {MARQUEE_CHIPS.map((name) => (
                <span
                  key={name}
                  className="whitespace-nowrap rounded-full border border-[var(--m-line)] bg-[var(--m-surface-2)] px-3 py-1.5 text-[13px] text-[var(--m-text)]"
                >
                  {name}
                </span>
              ))}
            </MarqueeStrip>
            <MarqueeStrip speed="slow" fade={false}>
              {MARQUEE_CHIPS.map((name) => (
                <span
                  key={'slow-' + name}
                  className="whitespace-nowrap rounded-full border border-[var(--m-line)] bg-[var(--m-surface-2)] px-3 py-1.5 text-[11px] text-[var(--m-muted)]"
                >
                  {name}
                </span>
              ))}
            </MarqueeStrip>
            <p className="text-[11px] text-[var(--m-muted)]">上：normal + fade；下：slow + 无渐隐</p>
          </div>
        </Section>

        <div className="mt-10 rounded-[12px] border border-dashed border-[var(--m-line)] px-4 py-6 text-center">
          <p className="text-[13px] leading-5 text-[var(--m-muted)]">↓ 继续往下滚：下面三块由 RevealOnScroll 接管</p>
        </div>

        <Section
          id="reveal"
          title="6 · RevealOnScroll"
          note="IntersectionObserver（threshold 0.15 / rootMargin -8%）+ CSS transition，不用 framer-motion；once 播完即 unobserve。"
        >
          <div data-demo="reveal" className="space-y-2.5">
            {REVEAL_BLOCKS.map((block) => (
              <RevealOnScroll key={block.title} delay={block.delay} y={12} once>
                <div className="rounded-[12px] border border-[var(--m-line)] bg-[var(--m-surface)] px-4 py-3.5">
                  <p className="text-[15px] font-semibold text-[var(--m-text)]">{block.title}</p>
                  <p className="mt-1 text-[11px] leading-[1.7] text-[var(--m-muted)]">{block.note}</p>
                </div>
              </RevealOnScroll>
            ))}
          </div>
        </Section>

        <footer className="mt-10 border-t border-[var(--m-line)] pt-4 text-[11px] leading-5 text-[var(--m-muted)]">
          <p>{'· reduce-motion 验证：用 Playwright reducedMotion: \'reduce\' 打开本页，或 DevTools → Rendering → Emulate CSS media feature。'}</p>
          <p>· 低端机模拟：右上「低端机」按钮 = html.low-end（和 app/layout.tsx 的能力探测同一条分支）。</p>
          <p>· 样式全部在 app/motion-bits.css（class 前缀 .mb-），组件内不写裸色值/渐变；时长取 --motion-*。</p>
        </footer>
      </div>
    </main>
  )
}
