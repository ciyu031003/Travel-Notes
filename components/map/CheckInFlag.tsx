'use client'

import { useId } from 'react'

/**
 * 3D 打卡旗帜 + 庆祝特效（纯 SVG / SMIL，无第三方依赖）
 * ============================================================================
 * 设计目标（用户要求：每完成一次旅行，标记的城市/景点都要有 3D 打卡旗庆祝）：
 *  · 3D 感：旗面用双色渐变 + 高光条 + 波浪边缘，旗杆金属渐变 + 顶部圆球，
 *    地面椭圆阴影（随旗面摆动轻微缩放），读起来像插在地图上的实体小旗；
 *  · 动效：旗杆从地面升起 → 旗面展开并持续摆动 → 缎带轻摆；
 *  · 庆祝：进入时一次性放出彩带 + 星芒 + 粒子，向外扩散淡出；
 *  · 次数：同一地点去过多次时，旗旁挂「×N」小牌（叠加打卡，不覆盖）；
 *  · 无障碍：系统「减少动效」时全部退化为静态旗（保留 3D 光影，不放动画）。
 *
 * 渐变 id 用 useId 生成，避免同页多面旗子互相覆盖 defs（上次地图卡就踩过 id 冲突）。
 */

/** 庆祝粒子方向（固定序列，保证每次渲染一致） */
const CONFETTI = [
  { dx: -30, dy: -30, color: 'var(--m-accent)' },
  { dx: -14, dy: -46, color: 'var(--m-accent-strong)' },
  { dx: 6, dy: -52, color: 'var(--m-accent-soft)' },
  { dx: 26, dy: -38, color: 'var(--m-accent)' },
  { dx: 40, dy: -14, color: 'var(--m-accent-strong)' },
  { dx: -38, dy: -14, color: 'var(--m-accent-soft)' },
  { dx: -22, dy: 4, color: 'var(--m-accent)' },
  { dx: 24, dy: 4, color: 'var(--m-accent-strong)' },
]

export function CheckInFlag({
  x,
  y,
  scale = 1,
  reducedMotion = false,
  celebrate = false,
  count = 1,
}: {
  x: number
  y: number
  /** 与地图 viewBox 成比例缩放 */
  scale?: number
  reducedMotion?: boolean
  /** 是否放庆祝（进入页面时一次性） */
  celebrate?: boolean
  /** 同一地点打卡次数（≥2 时挂 ×N 小牌） */
  count?: number
}) {
  const rawId = useId()
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '')
  const fabricId = 'flag-fabric-' + uid
  const poleId = 'flag-pole-' + uid
  const shineId = 'flag-shine-' + uid
  const shadowId = 'flag-shadow-' + uid

  return (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'} aria-hidden="true" data-testid="checkin-flag">
      <defs>
        <linearGradient id={fabricId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--m-accent)" />
          <stop offset="55%" stopColor="var(--m-accent-strong)" />
          <stop offset="100%" stopColor="var(--m-accent-strong)" stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id={poleId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--m-surface-solid)" />
          <stop offset="45%" stopColor="var(--m-accent-strong)" />
          <stop offset="100%" stopColor="var(--m-accent-strong)" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id={shineId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--m-on-accent)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--m-on-accent)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={shadowId}>
          <stop offset="0%" stopColor="var(--m-accent-strong)" stopOpacity="0.34" />
          <stop offset="100%" stopColor="var(--m-accent-strong)" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 地面：3D 阴影 + 落点光环 */}
      <ellipse cx="0" cy="2" rx="17" ry="6" fill={'url(#' + shadowId + ')'} />
      <circle r={7} fill="var(--m-accent-strong)" stroke="var(--m-surface-solid)" strokeWidth={2} />

      {/* 旗杆：金属渐变 + 顶部圆球；从地面升起 */}
      <g>
        <rect x={-1.6} y={-36} width={3.2} height={37} rx={1.6} fill={'url(#' + poleId + ')'}>
          {!reducedMotion && <animate attributeName="y" values={-2 + ';-36'} dur="0.45s" fill="freeze" />}
          {!reducedMotion && (
            <animate attributeName="height" values={'2;38'} dur="0.45s" fill="freeze" />
          )}
        </rect>
        <circle cx={0} cy={-37.5} r={2.6} fill="var(--m-accent-strong)" />
      </g>

      {/* 旗面：波浪边缘的三段式渐变旗（3D 感来自光影 + 透视收缩） */}
      <g transform="translate(1 -35)">
        <g>
          {!reducedMotion && (
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="-4 0 12;3 0 12;-4 0 12"
              dur="2.4s"
              repeatCount="indefinite"
            />
          )}
          <path
            d="M0 0 C7 -2.4 14 -0.6 22 -3.2 L22 12.6 C14 10 7 8.2 0 10.6 Z"
            fill={'url(#' + fabricId + ')'}
          >
            {!reducedMotion && (
              <animate attributeName="opacity" values="0;1" dur="0.35s" begin="0.3s" fill="freeze" />
            )}
          </path>
          {/* 高光条：让平面旗面有布料反光 */}
          <path d="M2 2.2 C8 0.6 14 1.8 20 -0.2 L20 4.2 C14 6 8 4.8 2 6.4 Z" fill={'url(#' + shineId + ')'} opacity={0.85} />
          {/* 旗面暗部：右侧透视收边 */}
          <path d="M22 -3.2 L22 12.6 C20 12 19.4 8 19.8 4.6 C20.2 1.4 21 -0.6 22 -3.2 Z" fill="var(--m-accent-strong)" opacity={0.45} />
        </g>
      </g>

      {/* 缎带：旗顶两条细带轻摆，增强庆祝感 */}
      <g transform="translate(0 -36)" opacity={0.9}>
        <path d="M0 0 C6 4 10 8 14 14" stroke="var(--m-accent)" strokeWidth={1.6} fill="none" strokeLinecap="round">
          {!reducedMotion && (
            <animateTransform attributeName="transform" type="rotate" values="-6 0 0;6 0 0;-6 0 0" dur="1.6s" repeatCount="indefinite" />
          )}
        </path>
        <path d="M0 0 C-5 5 -8 10 -10 16" stroke="var(--m-accent-soft)" strokeWidth={1.4} fill="none" strokeLinecap="round">
          {!reducedMotion && (
            <animateTransform attributeName="transform" type="rotate" values="5 0 0;-5 0 0;5 0 0" dur="1.9s" repeatCount="indefinite" />
          )}
        </path>
      </g>

      {/* ×N：同一地点多次打卡（叠加，不覆盖） */}
      {count > 1 && (
        <g transform="translate(9 -24)">
          <rect x={0} y={0} width={15} height={9} rx={4.5} fill="var(--m-accent-strong)" />
          <text x={7.5} y={6.6} textAnchor="middle" fontSize={6.4} fontWeight={700} fill="var(--m-on-accent)">
            {'×' + count}
          </text>
        </g>
      )}

      {/* 一次性庆祝：彩带 + 星芒 + 粒子（向外扩散淡出） */}
      {celebrate && !reducedMotion && (
        <g data-testid="checkin-confetti">
          {CONFETTI.map((piece, index) => (
            <circle key={index} r={1.8} fill={piece.color} opacity={0}>
              <animateMotion
                dur="1.2s"
                begin="0.12s"
                fill="freeze"
                path={'M0 0 L' + piece.dx + ' ' + piece.dy}
                calcMode="spline"
                keySplines="0.2 0.8 0.3 1"
                keyPoints="0;1"
                keyTimes="0;1"
              />
              <animate attributeName="opacity" values="0;1;0" dur="1.2s" begin="0.12s" fill="freeze" />
            </circle>
          ))}
          {[0, 1, 2].map((index) => (
            <path
              key={'star-' + index}
              d="M0 -4 L1.3 -1.3 L4 0 L1.3 1.3 L0 4 L-1.3 1.3 L-4 0 L-1.3 -1.3 Z"
              fill="var(--m-accent-soft)"
              opacity={0}
              transform={'translate(' + (index - 1) * 16 + ' -30)'}
            >
              <animate attributeName="opacity" values="0;1;0" dur="0.9s" begin={0.18 + index * 0.12 + 's'} fill="freeze" />
              <animateTransform
                attributeName="transform"
                type="translate"
                values={'0 0;' + (index - 1) * 16 + ' -34;' + (index - 1) * 22 + ' -48' + (index === 1 ? ';' : '')}
                dur="1.1s"
                begin={0.18 + index * 0.12 + 's'}
                fill="freeze"
              />
            </path>
          ))}
        </g>
      )}
    </g>
  )
}
