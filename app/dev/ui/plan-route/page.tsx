import { notFound } from 'next/navigation'
import PlanRoutePreview from './PlanRoutePreview'
import '@/app/space/plan-collab.css'

export const metadata = { title: '计划路线地图 · DEV', robots: { index: false, follow: false } }

export default function DevPlanRoutePage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_UI !== '1') {
    notFound()
  }
  return <PlanRoutePreview />
}