/**
 * 前端日志上报（服务端不可用时静默忽略）
 * - category: 'frontend' | 'source'（缺省 frontend）
 * - level: 'info' | 'warn' | 'error'（缺省 info）
 */
export type EventLogInput = {
  category?: 'frontend' | 'source'
  level?: 'info' | 'warn' | 'error'
  source?: string
  message: string
  meta?: Record<string, unknown>
}

export const logEvent = (input: EventLogInput): void => {
  if (typeof window === 'undefined') return
  try {
    const payload = JSON.stringify({
      category: input.category || 'frontend',
      level: input.level || 'info',
      source: input.source || '前台',
      message: input.message.slice(0, 500),
      meta: input.meta
    })
    window
      .fetch('/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true
      })
      .catch(() => {})
  } catch {
    /* 日志上报失败不影响界面 */
  }
}
