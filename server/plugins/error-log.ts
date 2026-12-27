import { getMethod, getRequestURL, type H3Event } from 'h3'
import { clientIp } from '../utils/admin/request'
import { writeLog } from '../utils/admin/logs'

interface ErrorContext {
  event?: H3Event
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('error', (error: unknown, context: ErrorContext) => {
    try {
      const err = error as {
        statusCode?: number
        status?: number
        message?: string
        stack?: string
        data?: unknown
      }
      const status = Number(err?.statusCode || err?.status || 500)
      if (status < 500) return
      const event = context?.event
      let path = ''
      let method = ''
      let ip = ''
      if (event) {
        path = getRequestURL(event).pathname
        method = getMethod(event)
        ip = clientIp(event)
      }
      writeLog({
        level: 'error',
        category: 'server',
        source: path || 'server',
        message: String(err?.message || error || '服务器错误').slice(0, 500),
        ip,
        meta: {
          status,
          path,
          method,
          stack: String(err?.stack || '').slice(0, 1500),
          data: err?.data ?? null
        }
      })
    } catch {
      /* 错误日志失败不影响错误响应 */
    }
  })
})
