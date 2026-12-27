import { requireAdmin } from '../../utils/admin/auth'
import { getPosterStats, queryPosters } from '../../utils/admin/posters'
import { getServerTimestamp } from '../../utils/serverTime'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const query = getQuery(event)
  const str = (value: unknown): string => (typeof value === 'string' ? value : '')
  const list = queryPosters({
    range: str(query.range),
    template: str(query.template),
    mode: str(query.mode),
    success: str(query.success),
    q: str(query.q).trim().slice(0, 100),
    page: Number(query.page),
    pageSize: Number(query.pageSize)
  })
  return {
    now: getServerTimestamp(),
    ...getPosterStats(),
    list
  }
})
