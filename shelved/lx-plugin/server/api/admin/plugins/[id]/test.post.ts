import { createApiError } from '../../../../utils/apiError'
import { requireAdmin } from '../../../../utils/admin/auth'
import { fallbackName, inspectRemote } from '../../../../utils/plugins/install'
import { findPlugin, saveInspection } from '../../../../utils/plugins/store'

/**
 * 重新检测：重新下载插件脚本并在沙箱里跑一遍。
 * 失败不抛 4xx，直接把错误写回插件记录，列表里能看到原因。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id') || ''
  const plugin = findPlugin(id)
  if (!plugin) throw createApiError(404, 'PLUGIN_NOT_FOUND', '插件不存在')

  try {
    const { inspection } = await inspectRemote(plugin.url)
    const updated = saveInspection(id, {
      name: inspection.name || fallbackName(plugin.url),
      protocol: inspection.protocol,
      sources: inspection.sources,
      error: null
    })
    return { ok: true, plugin: updated }
  } catch (error) {
    const message = error instanceof Error ? error.message : '检测失败'
    const updated = saveInspection(id, { error: message.slice(0, 480) })
    return { ok: false, error: message, plugin: updated }
  }
})
