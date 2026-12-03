/**
 * 打卡旗帜 + 庆祝粒子（纯 SVG / SMIL，不引入新依赖）
 * ============================================================================
 * 语义：某个城市/景点「已旅行过」（旅行 COMPLETED、计划块 done）时，
 * 在离线地图上插一面会动的旗帜，并放一次庆祝粒子 —— 参考「打卡」类产品的表达，
 * 但视觉用我们自己的 rose/sand 色阶与圆润形状，不照搬第三方素材。
 *
 * 动效说明：
 *  · 旗杆 + 旗面用 <animate> 从 0 长出来（升起），旗面轻微摆动；
 *  · 庆祝粒子用 <animateMotion> 向外扩散并淡出，一次性（时长 1.2s）；
 *  · 系统开启「减少动效」时整块退化为静态旗帜 + 一点光晕（reducedMotion 由调用方传入）。
 */
import type { CSSProperties } from 'react'

/** 庆祝粒子方向（固定序列，保证每次渲染一致、不会 hydration 抖动） */
const CONFETTI = [
  { dx: -26, dy: -30, r: 'var(--m-accent)' },
  { dx: -12, dy: -44, r: 'var(--m-accent-strong)' },
  { dx: 8, dy: -48, r: 'var(--m-sun, var(--m-accent))' },
  { dx: 26, dy: -34, r: 'var(--m-accent)' },
  { dx: 38, dy: -12, r: 'var(--m-accent-strong)' },
  { dx: -34, dy: -12, r: 'var(--m-sun, var(--m-accent))' },
  { dx: -20, dy: 6, r: 'var(--m-accent)' },
  { dx: 22, dy: 6, r: 'var(--m-accent-strong)' },
]

export function CheckInFlag({
  x,
  y,
  scale = 1,
  reducedMotion = false,
  celebrate = false,
}: {
  x: number
  y: number
  /** 与地图 viewBox 成比例缩放（城市级 1，聚焦视野可放大） */
  scale?: number
  reducedMotion?: boolean
  /** 是否放庆祝粒子（进入页面时一次性） */
  celebrate?: boolean
}) {
  const s = scale
  const style: CSSProperties = { transformOrigin: '0 0' }
  return (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'} style={style} aria-hidden="true" data-testid="checkin-flag">
      {/* 地面光晕 */}
      <circle r={18} fill="var(--m-accent)" opacity={0.16}>
        {!reducedMotion && (
          <animate attributeName="r" values="14;22;14" dur="2.6s" repeatCount="indefinite" />
        )}
      </circle>
      <circle r={6.5} fill="var(--m-accent-strong)" stroke="var(--m-surface-solid)" strokeWidth={2} />

      {/* 旗杆 */}
      <line x1={0} y1={-2} x2={0} y2={-34} stroke="var(--m-accent-strong)" strokeWidth={2.4} strokeLinecap="round">
        {!reducedMotion && (
          <animate attributeName="y2" values="-2;-34" dur="0.5s" fill="freeze" />
        )}
      </line>
      {/* 旗面：三角小旗，轻轻摆动 */}
      <path d="M1 -33 L20 -28 L1 -21 Z" fill="var(--m-accent-strong)" opacity={0.95}>
        {!reducedMotion && (
          <>
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 1 -27;-8 1 -27;0 1 -27"
              dur="1.8s"
              repeatCount="indefinite"
            />
            <animate attributeName="opacity" values="0;0.95" dur="0.4s" begin="0.35s" fill="freeze" />
          </>
        )}
      </path>

      {/* 一次性庆祝粒子 */}
      {celebrate && !reducedMotion && (
        <g data-testid="checkin-confetti">
        {CONFETTI.map((piece, index) => (
          <circle key={index} r={1.9} fill={piece.r} opacity={0}>
            <animateMotion
              dur="1.15s"
              begin="0.15s"
              fill="freeze"
              path={'M0 0 L' + piece.dx + ' ' + piece.dy}
              calcMode="spline"
              keySplines="0.2 0.8 0.3 1"
              keyPoints="0;1"
              keyTimes="0;1"
            />
            <animate attributeName="opacity" values="0;1;0" dur="1.15s" begin="0.15s" fill="freeze" />
          </circle>
        ))}
        </g>
      )}
    </g>
  )
}
