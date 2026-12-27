import { createApiError } from '../../utils/apiError'
import { hasPassword, issueAdminSession, setPassword } from '../../utils/admin/auth'
import { clientIp } from '../../utils/admin/request'
import { writeLog } from '../../utils/admin/logs'

/** 首次设置管理员密码；已设置则拒绝，避免被匿名覆盖。 */
export default defineEventHandler(async (event) => {
  if (hasPassword()) throw createApiError(403, 'ADMIN_ALREADY_INITIALIZED', '管理员密码已设置')
  const body = await readBody<{ password?: string }>(event)
  const password = typeof body?.password === 'string' ? body.password : ''
  await setPassword(password)
  issueAdminSession(event)
  writeLog({ level: 'info', category: 'admin', source: '登录', message: '首次设置管理员密码', ip: clientIp(event) })
  return { ok: true }
})
