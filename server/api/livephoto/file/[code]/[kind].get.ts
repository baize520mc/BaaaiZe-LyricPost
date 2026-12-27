import { createReadStream, existsSync, statSync } from 'node:fs'
import { getJobByCode } from '../../../../utils/livephoto/store'

const FILES: Record<string, { field: 'motionPath' | 'pvtPath' | 'movPath' | 'jpgPath'; type: string; ext: string }> = {
  motion: { field: 'motionPath', type: 'image/jpeg', ext: 'jpg' },
  still: { field: 'jpgPath', type: 'image/jpeg', ext: 'JPG' },
  mov: { field: 'movPath', type: 'video/quicktime', ext: 'MOV' },
  pvt: { field: 'pvtPath', type: 'application/zip', ext: 'pvt' }
}

export default defineEventHandler((event) => {
  const code = (getRouterParam(event, 'code') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
  const kind = getRouterParam(event, 'kind') || ''
  const meta = FILES[kind]
  if (!meta) throw createError({ statusCode: 404, message: '未知文件类型' })

  const job = getJobByCode(code)
  if (!job) throw createError({ statusCode: 404, message: '短码不存在或已过期' })
  if (job.expiresAt < Date.now()) throw createError({ statusCode: 410, message: '文件已过期' })

  const path = job[meta.field]
  if (!path || !existsSync(path)) throw createError({ statusCode: 404, message: '文件还没准备好' })

  // 静止图与 MOV 必须同 basename（IMG_XXXXX.JPG / IMG_XXXXX.MOV），iOS 相册才认成一对实况照片
  const filename = kind === 'motion'
    ? `${code}-motion.${meta.ext}`
    : kind === 'pvt'
      ? `${code}.${meta.ext}`
      : `IMG_${code}.${meta.ext}`
  setResponseHeaders(event, {
    'Content-Type': meta.type,
    'Content-Length': String(statSync(path).size),
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'private, max-age=600'
  })
  return sendStream(event, createReadStream(path))
})
