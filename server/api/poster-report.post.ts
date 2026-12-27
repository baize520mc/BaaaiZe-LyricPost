import { createApiError } from '../utils/apiError'
import { clientIp } from '../utils/admin/request'
import { writeLog } from '../utils/admin/logs'
import { POSTER_MODE_LABELS, recordPoster, type PosterMode } from '../utils/admin/posters'

const MODES: PosterMode[] = ['image', 'video', 'live']

/** 前端导出结果上报（成功 / 失败） */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  if (!body || typeof body !== 'object') throw createApiError(400, 'COMMON_INVALID_PARAMS', '无效的上报内容')
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
  const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 200) : ''
  if (!title && !artist) throw createApiError(400, 'COMMON_INVALID_PARAMS', '缺少歌曲信息')
  const cover = typeof body.cover === 'string' ? body.cover.trim().slice(0, 1000) : ''
  const template = typeof body.template === 'string' ? body.template.trim().slice(0, 60) : ''
  const mode = (MODES.includes(body.mode as PosterMode) ? body.mode : 'image') as PosterMode
  const success = body.success === true || body.success === 1 || body.success === '1'
  const error = success ? null : String(body.error || '渲染失败').trim().slice(0, 400)
  const lineCount = Number.isFinite(Number(body.lineCount)) ? Math.max(0, Math.round(Number(body.lineCount))) : null
  const duration = Number.isFinite(Number(body.duration)) ? Number(body.duration) : null
  const record = recordPoster({ title, artist, cover, template, mode, success, error, lineCount, duration })
  writeLog({
    level: success ? 'info' : 'error',
    category: 'frontend',
    source: '海报导出',
    message: `${success ? '成功' : '失败'}导出${POSTER_MODE_LABELS[mode]}：${title}${artist ? ` - ${artist}` : ''}${error ? `（${error}）` : ''}`,
    ip: clientIp(event),
    meta: { posterId: record.id, template, mode, success, error }
  })
  return { ok: true, id: record.id }
})
