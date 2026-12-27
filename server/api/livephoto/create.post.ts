import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { generateCode } from '../../utils/livephoto/code'
import { packIosMovie, packIosStill, packMotionPhoto, createZip } from '../../utils/livephoto/pack'
import { enqueueLivePhoto } from '../../utils/livephoto/queue'
import { createJob, getJobById, jobDir, updateJob } from '../../utils/livephoto/store'

const MAX_STILL_BYTES = 16 * 1024 * 1024
const MAX_CLIP_BYTES = 64 * 1024 * 1024

function readField(parts: Awaited<ReturnType<typeof readMultipartFormData>>, name: string): string {
  const part = parts?.find((item) => item.name === name && item.data)
  return part ? part.data.toString('utf8').trim() : ''
}

export default defineEventHandler(async (event) => {
  const parts = await readMultipartFormData(event)
  const still = parts?.find((item) => item.name === 'still')
  const clip = parts?.find((item) => item.name === 'clip')
  if (!still?.data?.length) throw createError({ statusCode: 400, message: '缺少静止图（still）' })
  if (!clip?.data?.length) throw createError({ statusCode: 400, message: '缺少视频（clip）' })
  if (still.data.length > MAX_STILL_BYTES) throw createError({ statusCode: 413, message: '静止图过大' })
  if (clip.data.length > MAX_CLIP_BYTES) throw createError({ statusCode: 413, message: '视频过大' })

  const id = randomUUID()
  const code = generateCode()
  const template = readField(parts, 'template') || 'templateA'
  const lineText = readField(parts, 'lineText').slice(0, 200)
  const lineStart = Number(readField(parts, 'lineStart') || 0)
  const lineEnd = Number(readField(parts, 'lineEnd') || 0)

  createJob({ id, code, template, lineText, lineStart, lineEnd })
  const dir = jobDir(id)
  const stillPath = join(dir, 'still.jpg')
  const clipPath = join(dir, 'clip.mp4')
  await writeFile(stillPath, still.data)
  await writeFile(clipPath, clip.data)
  updateJob(id, { status: 'queued', jpgPath: stillPath })

  const position = enqueueLivePhoto(id, async (ctx) => {
    ctx.setProgress(10, 'packing')
    const [stillBuf, clipBuf] = await Promise.all([readFile(stillPath), readFile(clipPath)])

    // 安卓：单文件 Motion Photo
    const motion = packMotionPhoto(stillBuf, clipBuf)
    const motionPath = join(dir, 'live.jpg')
    await writeFile(motionPath, motion)
    updateJob(id, { motionPath })
    ctx.setProgress(45, 'packing')

    // iOS：同 UUID 的静止图 + MOV，外加一个 .pvt 兜底包
    // 文件名必须同 basename（IMG_XXXX.JPG / IMG_XXXX.MOV），Photos 才会把这对文件当一张实况照片
    const identifier = randomUUID().toUpperCase()
    const iosStill = packIosStill(stillBuf, identifier)
    const iosStillPath = join(dir, `IMG_${code}.JPG`)
    await writeFile(iosStillPath, iosStill)
    // 对外下载的「静止图」用带 Apple:ContentIdentifier 的版本，和 MOV 成对
    updateJob(id, { jpgPath: iosStillPath })

    const movPath = join(dir, `IMG_${code}.MOV`)
    let movBytes: Buffer
    try {
      await packIosMovie(clipPath, movPath, identifier)
      movBytes = await readFile(movPath)
    } catch {
      // 没有 ffmpeg 时至少给一份可播放的 MOV 命名文件，.pvt 里也能取出画面
      await writeFile(movPath, clipBuf)
      movBytes = clipBuf
    }
    updateJob(id, { movPath })
    ctx.setProgress(80, 'packing')

    const pvt = createZip([
      { name: `IMG_${code}.JPG`, data: iosStill },
      { name: `IMG_${code}.MOV`, data: movBytes }
    ])
    const pvtPath = join(dir, 'live.pvt')
    await writeFile(pvtPath, pvt)
    updateJob(id, { pvtPath })
    ctx.setProgress(95, 'packing')
  })

  const created = getJobById(id)
  return {
    code,
    jobId: id,
    position,
    expiresAt: created?.expiresAt ?? Date.now() + Number(process.env.RENDER_TTL_MINUTES || 15) * 60_000
  }
})
