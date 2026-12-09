import { prisma } from '@/lib/db'
import { toYmd } from './trip-phase'

/**
 * 出发天气提醒（V3 P2）
 * ============================================================================
 * 数据源：Open-Meteo（免费、无需 Key），按计划第一个带坐标的点取目的地天气。
 * 只在 T-1 提醒里追加一行；失败/无坐标/超出预报窗口时静默跳过，不阻断提醒。
 */

const CACHE_TTL_MS = 30 * 60 * 1000
const cache = new Map<number, { at: number; text: string | null }>()

const WEATHER_LABELS: Array<[number[], string]> = [
  [[0], '晴'],
  [[1, 2], '多云'],
  [[3], '阴'],
  [[45, 48], '有雾'],
  [[51, 53, 55, 56, 57], '毛毛雨'],
  [[61, 63, 65, 66, 67], '下雨'],
  [[71, 73, 75, 77], '下雪'],
  [[80, 81, 82], '阵雨'],
  [[85, 86], '阵雪'],
  [[95, 96, 99], '雷雨'],
]

export function weatherCodeLabel(code: number): string {
  for (const [codes, label] of WEATHER_LABELS) {
    if (codes.includes(code)) return label
  }
  return '天气多变'
}

export function formatWeatherLine(input: {
  city: string
  tMax: number
  tMin: number
  rainChance: number | null
  code: number
}): string {
  const range = Math.round(input.tMin) + '~' + Math.round(input.tMax) + '°C'
  const rain = input.rainChance != null ? '，降水 ' + Math.round(input.rainChance) + '%' : ''
  return input.city + ' ' + range + '，' + weatherCodeLabel(input.code) + rain
}

async function planWeatherLine(planId: number): Promise<string | null> {
  const plan = await prisma.spaceTravelPlan.findUnique({
    where: { id: planId },
    select: { id: true, title: true, destination: true, startDate: true, endDate: true },
  })
  if (!plan) return null
  const startYmd = toYmd(plan.startDate)
  const endYmd = toYmd(plan.endDate) || startYmd
  if (!startYmd || !endYmd) return null
  const point = await prisma.spacePlanItem
    .findFirst({
      where: { day: { planId }, lat: { not: null }, lng: { not: null } },
      orderBy: { startAt: 'asc' },
      select: { lat: true, lng: true },
    })
    .catch(() => null)
  if (!point?.lat || !point?.lng) return null

  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(point.lat))
  url.searchParams.set('longitude', String(point.lng))
  url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max')
  url.searchParams.set('timezone', 'Asia/Shanghai')
  url.searchParams.set('start_date', startYmd)
  url.searchParams.set('end_date', endYmd)
  const res = await fetch(url, { signal: AbortSignal.timeout(4500), cache: 'no-store' })
  if (!res.ok) return null
  const json = (await res.json()) as {
    daily?: {
      weather_code?: number[]
      temperature_2m_max?: number[]
      temperature_2m_min?: number[]
      precipitation_probability_max?: Array<number | null>
    }
  }
  const daily = json.daily
  if (!daily?.weather_code?.length || !daily.temperature_2m_max?.length || !daily.temperature_2m_min?.length) return null
  return formatWeatherLine({
    city: plan.destination || plan.title || '目的地',
    tMax: daily.temperature_2m_max[0],
    tMin: daily.temperature_2m_min[0],
    rainChance: daily.precipitation_probability_max?.[0] ?? null,
    code: daily.weather_code[0],
  })
}

/** 计划天气摘要（带 30 分钟内存缓存；失败返回 null） */
export async function weatherSummaryForPlan(planId: number): Promise<string | null> {
  const hit = cache.get(planId)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.text
  const text = await planWeatherLine(planId).catch(() => null)
  cache.set(planId, { at: Date.now(), text })
  return text
}
