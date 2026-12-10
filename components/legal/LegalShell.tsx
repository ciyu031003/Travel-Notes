import Link from 'next/link'
import { ArrowLeft, Heart, Mail } from 'lucide-react'
import { Icon } from '@/components/mobile/Icon'
import IcpLicense from '@/components/IcpLicense'
import {
  CONTACT_EMAIL,
  LEGAL_LINKS,
  OPERATOR_NAME,
  formatLegalDate,
  type LegalPathKey,
} from '@/lib/legal'

/**
 * 法律类页面（隐私政策 / 用户协议 / 帮助与支持）的公共外壳。
 *
 * 为什么单独抽一层：
 *   · 这三页要能被未登录的访客（包括 App Store 审核员）直接打开，因此不能复用
 *     「我的 → 账号设置」那种登录后才进得去的移动壳；这里只依赖全局 LayoutContent，
 *     桌面端有 Navbar/Footer，移动端有底部 tab；
 *   · App Store 与中国 APP 备案都会核对「版本号 + 生效日期 + 联系方式 + 备案号」是否齐全，
 *     这些必须每页都出现，抽到外壳里才不会漏。
 *
 * 服务端组件：正文是构建期静态内容，静态壳（www/）里同样可用，不依赖任何网络请求。
 */
export default function LegalShell({
  eyebrow,
  title,
  summary,
  activeKey,
  version,
  updatedDate,
  children,
}: {
  eyebrow: string
  title: string
  summary?: string
  /** 当前页面对应的 key，用于高亮同组链接 */
  activeKey: LegalPathKey
  version: string
  updatedDate: string
  children: React.ReactNode
}) {
  return (
    <div className="min-h-dvh bg-[var(--ui-social-bg)] text-[var(--ui-social-text)]">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[280px] bg-[radial-gradient(55%_60%_at_50%_-10%,rgba(232,179,106,0.10),transparent_65%)]" />

      <div className="relative mx-auto max-w-3xl px-4 py-6 pb-[calc(96px+env(safe-area-inset-bottom))] sm:px-6 md:pb-16">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-1 text-sm text-[var(--ui-social-muted)] transition hover:text-[var(--ui-social-text)]"
        >
          <Icon icon={ArrowLeft} size="sm" />
          返回甜途
        </Link>

        <header className="mt-3">
          <p className="text-[11px] uppercase tracking-[0.18em] text-[var(--ui-social-accent)]">{eyebrow}</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          {summary && (
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--ui-social-muted)]">{summary}</p>
          )}
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ui-social-faint)]">
            <span>版本 {version}</span>
            <span aria-hidden="true">·</span>
            <span>最近更新：{formatLegalDate(updatedDate)}</span>
            <span aria-hidden="true">·</span>
            <span>适用：甜途 App（iOS / Android）与 Web</span>
          </p>
        </header>

        <nav aria-label="法律文档" className="mt-6 flex flex-wrap gap-2">
          {LEGAL_LINKS.map((item) => {
            const active = item.key === activeKey
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={
                  'inline-flex min-h-11 items-center rounded-full px-4 text-sm transition ' +
                  (active
                    ? 'bg-[var(--ui-social-accent-soft)] font-semibold text-[var(--ui-social-accent)]'
                    : 'bg-[var(--ui-social-surface)] text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)] hover:text-[var(--ui-social-text)]')
                }
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <main className="mt-6">{children}</main>

        <footer className="mt-12 rounded-[1.4rem] bg-[var(--ui-social-surface)] p-5 text-xs leading-relaxed text-[var(--ui-social-muted)] ring-1 ring-[var(--ui-social-line)]">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ui-social-text)]">
            <Icon icon={Heart} size="sm" className="text-[var(--ui-social-accent)]" />
            {OPERATOR_NAME}
          </p>
          <p className="mt-2 flex items-center gap-1.5">
            <Icon icon={Mail} size="sm" />
            <a
              href={'mailto:' + CONTACT_EMAIL}
              className="underline-offset-2 transition hover:text-[var(--ui-social-accent)] hover:underline"
            >
              {CONTACT_EMAIL}
            </a>
          </p>
          <div className="mt-4 border-t border-[var(--ui-social-line)] pt-3">
            <IcpLicense
              className="text-[11px] text-[var(--ui-social-faint)]"
              numberClassName="text-[var(--ui-social-muted)] hover:text-[var(--ui-social-accent)]"
              linkClassName="text-[var(--ui-social-faint)] hover:text-[var(--ui-social-accent)]"
            />
          </div>
        </footer>
      </div>
    </div>
  )
}
