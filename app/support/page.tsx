import type { Metadata } from 'next'
import Link from 'next/link'
import { LifeBuoy, Mail, ShieldCheck, UserX } from 'lucide-react'
import { Icon } from '@/components/mobile/Icon'
import LegalShell from '@/components/legal/LegalShell'
import {
  CONTACT_EMAIL,
  LEGAL_PATHS,
  LEGAL_UPDATED_DATE,
  LEGAL_VERSION,
  OPERATOR_NAME,
  SUPPORT_FAQS,
  SUPPORT_SHORTCUTS,
} from '@/lib/legal'

/**
 * 帮助与支持页（/support）。
 *
 * App Store Connect 的「支持 URL」就是这一页，审核员会点开确认：
 *   · 有真实的联系方式（不是占位邮箱）；
 *   · 有账号注销路径说明（5.1.1(v) 的常见追问）；
 *   · 有 UGC 举报/屏蔽说明（1.2 的常见追问）。
 * 因此这三块都放在首屏可见位置，不折叠、不藏在二级菜单里。
 */
export const metadata: Metadata = {
  title: '帮助与支持',
  description: '甜途的常见问题、账号注销指引、举报与屏蔽说明，以及联系方式。',
  alternates: { canonical: LEGAL_PATHS.support },
}

export default function SupportPage() {
  return (
    <LegalShell
      eyebrow="甜途 · 帮助"
      title="帮助与支持"
      summary="遇到问题先看这里：账号注销、内容举报、数据导出与权限说明。找不到答案就直接发邮件给我们。"
      activeKey="support"
      version={LEGAL_VERSION}
      updatedDate={LEGAL_UPDATED_DATE}
    >
      {/* 首屏三块：联系方式 / 注销 / 举报 —— 审核与用户最常找的两件事 */}
      <div className="grid gap-3 sm:grid-cols-2">
        <a
          href={'mailto:' + CONTACT_EMAIL}
          className="flex items-start gap-3 rounded-[1.2rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)] transition hover:ring-[var(--ui-social-accent)]"
        >
          <Icon icon={Mail} size="md" tone="accent" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">联系我们</span>
            <span className="mt-1 block break-all text-xs text-[var(--ui-social-muted)]">{CONTACT_EMAIL}</span>
            <span className="mt-1 block text-[11px] text-[var(--ui-social-faint)]">15 个工作日内答复</span>
          </span>
        </a>

        <Link
          href={LEGAL_PATHS.privacy + '#delete-account'}
          className="flex items-start gap-3 rounded-[1.2rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)] transition hover:ring-[var(--ui-social-accent)]"
        >
          <Icon icon={UserX} size="md" tone="warning" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">注销账号</span>
            <span className="mt-1 block text-xs text-[var(--ui-social-muted)]">我的 → 账号设置 → 账号与安全 → 注销账号</span>
            <span className="mt-1 block text-[11px] text-[var(--ui-social-faint)]">App 内自助完成，无需联系客服</span>
          </span>
        </Link>

        <Link
          href={LEGAL_PATHS.terms + '#report'}
          className="flex items-start gap-3 rounded-[1.2rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)] transition hover:ring-[var(--ui-social-accent)]"
        >
          <Icon icon={ShieldCheck} size="md" tone="accent" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">举报与屏蔽</span>
            <span className="mt-1 block text-xs text-[var(--ui-social-muted)]">故事与评论均可举报，用户主页可屏蔽</span>
            <span className="mt-1 block text-[11px] text-[var(--ui-social-faint)]">24 小时内核查</span>
          </span>
        </Link>

        <div className="flex items-start gap-3 rounded-[1.2rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)]">
          <Icon icon={LifeBuoy} size="md" tone="warning" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">应用信息</span>
            <span className="mt-1 block text-xs text-[var(--ui-social-muted)]">{OPERATOR_NAME}</span>
            <span className="mt-1 block text-[11px] text-[var(--ui-social-faint)]">政策版本 {LEGAL_VERSION} · 更新于 2026-12-10</span>
          </span>
        </div>
      </div>

      <nav aria-label="自助入口" className="mt-5">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--ui-social-faint)]">常用入口</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {SUPPORT_SHORTCUTS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-[var(--ui-social-surface)] px-4 py-2.5 text-sm ring-1 ring-[var(--ui-social-line)] transition hover:ring-[var(--ui-social-accent)]"
            >
              <span className="font-medium">{item.label}</span>
              <span className="text-[11px] text-[var(--ui-social-faint)]">{item.description}</span>
            </Link>
          ))}
        </div>
      </nav>

      <section className="mt-8">
        <h2 className="text-base font-semibold sm:text-lg">常见问题</h2>
        <div className="mt-3 space-y-3">
          {SUPPORT_FAQS.map((faq) => (
            <details
              key={faq.id}
              id={faq.id}
              className="scroll-mt-24 rounded-[1.1rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)]"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
                {faq.question}
                <span aria-hidden="true" className="text-[var(--ui-social-faint)]">＋</span>
              </summary>
              <p className="mt-2 text-[13px] leading-7 text-[var(--ui-social-muted)]">{faq.answer}</p>
              {faq.link && (
                <Link
                  href={faq.link.href}
                  className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-[var(--ui-social-accent)] underline-offset-2 hover:underline"
                >
                  {faq.link.label}
                </Link>
              )}
            </details>
          ))}
        </div>
      </section>
    </LegalShell>
  )
}

export const dynamic = 'force-static'
