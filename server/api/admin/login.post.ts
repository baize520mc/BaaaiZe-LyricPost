import { createApiError } from '../../utils/apiError'
import { assertLoginAllowed, hasPassword, issueAdminSession, recordLoginFailure, verifyPassword } from '../../utils/admin/auth'
import { clientIp } from '../../utils/admin/request'
import { writeLog } from '../../utils/admin/logs'

export default defineEventHandler(async (event) => {
  if (!hasPassword()) throw createApiError(409, 'ADMIN_NOT_INITIALIZED', '尚未设置管理员密码')
  assertLoginAllowed(event)
  const body = await readBody<{ password?: string }>(event)
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!password || !(await verifyPassword(password))) {
    recordLoginFailure(event)
    writeLog({ level: 'warn', category: 'admin', source: '登录', message: '后台登录失败：密码错误', ip: clientIp(event) })
    throw createApiError(401, 'ADMIN_PASSWORD_WRONG', '密码不正确')
  }
  issueAdminSession(event)
  writeLog({ level: 'info', category: 'admin', source: '登录', message: '后台登录成功', ip: clientIp(event) })
  return { ok: true }
})
