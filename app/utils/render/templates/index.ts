/**
 * 海报模板注册表
 * 新增模板：实现 measure/draw 两个函数，再在 POSTER_TEMPLATES 里注册一行即可。
 */
import type { PosterConfig, RenderState, TemplateId, TemplateSize, TextAlign } from '../types'
import { draw as drawA, measure as measureA } from './templateA'
import { draw as drawB, measure as measureB } from './templateB'
import { draw as drawC, measure as measureC } from './templateC'
import { draw as drawD, measure as measureD } from './templateD'

/**
 * 模板能力：参数面板据此**只显示该模板真正支持的设置**（而不是显示后置灰）。
 * 新增模板时按实际绘制逻辑填写。
 */
export interface TemplateCapabilities {
  /** 背景模式（渐变 / 模糊封面 / 纯色）+ 压暗 + 模糊强度 */
  background: boolean
  /** 卡片整体圆角（>0 时导出图四角透明） */
  cardRadius: boolean
  /** 封面圆角 */
  coverRadius: boolean
  /** 是否显示「封面」显隐开关；false 时始终显示封面 */
  coverSwitch: boolean
}

export interface PosterTemplate {
  id: TemplateId
  /** 面板展示名 */
  name: string
  /** 画幅描述 */
  ratio: string
  /** 一句话说明 */
  desc: string
  /** 切换到此模板时的默认歌词对齐 */
  defaultAlign: TextAlign
  /** 缩略图宽高比（选择器 mock 用） */
  thumbRatio: number
  /** mock 里画几条歌词条 */
  previewBars: number
  /** 支持哪些参数 */
  caps: TemplateCapabilities
  measure(state: RenderState, cfg: PosterConfig): TemplateSize
  draw(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig): void
}

const FULL_CAPS: TemplateCapabilities = { background: true, cardRadius: true, coverRadius: true, coverSwitch: true }

export const POSTER_TEMPLATES: Record<TemplateId, PosterTemplate> = {
  templateA: {
    id: 'templateA',
    name: '方卡',
    ratio: '1:1',
    desc: '封面主色渐变 · 歌词左起',
    defaultAlign: 'left',
    thumbRatio: 1,
    previewBars: 4,
    caps: FULL_CAPS,
    measure: measureA,
    draw: drawA
  },
  templateB: {
    id: 'templateB',
    name: '竖版',
    ratio: '9:16',
    desc: '满宽大封面 · 歌词紧随其下 · 右侧落款',
    defaultAlign: 'left',
    thumbRatio: 9 / 16,
    previewBars: 3,
    caps: { ...FULL_CAPS, coverSwitch: false },
    measure: measureB,
    draw: drawB
  },
  templateC: {
    id: 'templateC',
    name: '专辑',
    ratio: '2:3',
    desc: '米白相纸 · 满宽方形封面 · 六格调色条 · 全大写标题',
    defaultAlign: 'left',
    thumbRatio: 1179 / 1769,
    previewBars: 4,
    caps: { background: false, cardRadius: false, coverRadius: false, coverSwitch: true },
    measure: measureC,
    draw: drawC
  },
  templateD: {
    id: 'templateD',
    name: '语录',
    ratio: '4:5',
    desc: '满版歌词 · 居中 · 封面渐变底',
    defaultAlign: 'center',
    thumbRatio: 4 / 5,
    previewBars: 4,
    caps: { background: true, cardRadius: true, coverRadius: true, coverSwitch: true },
    measure: measureD,
    draw: drawD
  }
}

export const TEMPLATE_LIST: PosterTemplate[] = Object.values(POSTER_TEMPLATES)

export function getTemplate(id: TemplateId): PosterTemplate {
  return POSTER_TEMPLATES[id] ?? POSTER_TEMPLATES.templateA
}
