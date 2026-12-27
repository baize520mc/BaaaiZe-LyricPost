import { computed, ref } from 'vue'

export type MusicAuthPlatform = 'qq' | 'wy'

export interface MusicAuthUser {
  userId: string
  nickname: string
  avatarUrl?: string
}

/** Cookie 名与 server/utils/music-cookie.ts 保持一致 */
const COOKIE_NAMES: Record<MusicAuthPlatform, string> = {
  qq: 'lp_qq_cookie',
  wy: 'lp_wy_cookie'
}
const USER_COOKIE_NAMES: Record<MusicAuthPlatform, string> = {
  qq: 'lp_qq_user',
  wy: 'lp_wy_user'
}

/** 单条 Cookie 上限约 4KB，按分段写入保证长凭据不丢 */
const CHUNK_SIZE = 3500
const MAX_CHUNKS = 6
const MAX_AGE_SECONDS = 180 * 24 * 60 * 60

const qqUser = ref<MusicAuthUser | null>(null)
const wyUser = ref<MusicAuthUser | null>(null)
let hydrated = false

const readCookie = (name: string): string => {
  if (typeof document === 'undefined') return ''
  const prefix = `${name}=`
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim()
    if (!trimmed.startsWith(prefix)) continue
    try {
      return decodeURIComponent(trimmed.slice(prefix.length))
    } catch {
      return trimmed.slice(prefix.length)
    }
  }
  return ''
}

const writeCookie = (name: string, value: string, maxAge = MAX_AGE_SECONDS) => {
  if (typeof document === 'undefined') return
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`
}

const removeCookie = (name: string) => writeCookie(name, '', 0)

const writeChunked = (name: string, value: string) => {
  for (let index = 0; index < MAX_CHUNKS; index++) {
    const chunk = value.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE)
    const chunkName = index === 0 ? name : `${name}__${index}`
    if (chunk) writeCookie(chunkName, chunk)
    else removeCookie(chunkName)
  }
}

const removeChunked = (name: string) => {
  removeCookie(name)
  for (let index = 1; index < MAX_CHUNKS; index++) removeCookie(`${name}__${index}`)
}

const parseUserCookie = (raw: string): MusicAuthUser | null => {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      userId: String(parsed.userId || ''),
      nickname: String(parsed.nickname || ''),
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : ''
    }
  } catch {
    return null
  }
}

const hydrate = () => {
  hydrated = true
  qqUser.value = parseUserCookie(readCookie(USER_COOKIE_NAMES.qq))
  wyUser.value = parseUserCookie(readCookie(USER_COOKIE_NAMES.wy))
}

const ensureHydrated = () => {
  if (!hydrated && typeof document !== 'undefined') hydrate()
}

export function useMusicAuth() {
  ensureHydrated()

  const userFor = (platform: MusicAuthPlatform) => (platform === 'qq' ? qqUser.value : wyUser.value)
  const loggedInFor = (platform: MusicAuthPlatform) => Boolean(userFor(platform))

  const saveLogin = (platform: MusicAuthPlatform, cookie: string, user: MusicAuthUser) => {
    const cleaned = String(cookie || '').replace(/[\r\n]+/g, ' ').trim()
    writeChunked(COOKIE_NAMES[platform], cleaned)
    writeCookie(USER_COOKIE_NAMES[platform], JSON.stringify(user))
    if (platform === 'qq') qqUser.value = user
    else wyUser.value = user
  }

  const logout = (platform: MusicAuthPlatform) => {
    removeChunked(COOKIE_NAMES[platform])
    removeCookie(USER_COOKIE_NAMES[platform])
    if (platform === 'qq') qqUser.value = null
    else wyUser.value = null
  }

  return {
    qqUser: computed(() => qqUser.value),
    wyUser: computed(() => wyUser.value),
    userFor,
    loggedInFor,
    saveLogin,
    logout
  }
}
