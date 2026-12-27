import { createApiError } from '../../../../utils/apiError'
import { requireAdmin } from '../../../../utils/admin/auth'
import { findPlugin, setPluginEnabled } from '../../../../utils/plugins/store'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id') || ''
  const body = await readBody<{ enabled?: boolean }>(event)
  if (typeof body?.enabled !== 'boolean') throw createApiError(400, 'PLUGIN_ENABLED_REQUIRED', '缺少 enabled 参数')
  if (!findPlugin(id)) throw createApiError(404, 'PLUGIN_NOT_FOUND', '插件不存在')
  return { plugin: setPluginEnabled(id, body.enabled) }
})
