/**
 * 图片导出（纯前端）
 * 用独立全分辨率 canvas 重新 drawFrame（与预览同一内核），toBlob 下载。
 */
import { drawFrame, measurePoster } from './drawFrame'
import type { PosterConfig, RenderState, TemplateSize } from './types'

export type ExportFormat = 'png' | 'jpeg'

const ensureCanvas = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/**
 * 渲染海报到全分辨率 canvas（无 DPR 缩放，导出用）
 */
export function renderPosterToCanvas(
  state: RenderState,
  cfg: PosterConfig,
  size?: TemplateSize
): HTMLCanvasElement {
  const dim = size ?? measurePoster(state, cfg)
  const canvas = ensureCanvas(dim.width, dim.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 canvas 上下文')
  drawFrame(ctx, state, cfg)
  return canvas
}

/**
 * 渲染海报为 Blob（不触发下载）——Live 图需要把静止图上传给服务端
 */
export async function renderPosterBlob(
  state: RenderState,
  cfg: PosterConfig,
  size?: TemplateSize,
  format: ExportFormat = 'jpeg',
  scale = 2
): Promise<Blob> {
  const dim = size ?? measurePoster(state, cfg)
  const canvas = ensureCanvas(Math.round(dim.width * scale), Math.round(dim.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 canvas 上下文')
  ctx.scale(scale, scale)
  drawFrame(ctx, state, cfg)

  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png'
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('渲染失败'))),
      mime,
      format === 'jpeg' ? 0.92 : undefined
    )
  })
}

/**
 * 导出图片并触发下载
 * @param scale 导出放大倍数（默认 2，1179px 基准 → 2358px）
 */
export async function exportPosterImage(
  state: RenderState,
  cfg: PosterConfig,
  size?: TemplateSize,
  format: ExportFormat = 'png',
  scale = 2,
  filename = 'lyric-poster'
): Promise<void> {
  const dim = size ?? measurePoster(state, cfg)
  const canvas = ensureCanvas(Math.round(dim.width * scale), Math.round(dim.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 canvas 上下文')
  ctx.scale(scale, scale)
  drawFrame(ctx, state, cfg)

  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png'
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('渲染失败'))),
      mime,
      format === 'jpeg' ? 0.92 : undefined
    )
  })

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${filename}.${format === 'jpeg' ? 'jpg' : 'png'}`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
