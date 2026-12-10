import { describe, expect, it } from 'vitest'
import {
  CONTACT_EMAIL,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_PATHS,
  LEGAL_UPDATED_DATE,
  LEGAL_VERSION,
  PRIVACY_DOC,
  TERMS_DOC,
} from '@/lib/legal'

describe('法律文本（App Store / 国内备案）', () => {
  it('隐私政策必须包含信息收集、共享、注销、联系等章节', () => {
    const ids = PRIVACY_DOC.sections.map((s) => s.id)
    for (const id of ['collect', 'share', 'rights', 'delete-account', 'contact']) {
      expect(ids).toContain(id)
    }
  })

  it('用户协议必须包含账号、内容、行为规范、举报与终止', () => {
    const ids = TERMS_DOC.sections.map((s) => s.id)
    for (const id of ['account', 'content', 'conduct', 'report', 'termination']) {
      expect(ids).toContain(id)
    }
  })

  it('版本、日期、路径与联系方式齐全且可公开访问', () => {
    expect(LEGAL_VERSION).toMatch(/^v\d/)
    expect(LEGAL_EFFECTIVE_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(LEGAL_UPDATED_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(LEGAL_PATHS).toEqual({ privacy: '/privacy', terms: '/terms', support: '/support' })
    expect(CONTACT_EMAIL).toContain('@')
  })
})
