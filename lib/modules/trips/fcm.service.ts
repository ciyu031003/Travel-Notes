import { createSign } from 'crypto'
import { ProxyAgent, fetch as undiciFetch } from 'undici'
import { prisma } from '@/lib/db'
import { logger } from '@/lib/infrastructure/logger'

/**
 * FCM HTTP v1（V3 P2）
 * ============================================================================
 * 原生 App 推送走 FCM（Android 直连；iOS 由 FCM 转发 APNs）。
 * 需要两样外部配置，缺一即安全降级（返回 0）：
 *   · 客户端：android/app/google-services.json（构建 APK 时存在才会启用原生注册）；
 *   · 服务端：FCM_SERVICE_ACCOUNT_JSON（Firebase 服务账号 JSON，或 base64）。
 */

interface ServiceAccount {
  projectId: string
  clientEmail: string
  privateKey: string
}

interface FcmPayload {
  title: string
  body: string
  link?: string
  tag?: string
}

let accountCache: ServiceAccount | null | undefined
let tokenCache: { token: string; exp: number } | null = null
let proxyAgent: ProxyAgent | null | undefined

/** 服务器在国内，Google 端点需经代理；未配置 FCM_PROXY_URL 时走直连（海外服务器）。 */
function fcmFetch(url: string, init: RequestInit): Promise<Response> {
  const proxy = (process.env.FCM_PROXY_URL || '').trim()
  if (!proxy) return fetch(url, init)
  try {
    if (proxyAgent === undefined) proxyAgent = new ProxyAgent(proxy)
    const options = { ...(init as Record<string, unknown>), dispatcher: proxyAgent }
    return undiciFetch(url, options as never) as unknown as Promise<Response>
  } catch {
    return fetch(url, init)
  }
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function loadServiceAccount(): ServiceAccount | null {
  if (accountCache !== undefined) return accountCache
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON || process.env.FCM_SERVICE_ACCOUNT_BASE64
  if (!raw) {
    accountCache = null
    return null
  }
  try {
    const text = raw.trim().startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf8')
    const json = JSON.parse(text) as { project_id?: string; client_email?: string; private_key?: string }
    if (!json.project_id || !json.client_email || !json.private_key) {
      accountCache = null
      return null
    }
    accountCache = { projectId: json.project_id, clientEmail: json.client_email, privateKey: json.private_key }
    return accountCache
  } catch (error) {
    logger.warn('fcm', 'service-account-invalid', { message: (error as Error)?.message })
    accountCache = null
    return null
  }
}

export function isFcmConfigured(): boolean {
  return loadServiceAccount() != null
}

async function getAccessToken(): Promise<string | null> {
  const account = loadServiceAccount()
  if (!account) return null
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token
  try {
    const now = Math.floor(Date.now() / 1000)
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const claims = base64url(
      JSON.stringify({
        iss: account.clientEmail,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    )
    const signer = createSign('RSA-SHA256')
    signer.update(header + '.' + claims)
    const signature = base64url(signer.sign(account.privateKey))
    const assertion = header + '.' + claims + '.' + signature
    const res = await fcmFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    const json = (await res.json()) as { access_token?: string; expires_in?: number }
    if (!json.access_token) return null
    tokenCache = { token: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 }
    return json.access_token
  } catch (error) {
    logger.warn('fcm', 'token-failed', { message: (error as Error)?.message })
    return null
  }
}

export async function saveDevicePushToken(params: {
  userId: number
  token: string
  platform?: string
  userAgent?: string | null
}): Promise<boolean> {
  const token = params.token.trim().slice(0, 512)
  if (token.length < 20) return false
  await prisma.devicePushToken.upsert({
    where: { token },
    create: {
      userId: params.userId,
      token,
      platform: (params.platform || 'android').slice(0, 20),
      userAgent: params.userAgent?.slice(0, 255) ?? null,
    },
    update: {
      userId: params.userId,
      platform: (params.platform || 'android').slice(0, 20),
      userAgent: params.userAgent?.slice(0, 255) ?? null,
      lastSeenAt: new Date(),
    },
  })
  return true
}

export async function deleteDevicePushToken(userId: number, token: string): Promise<void> {
  await prisma.devicePushToken.deleteMany({ where: { userId, token } }).catch(() => undefined)
}

/** 给一个用户的所有原生设备发 FCM；失效 token 自动清理 */
export async function sendFcmToUser(userId: number, payload: FcmPayload): Promise<number> {
  const account = loadServiceAccount()
  if (!account) return 0
  const accessToken = await getAccessToken()
  if (!accessToken) return 0
  const rows = await prisma.devicePushToken.findMany({ where: { userId } }).catch(() => [])
  if (rows.length === 0) return 0
  let sent = 0
  for (const row of rows) {
    try {
      const res = await fcmFetch('https://fcm.googleapis.com/v1/projects/' + account.projectId + '/messages:send', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: row.token,
            notification: { title: payload.title, body: payload.body },
            data: {
              link: payload.link || '/me/notifications',
              tag: payload.tag || 'trip',
            },
          },
        }),
        signal: AbortSignal.timeout(8000),
      })
      if (res.ok) {
        sent += 1
        continue
      }
      const json = (await res.json().catch(() => ({}))) as { error?: { status?: string; details?: Array<{ errorCode?: string }> } }
      const code = json.error?.details?.find((item) => item.errorCode)?.errorCode
      if (res.status === 404 || code === 'UNREGISTERED') {
        await prisma.devicePushToken.deleteMany({ where: { id: row.id } }).catch(() => undefined)
      } else {
        logger.warn('fcm', 'send-failed', { userId, status: res.status, code })
      }
    } catch (error) {
      logger.warn('fcm', 'send-error', { userId, message: (error as Error)?.message })
    }
  }
  return sent
}
