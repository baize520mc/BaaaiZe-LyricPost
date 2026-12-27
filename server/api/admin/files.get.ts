import { requireAdmin } from '../../utils/admin/auth'
import { getFilesOverview } from '../../utils/admin/files'
import { getServerTimestamp } from '../../utils/serverTime'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const query = getQuery(event)
  const str = (value: unknown): string => (typeof value === 'string' ? value : '')
  const overview = getFilesOverview({
    state: str(query.state),
    q: str(query.q).trim().slice(0, 100),
    sort: str(query.sort),
    page: Number(query.page),
    pageSize: Number(query.pageSize)
  })
  return {
    now: getServerTimestamp(),
    ...overview
  }
})
