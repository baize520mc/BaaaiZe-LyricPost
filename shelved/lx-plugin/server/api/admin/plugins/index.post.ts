import { randomUUID } from 'node:crypto'
import { createApiError } from '../../../utils/apiError'
import { requireAdmin } from '../../../utils/admin/auth'
import { fallbackName, inspectRemote } from '../../../utils/plugins/install'
import { findPluginByUrl, insertPlugin } from '../../../utils/plugins/store'

/** 添加插件：下载脚本 → 沙箱跑一遍 → 入库。整个过程同步完成，失败不入库。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ url?: string; notes?: string }>(event)
  const url = typeof body?.url === 'string' ? body.url.trim() : ''
  if (!url) throw createApiError(400, 'PLUGIN_URL_REQUIRED', '请填写插件地址')
  if (findPluginByUrl(url)) throw createApiError(409, 'PLUGIN_DUPLICATED', '这个地址已经添加过了')

  const { inspection } = await inspectRemote(url)
  if (inspection.protocol === 'lx' && !Object.keys(inspection.sources).length) {
    throw createApiError(400, 'PLUGIN_NO_SOURCE', '插件没有声明任何音源')
  }

  const plugin = insertPlugin({
    id: randomUUID(),
    name: inspection.name || fallbackName(url),
    url,
    protocol: inspection.protocol,
    sources: inspection.sources,
    notes: typeof body?.notes === 'string' ? body.notes.slice(0, 200) : ''
  })
  return { plugin }
})
