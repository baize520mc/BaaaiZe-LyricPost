/**
 * 海报渲染入口（模板分发器）
 *
 * 预览（PosterCanvas）与导出（exportImage）都调用这里，保证所见即所得。
 * 具体排版逻辑在 utils/render/templates/ 下按模板拆分，公共绘制能力在 paint.ts / lyrics.ts。
 */
import type { PosterConfig, RenderState, TemplateSize } from './types'
import { getTemplate } from './templates/index'

export type { PosterConfig, RenderState, TemplateSize } from './types'
export { defaultPosterConfig, POSTER_LIMITS } from './types'
export { TEMPLATE_LIST, POSTER_TEMPLATES, getTemplate } from './templates/index'
export type { PosterTemplate } from './templates/index'

/** 测量当前模板 + 当前歌词的画布尺寸 */
export function measurePoster(state: RenderState, cfg: PosterConfig): TemplateSize {
  return getTemplate(cfg.templateId).measure(state, cfg)
}

/**
 * 绘制一帧
 * 调用方负责先把画布尺寸设为 measurePoster 的结果（导出时还要额外 ctx.scale）。
 */
export function drawFrame(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig) {
  getTemplate(cfg.templateId).draw(ctx, state, cfg)
}
