#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- 一次性数据脚本按项目约定用 CommonJS 直跑 */
/**
 * 存量旅行坐标回填（P1.5）
 * ============================================================================
 * 目标：把 Travel.location 的**城市级文本**换成 GCJ-02 坐标（locationLat/Lng），
 * 让地图卡在 P2 选点能力上线前就能显示标记。
 *
 * 为什么用本地城市表而不是高德逆地理：
 *  · 0 配额、离线可跑、可重复执行（幂等）；
 *  · 存量数据是「大理 / 青岛 / 厦门三日」这类城市级文本，城市中心点足够；
 *  · 景点级精确坐标留给 P2「地图选点」覆盖（用户确认的坐标优先）。
 *
 * 坐标来源：data/cities-gcj.v1.json（构建期由 scripts/gen-map-geo-artifacts.mjs 从
 * data/cities.ts 的 WGS 值转换出的 **GCJ-02** 城市中心），脚本不再自己做坐标转换。
 *
 * 匹配规则与 data/cities.ts 的 findCityByName 保持一致（精确 → 前缀+行政后缀 →
 * 后缀 → 包含），改动时两边要同步（tests/unit/map-city-coords.test.ts 锁定了 TS 侧行为）。
 *
 * 用法：
 *   node scripts/backfill-travel-coords.cjs            # 干跑：只打印统计，不写库
 *   node scripts/backfill-travel-coords.cjs --apply    # 实际写入
 *   node scripts/backfill-travel-coords.cjs --limit 5  # 只处理前 N 条（联调）
 *
 * 幂等：只处理 locationLat IS NULL 且有 location 的行；重复执行不会覆盖已回填坐标。
 */
const fs = require('node:fs')
const path = require('node:path')
const mysql = require('mysql2/promise')

/** 读预转换的 GCJ 城市表（data/cities-gcj.v1.json；缺失/格式异常直接报错） */
function loadCitiesGcj() {
  const file = path.resolve('data/cities-gcj.v1.json')
  const json = JSON.parse(fs.readFileSync(file, 'utf8'))
  const cities = Array.isArray(json.cities) ? json.cities : []
  if (cities.length < 100) throw new Error('城市坐标表异常：只有 ' + cities.length + ' 个城市')
  return cities
}

const ADMIN_SUFFIX = /[市区州盟省县]/

/** 与 data/cities.ts 的 findCityByName 同规则 */
function matchCityByText(text, cities) {
  const q = (text || '').trim()
  if (!q) return null
  const exact = cities.find((c) => c.name === q)
  if (exact) return exact
  const prefixed = cities.find(
    (c) => q.startsWith(c.name) && (q.length === c.name.length || ADMIN_SUFFIX.test(q[c.name.length])),
  )
  if (prefixed) return prefixed
  const suffixed = cities.find((c) => q.length > c.name.length && q.endsWith(c.name))
  if (suffixed) return suffixed
  if (q.length >= 3) return cities.find((c) => c.name.includes(q)) || null
  return null
}

function parseDatabaseUrl(url) {
  const m = /^mysql:\/\/([^:]+):([^@]*)@([^:]+):(\d+)\/([^?]+)/.exec(url || '')
  if (!m) throw new Error('DATABASE_URL 解析失败')
  return { user: decodeURIComponent(m[1]), password: decodeURIComponent(m[2]), host: m[3], port: Number(m[4]), database: m[5] }
}

function readEnvDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const envPath = path.resolve('.env')
  if (!fs.existsSync(envPath)) return ''
  const text = fs.readFileSync(envPath, 'utf8')
  const m = /^DATABASE_URL\s*=\s*(.*)$/m.exec(text)
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : ''
}

async function main() {
  const apply = process.argv.includes('--apply')
  const limitIndex = process.argv.indexOf('--limit')
  const limit = limitIndex >= 0 ? Number(process.argv[limitIndex + 1]) : 0

  const cities = loadCitiesGcj()
  console.log('[backfill] 城市表：' + cities.length + ' 个城市（GCJ-02 预转换）')

  const db = parseDatabaseUrl(readEnvDatabaseUrl())
  const conn = await mysql.createConnection(db)
  const [rows] = await conn.execute(
    'SELECT id, location FROM `Travel` WHERE location IS NOT NULL AND location <> \'\' AND locationLat IS NULL ORDER BY id ASC' + (limit > 0 ? ' LIMIT ' + limit : ''),
  )
  console.log('[backfill] 待回填 Travel：' + rows.length + ' 条' + (apply ? '（将写入）' : '（干跑，不写库）'))

  const resolved = []
  const unresolved = []
  for (const row of rows) {
    const city = matchCityByText(row.location, cities)
    if (city) resolved.push({ id: row.id, location: row.location, city })
    else unresolved.push({ id: row.id, location: row.location })
  }

  console.log('[backfill] 命中 ' + resolved.length + ' / 未命中 ' + unresolved.length)
  for (const item of resolved.slice(0, 8)) {
    console.log('  #' + item.id + ' ' + item.location + ' -> ' + item.city.name + ' (' + item.city.lat + ', ' + item.city.lng + ')')
  }
  if (resolved.length > 8) console.log('  … 其余 ' + (resolved.length - 8) + ' 条省略')
  for (const item of unresolved.slice(0, 15)) {
    console.log('  ! #' + item.id + ' 未命中：' + item.location)
  }
  if (unresolved.length > 15) console.log('  … 其余未命中 ' + (unresolved.length - 15) + ' 条省略')

  if (apply && resolved.length > 0) {
    let updated = 0
    for (const item of resolved) {
      const [result] = await conn.execute(
        'UPDATE `Travel` SET locationLat = ?, locationLng = ? WHERE id = ? AND locationLat IS NULL',
        [item.city.lat, item.city.lng, item.id],
      )
      updated += result.affectedRows || 0
    }
    console.log('[backfill] 已写入：' + updated + ' 条')
  }

  await conn.end()
  const report = { apply, total: rows.length, resolved: resolved.length, unresolved: unresolved.map((u) => u.location) }
  console.log('[backfill] 汇总：' + JSON.stringify(report))
  if (unresolved.length > 0) {
    console.log('[backfill] 未命中的地点保持 NULL 坐标（地图卡按文本兜底显示），等 P2 选点覆盖。')
  }
}

module.exports = { loadCitiesGcj, matchCityByText }

if (require.main === module) {
  main().catch((error) => {
    console.error('[backfill] 失败：', error)
    process.exitCode = 1
  })
}