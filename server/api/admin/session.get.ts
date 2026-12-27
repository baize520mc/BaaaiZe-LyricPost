import { hasPassword, isAdmin } from '../../utils/admin/auth'

/** 后台入口状态：是否已设置密码、当前是否已登录。 */
export default defineEventHandler((event) => ({
  hasPassword: hasPassword(),
  authenticated: isAdmin(event)
}))
