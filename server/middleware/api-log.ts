import { defineEventHandler, getMethod, getRequestURL } from 'h3'
import { clientIp } from '../utils/admin/request'
import { writeLog } from '../utils/admin/logs'
import { getServerTimestamp } from '../utils/serverTime'

function shouldSkip(method: string, pathname: string): boolean {
  if (pathname === '/api/logs') return true
  if (pathname === '/api/status') return true
  if (pathname.startsWith('/api/proxy/')) return true
  if (pathname.startsWith('/api/livephoto/') && pathname !== '/api/livephoto/create') return true
  if (
    method === 'GET' &&
    (pathname === '/api/admin/session' ||
      pathname === '/api/admin/overview' ||
      pathname === '/api/admin/posters' ||
      pathname === '/api/admin/files' ||
      pathname === '/api/admin/logs' ||
      pathname === '/api/admin/logs/export')
  ) {
    return true
  }
  return false
}

export default defineEventHandler((event) => {
  const pathname = getRequestURL(event).pathname
  if (!pathname.startsWith('/api/')) return
  const method = getMethod(event).toUpperCase()
  if (shouldSkip(method, pathname)) return
  const startedAt = getServerTimestamp()
  const ip = clientIp(event)
  event.node.res.once('finish', () => {
    try {
      const status = event.node.res.statusCode
      const durationMs = Math.max(0, getServerTimestamp() - startedAt)
      const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info'
      writeLog({
        level,
        category: 'api',
        source: pathname,
        message: `${method} ${pathname} ${status} ${durationMs}ms`,
        ip,
        meta: { method, path: pathname, status, durationMs }
      })
    } catch {
      /* 请求日志失败不影响响应 */
    }
  })
})
