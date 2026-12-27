/**
 * 后台鉴权：单一管理员密码 + 签名 cookie 会话。
 *
 * 密码只存 bcrypt 哈希；会话密钥单独存库，改密码时轮换密钥即可让旧 cookie 全部失效。
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { compare, hash } from 'bcryptjs'
import { deleteCookie, getCookie, getRequestURL, setCookie, type H3Event } from 'h3'
import { createApiError } from '../apiError'
import { readConfig, writeConfig } from './config'
import { clientIp } from './request'

const PASSWORD_KEY = 'admin.password'
const SECRET_KEY = 'admin.secret'
const COOKIE_NAME = 'lyricpost_admin'
const SESSION_TTL = 7 * 24 * 3600

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 72

const failures = new Map<string, { count: number; until: number }>()
const FAILURE_LIMIT = 5
const FAILURE_WINDOW = 5 * 60_000

function sessionSecret(): string {
  const stored = readConfig(SECRET_KEY)
  if (stored) return stored
  const created = randomBytes(32).toString('hex')
  writeConfig(SECRET_KEY, created)
  return created
}

function sign(payload: string): string {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url')
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function clientKey(event: H3Event): string {
  return clientIp(event)
}

export function hasPassword(): boolean {
  return Boolean(readConfig(PASSWORD_KEY))
}

export async function setPassword(password: string) {
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw createApiError(400, 'ADMIN_PASSWORD_TOO_SHORT', `密码至少 ${PASSWORD_MIN_LENGTH} 位`)
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw createApiError(400, 'ADMIN_PASSWORD_TOO_LONG', `密码最多 ${PASSWORD_MAX_LENGTH} 位`)
  }
  writeConfig(PASSWORD_KEY, await hash(password, 10))
  // 轮换会话密钥：改密码后旧会话立即失效
  writeConfig(SECRET_KEY, randomBytes(32).toString('hex'))
  failures.clear()
}

export async function verifyPassword(password: string): Promise<boolean> {
  const stored = readConfig(PASSWORD_KEY)
  if (!stored) return false
  if (password.length > PASSWORD_MAX_LENGTH) return false
  return compare(password, stored)
}

/** 登录失败节流：同一来源 5 分钟内最多错 5 次。 */
export function assertLoginAllowed(event: H3Event) {
  const key = clientKey(event)
  const entry = failures.get(key)
  if (!entry) return
  if (Date.now() > entry.until) {
    failures.delete(key)
    return
  }
  if (entry.count >= FAILURE_LIMIT) {
    throw createApiError(429, 'ADMIN_LOGIN_THROTTLED', '登录尝试过于频繁，请稍后再试')
  }
}

export function recordLoginFailure(event: H3Event) {
  const key = clientKey(event)
  const entry = failures.get(key)
  if (!entry || Date.now() > entry.until) {
    failures.set(key, { count: 1, until: Date.now() + FAILURE_WINDOW })
    return
  }
  entry.count += 1
}

export function issueAdminSession(event: H3Event) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL
  const token = `${expires}.${sign(`admin.${expires}`)}`
  setCookie(event, COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL,
    secure: getRequestURL(event).protocol === 'https:'
  })
}

export function clearAdminSession(event: H3Event) {
  deleteCookie(event, COOKIE_NAME, { path: '/' })
}

export function isAdmin(event: H3Event): boolean {
  const token = getCookie(event, COOKIE_NAME)
  if (!token) return false
  const [expires, signature] = token.split('.')
  if (!expires || !signature) return false
  const expiresAt = Number(expires)
  if (!Number.isFinite(expiresAt) || expiresAt * 1000 < Date.now()) return false
  return sameText(signature, sign(`admin.${expiresAt}`))
}

/** 需要登录的接口统一在这里拦截。 */
export function requireAdmin(event: H3Event) {
  if (!isAdmin(event)) throw createApiError(401, 'ADMIN_UNAUTHORIZED', '请先登录后台')
}
