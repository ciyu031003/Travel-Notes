/**
 * 高德 Key 平台诊断
 * ---------------------------------------------------------------------------
 * 用法：node scripts/check-amap-key.cjs <key>
 * 背景：高德把 Key 按「服务平台」分开发放（Web服务 / Web端(JS API) / Android / iOS），
 * 用错平台时所有接口返回 USERKEY_PLAT_NOMATCH(10009) —— 地图会静默白屏，排查很费时间。
 * 这里用 Web 服务接口探一次，直接告诉你这个 Key 属于哪类、该配到哪。
 */
const KEY = (process.argv[2] || process.env.AMAP_KEY || '').trim()
if (!KEY) {
  console.error('用法: node scripts/check-amap-key.cjs <key>')
  process.exit(1)
}

async function probe(path) {
  const res = await fetch('https://restapi.amap.com/v3/' + path + '&key=' + encodeURIComponent(KEY), { signal: AbortSignal.timeout(15000) })
  const json = await res.json().catch(() => ({}))
  return json
}

const PLATFORM_HINT = {
  '10001': 'Key 无效/已删除 → 控制台确认 Key',
  '10009': '平台不匹配 → 这个 Key 不是「Web服务」类型（Android/iOS/JS API Key 都会这样）',
  '10003': 'Key 今日配额已用完',
  '10044': '该 Key 未开通此服务 / 配额用尽',
  '10005': 'IP 白名单限制（Web服务 Key 需配置白名单）',
}

async function main() {
const regeo = await probe('geocode/regeo?location=116.481488,39.990464')
console.log('接口返回:', JSON.stringify({ status: regeo.status, info: regeo.info, infocode: regeo.infocode }))
if (regeo.status === '1') {
  console.log('✅ 这是一个可用的「Web服务」Key（服务端代理可直接使用）')
  return
}
const code = String(regeo.infocode || '')
console.log('⚠️  ' + (PLATFORM_HINT[code] || regeo.info || '未知错误'))
if (code === '10009') {
  console.log('')
  console.log('这个 Key 很可能属于「Android 平台」或「Web端(JS API)」：')
  console.log('  · WebView/浏览器地图渲染 → 必须用 Web端(JS API) Key + 安全密钥（NEXT_PUBLIC_AMAP_JS_KEY / NEXT_PUBLIC_AMAP_SECURITY_CODE）')
  console.log('  · Android 原生 SDK（定位/原生地图插件）→ 用 Android 平台 Key（AMAP_ANDROID_KEY，注入 AndroidManifest）')
  console.log('  · 服务端代理检索/逆地理 → 用 Web服务 Key（AMAP_WEB_KEY）')
}
process.exitCode = 2
}

main().catch((error) => {
  console.error('诊断失败:', error?.message || error)
  process.exitCode = 1
})