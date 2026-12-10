import LegalShell from './LegalShell'
import { formatLegalDate, type LegalDocument } from '@/lib/legal'

/**
 * 法律文档正文渲染器（隐私政策 / 用户协议共用）。
 *
 * 正文来自 lib/legal.ts 的结构化数据 —— 这样「版本号 / 生效日期 / SDK 清单」
 * 只有一处事实源，页面渲染、单测与 App Store 后台填报口径不会漂。
 *
 * 目录放在正文之前：Apple 审核员与国内备案核验都会直接跳到「信息收集」「注销账号」
 * 这两节，给锚点比给一长串滚动条友好。
 */
export default function LegalDoc({ doc }: { doc: LegalDocument }) {
  return (
    <LegalShell
      eyebrow={doc.key === 'privacy' ? '甜途 · 隐私' : '甜途 · 条款'}
      title={doc.title}
      summary={doc.summary}
      activeKey={doc.key}
      version={doc.version}
      updatedDate={doc.updatedDate}
    >
      <p className="rounded-[1rem] bg-[var(--ui-social-accent-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--ui-social-accent)]">
        生效日期：{formatLegalDate(doc.effectiveDate)}
        <span className="mx-2" aria-hidden="true">·</span>
        最近更新：{formatLegalDate(doc.updatedDate)}
        <span className="mx-2" aria-hidden="true">·</span>
        版本 {doc.version}
      </p>

      <nav aria-label="目录" className="mt-5 rounded-[1.2rem] bg-[var(--ui-social-surface)] p-4 ring-1 ring-[var(--ui-social-line)]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--ui-social-faint)]">目录</p>
        <ol className="mt-2 grid gap-1 sm:grid-cols-2">
          {doc.sections.map((section) => (
            <li key={section.id}>
              <a
                href={'#' + section.id}
                className="block rounded-lg px-2 py-1.5 text-[13px] text-[var(--ui-social-muted)] transition hover:bg-[var(--ui-social-accent-soft)] hover:text-[var(--ui-social-accent)]"
              >
                {section.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-6 space-y-8">
        {doc.sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-24">
            <h2 className="text-base font-semibold sm:text-lg">{section.title}</h2>

            {section.paragraphs?.map((p, i) => (
              <p key={i} className="mt-3 text-[14px] leading-7 text-[var(--ui-social-text)]">
                {p}
              </p>
            ))}

            {section.bullets && section.bullets.length > 0 && (
              <ul className="mt-3 space-y-2">
                {section.bullets.map((b, i) => (
                  <li key={i} className="flex gap-2 text-[14px] leading-7 text-[var(--ui-social-text)]">
                    <span aria-hidden="true" className="mt-[11px] h-1 w-1 shrink-0 rounded-full bg-[var(--ui-social-accent)]" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}

            {section.table && (
              <div className="mt-4 overflow-hidden rounded-[1rem] ring-1 ring-[var(--ui-social-line)]">
                {section.table.caption && (
                  <p className="bg-[var(--ui-social-surface)] px-4 py-2 text-[11px] uppercase tracking-[0.14em] text-[var(--ui-social-faint)]">
                    {section.table.caption}
                  </p>
                )}
                {/* 横向滚动而不是压缩列宽：手机上五列的 SDK 清单压扁后完全不可读 */}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="bg-[var(--ui-social-accent-soft)]">
                        {section.table.headers.map((h) => (
                          <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold text-[var(--ui-social-accent)]">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, ri) => (
                        <tr key={ri} className="border-t border-[var(--ui-social-line)] align-top odd:bg-[var(--ui-social-bg)] even:bg-[var(--ui-social-surface)]">
                          {row.map((cell, ci) => (
                            <td key={ci} className="px-3 py-2.5 leading-6 text-[var(--ui-social-text)]">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
    </LegalShell>
  )
}
