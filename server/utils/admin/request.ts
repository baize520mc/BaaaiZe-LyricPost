import type { H3Event } from 'h3'

/** 请求来源 IP：优先反向代理头，其次连接地址 */
export function clientIp(event: H3Event): string {
  const forwarded = String(event.node.req.headers['x-forwarded-for'] || '').split(',')[0]?.trim()
  return forwarded || event.node.req.socket.remoteAddress || 'unknown'
}
