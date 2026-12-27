import { getCookie, type H3Event } from 'h3'

/** 音乐平台登录 Cookie 名称，与前端 useMusicAuth 写入的 Cookie 保持一致 */
const COOKIE_NAMES = {
  qq: 'lp_qq_cookie',
  wy: 'lp_wy_cookie'
} as const

const MAX_CHUNKS = 6

/** 读取当前请求携带的音乐平台 Cookie，兼容前端按 3500 字符分段写入的长凭据 */
function readRequestCookie(event: H3Event, platform: keyof typeof COOKIE_NAMES): string {
  let value = ''
  try {
    value = String(getCookie(event, COOKIE_NAMES[platform]) || '')
    for (let index = 1; index < MAX_CHUNKS; index++) {
      const chunk = getCookie(event, `${COOKIE_NAMES[platform]}__${index}`)
      if (!chunk) break
      value += chunk
    }
  } catch {
    value = ''
  }
  return value.trim()
}

/**
 * 读取搜索/歌词/播放链接接口使用的有效音乐平台 Cookie：
 * 显式参数优先，否则读取浏览器持久化 Cookie（同源请求自动携带）。
 */
export function resolveMusicCookie(
  event: H3Event,
  platform: keyof typeof COOKIE_NAMES,
  explicit?: unknown
): string {
  const fromRequest = typeof explicit === 'string' ? explicit.trim() : ''
  if (fromRequest) return fromRequest
  return readRequestCookie(event, platform)
}
