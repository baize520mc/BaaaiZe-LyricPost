import { createApiError } from '../utils/apiError'
import { clientIp } from '../utils/admin/request'
import { writeLog, type LogCategory, type LogLevel } from '../utils/admin/logs'

const FRONT_CATEGORIES = new Set<LogCategory>(['frontend', 'source'])
const LEVELS = new Set<LogLevel>(['info', 'warn', 'error'])

/** 前台与音源事件上报；分类限定为前台操作 / 音源失败 */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  if (!body || typeof body !== 'object') throw createApiError(400, 'COMMON_INVALID_PARAMS', '无效的日志内容')
  const category = String(body.category || 'frontend') as LogCategory
  if (!FRONT_CATEGORIES.has(category)) throw createApiError(400, 'COMMON_INVALID_PARAMS', '不支持的日志分类')
  const level = String(body.level || 'info') as LogLevel
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : ''
  if (!message) throw createApiError(400, 'COMMON_INVALID_PARAMS', '缺少日志内容')
  const source = typeof body.source === 'string' ? body.source.slice(0, 60) : ''
  let meta: Record<string, unknown> | undefined
  if (body.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)) {
    const candidate = body.meta as Record<string, unknown>
    if (JSON.stringify(candidate).length <= 3000) meta = candidate
  }
  writeLog({
    level: LEVELS.has(level) ? level : 'info',
    category,
    source,
    message,
    ip: clientIp(event),
    meta
  })
  return { ok: true }
})
