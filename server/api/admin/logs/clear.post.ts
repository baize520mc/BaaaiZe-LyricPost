import { requireAdmin } from '../../../utils/admin/auth'
import { clearLogs, writeLog } from '../../../utils/admin/logs'
import { clientIp } from '../../../utils/admin/request'
import { getServerTimestamp } from '../../../utils/serverTime'

/** 清空全部日志，并记录一条后台操作日志 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  const removed = clearLogs()
  writeLog({
    level: 'info',
    category: 'admin',
    source: '日志',
    message: `清空日志（${removed} 条）`,
    ip: clientIp(event),
    meta: { action: 'clear', removed, at: getServerTimestamp() }
  })
  return { ok: true, removed }
})
