import { clearAdminSession, isAdmin } from '../../utils/admin/auth'
import { clientIp } from '../../utils/admin/request'
import { writeLog } from '../../utils/admin/logs'

export default defineEventHandler((event) => {
  const wasAdmin = isAdmin(event)
  clearAdminSession(event)
  if (wasAdmin) {
    writeLog({ level: 'info', category: 'admin', source: '登录', message: '退出后台登录', ip: clientIp(event) })
  }
  return { ok: true }
})
