import { notFound } from 'next/navigation'
import PlacePickerPreview from './PlacePickerPreview'

export const metadata = { title: '地点选择抽屉 · DEV', robots: { index: false, follow: false } }

export default function DevPlacePickerPage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_UI !== '1') {
    notFound()
  }
  return <PlacePickerPreview />
}
