import { wyEapiRequest, wyPcLoginRequest } from '~~/server/utils/native_wy'
import { logSourceFailure } from '~~/server/utils/admin/logs'

const statusFromCode = (code: number) => {
  if (code === 803) return 'success'
  if (code === 802) return 'scanned'
  if (code === 800) return 'expired'
  if (code === 801) return 'waiting'
  return 'failed'
}

/** 从响应 set-cookie 与响应体 cookie 字段汇总登录 Cookie */
const collectLoginCookie = (setCookieList: string[], body: any) => {
  const pairs = new Map<string, string>()

  const addPair = (raw: string, overwrite: boolean) => {
    const eq = raw.indexOf('=')
    if (eq <= 0) return
    const name = raw.slice(0, eq).trim()
    const value = raw.slice(eq + 1).trim()
    if (name && value && (overwrite || !pairs.has(name))) pairs.set(name, value)
  }

  for (const item of setCookieList) {
    addPair(String(item).split(';')[0] || '', true)
  }
  if (typeof body?.cookie === 'string' && body.cookie.trim()) {
    for (const part of body.cookie.split(';')) {
      addPair(part.trim(), false)
    }
  }

  return [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
}

/** 轮询网易云扫码状态，803 时返回登录 Cookie 与用户资料 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const key = String(query.key || '').trim()
  const device = String(query.device || '').trim()
  if (!key || !/^[\w-]{8,64}$/.test(key)) {
    throw createError({ statusCode: 400, message: '缺少二维码 key' })
  }
  if (!/^[0-9A-F]{32}$/.test(device)) {
    throw createError({ statusCode: 400, message: '缺少二维码设备标识' })
  }

  try {
    const { body, setCookies } = await wyPcLoginRequest(
      '/api/login/qrcode/client/login',
      { key, type: 3 },
      device
    )
    const code = Number(body?.code || 0)
    const status = statusFromCode(code)

    let cookie = ''
    let user: { userId: string; nickname: string; avatarUrl: string } | null = null

    if (status === 'success') {
      cookie = collectLoginCookie(setCookies, body)
      if (cookie) {
        try {
          const account: any = await wyEapiRequest('/api/w/nuser/account/get', {}, cookie)
          const profile = account?.profile || {}
          user = {
            userId: String(profile.userId || ''),
            nickname: String(profile.nickname || '网易云音乐'),
            avatarUrl: String(profile.avatarUrl || '')
          }
        } catch (profileError: any) {
          console.warn('[wy/login-check] 获取用户资料失败:', profileError?.message || profileError)
          user = { userId: '', nickname: '网易云音乐', avatarUrl: '' }
        }
      }
    }

    return {
      success: true,
      data: {
        code,
        message: body?.message || body?.msg || '',
        status,
        cookie: cookie || undefined,
        user: user || undefined
      }
    }
  } catch (error: any) {
    console.warn('[wy/login-check] 检查网易云登录状态失败:', error?.message || error)
    logSourceFailure(event, { platform: 'netease', stage: '登录', reason: error?.message || '检查登录状态失败' })
    throw createError({
      statusCode: 502,
      message: '检查网易云登录状态失败'
    })
  }
})
