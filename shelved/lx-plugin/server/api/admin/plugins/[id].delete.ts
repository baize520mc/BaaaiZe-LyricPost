import { createApiError } from '../../../utils/apiError'
import { requireAdmin } from '../../../utils/admin/auth'
import { deletePlugin, findPlugin } from '../../../utils/plugins/store'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id') || ''
  if (!findPlugin(id)) throw createApiError(404, 'PLUGIN_NOT_FOUND', '插件不存在')
  deletePlugin(id)
  return { ok: true }
})
