import { requireAdmin } from '../../../utils/admin/auth'
import { deleteJobs } from '../../../utils/livephoto/store'
import { writeLog } from '../../../utils/admin/logs'
import { clientIp } from '../../../utils/admin/request'
import { createApiError } from '../../../utils/apiError'

function normalizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, 200)
}

/** 手动过期：立即删除任务与目录（等同过期清理） */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const ids = normalizeIds(body?.ids)
  if (!ids.length) throw createApiError(400, 'COMMON_INVALID_PARAMS', '缺少任务 ID')
  const removed = deleteJobs(ids)
  writeLog({
    level: 'info',
    category: 'admin',
    source: '文件管理',
    message: `手动过期 ${removed} 个文件`,
    ip: clientIp(event),
    meta: { action: 'expire', ids }
  })
  return { ok: true, removed }
})
