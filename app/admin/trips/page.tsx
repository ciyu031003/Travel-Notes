'use client'

import { useEffect, useState } from 'react'
import AdminShell from '@/components/admin/AdminShell'
import { Loader2 } from 'lucide-react'

interface Metrics {
  plans: {
    total: number
    withDates: number
    converted: number
    conversionRate: number
    public: number
    imported: number
    byStatus: Record<string, number>
  }
  travels: { total: number; ongoing: number; completed: number; published: number }
  reminders: { sent: number; pending: number; byKind: Record<string, number> }
  recentNotifications: number
}

/** 旅程链路指标（V3 P2）：计划→记录转化、提醒送达、公开与复制。 */
export default function AdminTripMetricsPage() {
  const [data, setData] = useState<Metrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/admin/trips/metrics')
      .then(async (res) => {
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || '加载失败')
        setData(json as Metrics)
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  return (
    <AdminShell title="旅程指标" accent="from-travel-accent to-travel-bloom">
      {loading ? (
        <div className="py-20 text-center text-warm-400"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>
      ) : error ? (
        <p className="py-20 text-center text-warm-400">{error}</p>
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <Metric label="计划总数" value={data.plans.total} />
            <Metric label="已转记录 / 转化率" value={data.plans.converted + ' / ' + data.plans.conversionRate + '%'} />
            <Metric label="进行中旅程" value={data.travels.ongoing} />
            <Metric label="已归档旅程" value={data.travels.completed} />
            <Metric label="提醒已发 / 待发" value={data.reminders.sent + ' / ' + data.reminders.pending} />
            <Metric label="公开计划 / 被复制" value={data.plans.public + ' / ' + data.plans.imported} />
            <Metric label="旅行圈公开记录" value={data.travels.published} />
            <Metric label="近 7 天行程通知" value={data.recentNotifications} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="计划状态">
              {Object.entries(data.plans.byStatus).map(([key, value]) => (
                <Row key={key} label={statusLabel(key)} value={value} />
              ))}
              {Object.keys(data.plans.byStatus).length === 0 && <p className="text-sm text-travel-ink/50">暂无数据</p>}
            </Panel>
            <Panel title="提醒类型（累计）">
              {Object.entries(data.reminders.byKind).map(([key, value]) => (
                <Row key={key} label={kindLabel(key)} value={value} />
              ))}
              {Object.keys(data.reminders.byKind).length === 0 && <p className="text-sm text-travel-ink/50">暂无数据</p>}
            </Panel>
          </div>
        </div>
      ) : null}
    </AdminShell>
  )
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-travel-line/50 bg-white/80 p-4 shadow-soft backdrop-blur dark:border-shell-line dark:bg-white/5">
      <p className="text-xs text-travel-ink/60 dark:text-warm-400">{label}</p>
      <p className="mt-2 text-2xl font-bold text-travel-ink dark:text-warm-100">{value}</p>
    </div>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-travel-line/50 bg-white/80 p-4 shadow-soft backdrop-blur dark:border-shell-line dark:bg-white/5">
      <h2 className="mb-3 text-sm font-semibold text-travel-ink dark:text-warm-100">{title}</h2>
      <div className="space-y-2">{children}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-travel-ink/70 dark:text-warm-300">{label}</span>
      <span className="font-semibold tabular-nums text-travel-ink dark:text-warm-100">{value}</span>
    </div>
  )
}

function statusLabel(key: string): string {
  return { PLANNING: '规划中', CONFIRMED: '已敲定', ONGOING: '进行中', DONE: '已完成' }[key] || key
}

function kindLabel(key: string): string {
  return {
    T_MINUS_2: 'T-2 提醒',
    T_MINUS_1: 'T-1 提醒',
    START: '出发提醒',
    DAILY: '每日提醒',
    END: '返程提醒',
    WRAP_UP: '收尾提醒',
  }[key] || key
}
