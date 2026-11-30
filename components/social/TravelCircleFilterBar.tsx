'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Icon } from '@/components/mobile/Icon'
import { cn } from '@/lib/utils'
import { hapticSelection } from '@/lib/mobile/haptics'
import { NAV_ICON, Sparkles, Users, travelTypeIconOf } from '@/lib/mobile/icon-system'
import '@/components/social/travel-circle-filter.css'

/**
 * 旅行圈顶部筛选坞（C · 2026-12-01 高保真重做）
 * ----------------------------------------------------------------------------
 * 旧版是两块 SegmentedControl + 一排 chips 平铺，层次讲不清：
 * 「来源」和「排序」视觉权重一样，「同行关系」又像第三块标签墙，滚动时整块消失。
 *
 * 现在按「一级来源 → 二级排序 → 三级分类」重排成一座吸顶玻璃坞：
 *   ① 全部用户 / 我关注的  —— 一级来源，胶囊滑块（motion 弹簧，滑块随选中项滑）
 *   ② 推荐 / 最新 / 热门    —— 二级排序，文字 tab + layoutId 药丸指示器；
 *                              「我关注的」下取数不支持排序，原位换成一行说明（不留假控件）
 *   ③ 全部 / 独旅 / 与TA …  —— 同行关系，横向滑动，两侧按滚动位置渐隐
 *
 * 三条实现约束：
 *   · 吸顶：IntersectionObserver 监听上方 1px 哨兵，贴顶后抬高阴影/描边（比 scroll 监听便宜）；
 *   · 动效：全部走 motion-tokens（--motion-*），prefers-reduced-motion 下位移/弹簧归零；
 *   · 无障碍：来源/排序是 tablist + aria-selected，分类是 group + aria-pressed，命中区 ≥ 40px。
 *
 * 取数语义不变：只把三件事（scope / sort / travelType）往外抛，请求仍由 TravelCircleFeed 发。
 */

/** 一级来源（API：tab=latest|recommended|hot 走全站，tab=following 走关注流） */
export const CIRCLE_SCOPES = [
  { key: 'all', label: '全部用户', icon: NAV_ICON.circle },
  { key: 'following', label: '我关注的', icon: Users },
] as const

/** 二级排序（仅在「全部用户」下有效） */
export const CIRCLE_SORTS = [
  { key: 'recommended', label: '推荐' },
  { key: 'latest', label: '最新' },
  { key: 'hot', label: '热门' },
] as const

/**
 * 同行关系（真实筛选：travelType 透传给 /api/social/posts，空 key = 全部）。
 * 注意：这里只放真实生效的筛选项，不再放「海边/周末」这类装饰性话题。
 */
export const CIRCLE_TYPES: ReadonlyArray<{ key: string; label: string }> = [
  { key: '', label: '全部' },
  { key: 'ALONE', label: '独旅' },
  { key: 'COUPLE', label: '与TA' },
  { key: 'FAMILY', label: '与家人' },
  { key: 'FRIENDS', label: '与朋友' },
  { key: 'BFF', label: '与闺蜜' },
  { key: 'GROUP', label: '结伴' },
]

export type CircleScope = 'all' | 'following'

export interface TravelCircleFilterBarProps {
  scope: CircleScope
  sort: string
  travelType: string
  onScopeChange: (scope: CircleScope) => void
  onSortChange: (sort: string) => void
  onTypeChange: (travelType: string) => void
  className?: string
}

export default function TravelCircleFilterBar({
  scope,
  sort,
  travelType,
  onScopeChange,
  onSortChange,
  onTypeChange,
  className,
}: TravelCircleFilterBarProps) {
  const reduceMotion = useReducedMotion()
  const scopeIndex = scope === 'following' ? 1 : 0
  const [stuck, setStuck] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const stripRef = useRef<HTMLDivElement | null>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  /** 贴顶状态：哨兵离开视口（且是从上方离开）即认为筛选坞吸住了 */
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      ([entry]) => {
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0)
      },
      { threshold: 0 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  /** 横向滚动渐隐：只在「这一侧还有内容」时给出 28px 的遮罩淡出 */
  const measureEdges = useCallback(() => {
    const el = stripRef.current
    if (!el) return
    const start = el.scrollLeft <= 2
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [])

  useEffect(() => {
    measureEdges()
    const el = stripRef.current
    if (!el) return
    el.addEventListener('scroll', measureEdges, { passive: true })
    window.addEventListener('resize', measureEdges)
    return () => {
      el.removeEventListener('scroll', measureEdges)
      window.removeEventListener('resize', measureEdges)
    }
  }, [measureEdges])

  // 分类栏宽度随选中项/断点变化（桌面单行布局），重新量一次边缘
  useEffect(() => {
    measureEdges()
  }, [measureEdges, travelType])

  const spring = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 480, damping: 40, mass: 0.7 }

  return (
    <>
      {/*
        吸顶实现要点：哨兵与坞必须是页面内容容器的**直接子节点**。
        若再包一层只有坞高的 wrapper，sticky 会被 clamp 在父盒子里（贴不住顶）——
        这里刻意用 fragment，让坞的包含块是整页内容区。
      */}
      <div ref={sentinelRef} aria-hidden="true" className="tcf-sentinel" />

      <div className={cn('tcf-dock', className)} data-stuck={stuck ? '1' : '0'}>
        <div className="tcf-panel">
          {/* ① 一级来源：全部用户 / 我关注的 */}
          <div className="tcf-source" role="tablist" aria-label="内容来源">
            <motion.span
              aria-hidden="true"
              className="tcf-source-thumb"
              initial={false}
              animate={{ x: scopeIndex * 100 + '%' }}
              transition={spring}
            />
            {CIRCLE_SCOPES.map((item) => {
              const active = scope === item.key
              return (
                <button
                  key={item.key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  className={cn('tcf-source-item', active && 'is-active')}
                  onClick={() => {
                    if (active) return
                    void hapticSelection()
                    onScopeChange(item.key)
                  }}
                >
                  <Icon icon={item.icon} size="sm" />
                  <span className="tcf-source-label">{item.label}</span>
                </button>
              )
            })}
          </div>

          {/* ② 二级排序：推荐 / 最新 / 热门（关注流下不支持排序，改成一行说明） */}
          <div className={cn('tcf-sort-row', scope === 'following' && 'is-static')}>
            <span className="tcf-sort-caption">排序</span>
            {scope === 'all' ? (
              <div className="tcf-sort" role="tablist" aria-label="排序方式">
                {CIRCLE_SORTS.map((item) => {
                  const active = sort === item.key
                  return (
                    <button
                      key={item.key}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      className={cn('tcf-sort-item', active && 'is-active')}
                      onClick={() => {
                        if (active) return
                        void hapticSelection()
                        onSortChange(item.key)
                      }}
                    >
                      {active && (
                        <motion.span
                          aria-hidden="true"
                          layoutId="tcf-sort-pill"
                          className="tcf-sort-pill"
                          transition={spring}
                        />
                      )}
                      <span className="tcf-sort-label">{item.label}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <motion.p
                className="tcf-sort-note"
                initial={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                关注动态按更新时间排列
              </motion.p>
            )}
          </div>

          {/* ③ 三级分类：同行关系（横向滑动 + 两侧渐隐） */}
          <div
            className="tcf-strip-wrap"
            data-edge-start={edges.start ? '1' : '0'}
            data-edge-end={edges.end ? '1' : '0'}
          >
            <div ref={stripRef} className="tcf-strip" role="group" aria-label="同行关系">
              {CIRCLE_TYPES.map((item) => {
                const active = travelType === item.key
                return (
                  <button
                    key={item.key || 'all'}
                    type="button"
                    aria-pressed={active}
                    className={cn('tcf-chip', active && 'is-active')}
                    onClick={() => {
                      if (active) return
                      void hapticSelection()
                      onTypeChange(item.key)
                    }}
                  >
                    <Icon icon={item.key ? travelTypeIconOf(item.key) : Sparkles} size="sm" />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
