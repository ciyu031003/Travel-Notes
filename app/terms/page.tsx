import type { Metadata } from 'next'
import LegalDoc from '@/components/legal/LegalDoc'
import { LEGAL_PATHS, TERMS_DOC } from '@/lib/legal'

export const metadata: Metadata = {
  title: '用户协议 · 甜途',
  description: '甜途的服务说明、账号规则、用户内容与社区规范。',
  alternates: { canonical: LEGAL_PATHS.terms },
}

export default function TermsPage() {
  return <LegalDoc doc={TERMS_DOC} />
}
