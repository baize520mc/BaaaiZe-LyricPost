import { requireAdmin } from '../../../utils/admin/auth'
import { exportLogs, formatBeijingTime } from '../../../utils/admin/logs'
import { getServerTimestamp } from '../../../utils/serverTime'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const query = getQuery(event)
  const str = (value: unknown): string => (typeof value === 'string' ? value : '')
  const logs = exportLogs({
    category: str(query.category),
    level: str(query.level),
    source: str(query.source),
    q: str(query.q).trim().slice(0, 100)
  })
  const now = getServerTimestamp()
  const stamp = formatBeijingTime(now).replace(/[-: ]/g, '')
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="lyricpost-logs-${stamp}.json"`)
  setResponseHeader(event, 'Content-Type', 'application/json; charset=utf-8')
  return {
    exportedAt: formatBeijingTime(now),
    total: logs.length,
    logs
  }
})
