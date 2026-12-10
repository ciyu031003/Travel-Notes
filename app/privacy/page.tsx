import type { Metadata } from 'next'
import LegalDoc from '@/components/legal/LegalDoc'
import { LEGAL_PATHS, PRIVACY_DOC } from '@/lib/legal'

export const metadata: Metadata = {
  title: '隐私政策 · 甜途',
  description: '甜途如何收集、使用、保存与删除你的个人信息。',
  alternates: { canonical: LEGAL_PATHS.privacy },
}

export default function PrivacyPage() {
  return <LegalDoc doc={PRIVACY_DOC} />
}
