import { requireAdmin } from '../../utils/admin/auth'
import { queryLogs } from '../../utils/admin/logs'
import { getServerTimestamp } from '../../utils/serverTime'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const query = getQuery(event)
  const str = (value: unknown): string => (typeof value === 'string' ? value : '')
  const from = Number(query.from)
  const to = Number(query.to)
  const result = queryLogs({
    category: str(query.category),
    level: str(query.level),
    source: str(query.source),
    q: str(query.q).trim().slice(0, 100),
    from: Number.isFinite(from) && from > 0 ? from : undefined,
    to: Number.isFinite(to) && to > 0 ? to : undefined,
    page: Number(query.page),
    pageSize: Number(query.pageSize)
  })
  return {
    now: getServerTimestamp(),
    ...result
  }
})
