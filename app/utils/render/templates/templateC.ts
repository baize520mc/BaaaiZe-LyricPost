/**
 * Template C —— 专辑（2:3，拍立得 / 米白相纸风）
 *
 * 版式（严格照参考图复刻）：
 *   米白纸面 → 顶部方形封面（四周留米白边框，方角、无描边）
 *   → 封面下方一条满宽 6 格调色条（颜色取自封面）
 *   → 全大写大标题（左）→ 歌手（左）→ 小字号歌词（左）
 *   → 页脚：左水印（右）专辑名。
 *
 * 画布宽固定 1179、基准高 1769（2:3）；歌词过多时向下增长。
 * 不使用圆角裁切、不使用模糊封面背景（与参考图一致）。
 */
import type { PosterConfig, RenderState, TemplateSize } from '../types'
import { truncateText } from '../canvas'
import { FONT_STACK, containCoverRect, css, drawCoverInRoundRect, extractCoverPalette } from '../paint'
import { drawEmptyLyrics, drawKaraokeBlock, drawLyricBlock, emptyLyricHeight, fitLyricFontSize, lyricBlockHeight } from '../lyrics'

const C = {
  width: 1179,
  /** 2:3 */
  baseHeight: 1769,
  /** 相纸边距：封面左右各留约 4% */
  cardInset: 47,
  photoTop: 58,
  photoSize: 1085,
  /** 封面 → 调色条留白 / 调色条高度（满宽） */
  paletteGap: 40,
  paletteHeight: 36,
  /** 调色条 → 标题 */
  titleGap: 46,
  titleSize: 88,
  titleLine: 100,
  gapTitleArtist: 8,
  artistSize: 46,
  artistLine: 54,
  /** 歌手 → 歌词 */
  artistToLyric: 46,
  /** 歌词 → 页脚 */
  lyricToFooter: 28,
  footerSize: 26,
  footerLine: 32,
  footerPadding: 54
}

const FONT_MIN = 22
const FONT_MAX = 44

/** 米白相纸 */
const PAPER = '#EDE9D7'
/** 近黑墨色 */
const INK = '#1A1A17'
const INK_ARTIST = '#23231F'
const INK_LYRIC = '#46423A'
const INK_FOOTER = '#3A372F'

/** 6 格调色条的宽度比例（参考图里 6 块宽度不等） */
const PALETTE_WEIGHTS = [0.2, 0.18, 0.17, 0.16, 0.15, 0.14]

/** 无封面时的兜底色带（近黑 → 米灰，与参考图同一明度走向） */
const FALLBACK_PALETTE = [
  '#2B2724',
  '#4B4241',
  '#8A6F6B',
  '#C09690',
  '#C8CBCD',
  '#DFE2DD'
]

function hasCover(state: RenderState, cfg: PosterConfig) {
  return cfg.showCover && !!state.coverImage
}

/** 布局用照片矩形：忽略显隐，用于计算隐藏封面后扣除的竖向空间 */
function coverLayoutRect(state: RenderState) {
  const img = state.coverImage as HTMLImageElement
  if (!img) return null
  return containCoverRect(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    C.cardInset,
    C.photoTop,
    C.photoSize,
    C.photoSize
  )
}

/** 相纸照片按原比例完整显示的矩形（正方形框内 contain） */
function coverRect(state: RenderState, cfg: PosterConfig) {
  if (!hasCover(state, cfg)) return null
  return coverLayoutRect(state)
}

/** 歌词行距：参考图约 1.5 倍，用户调小也不低于 1.45 */
function lyricCfg(cfg: PosterConfig): PosterConfig {
  return { ...cfg, lineHeight: Math.max(cfg.lineHeight, 1.45) }
}

function photoBottom(state: RenderState, cfg: PosterConfig): number {
  const rect = coverRect(state, cfg)
  return rect ? rect.y + rect.height : C.photoTop
}

/** 调色条下沿 */
function paletteBottom(state: RenderState, cfg: PosterConfig): number {
  return photoBottom(state, cfg) + C.paletteGap + C.paletteHeight
}

/** 标题顶部 y */
function headTop(state: RenderState, cfg: PosterConfig): number {
  return paletteBottom(state, cfg) + C.titleGap
}

/** 歌词区顶部 y */
function lyricTop(state: RenderState, cfg: PosterConfig): number {
  const head = cfg.showSong ? C.titleLine + C.gapTitleArtist + C.artistLine : 0
  return headTop(state, cfg) + head + C.artistToLyric
}

/** 页脚高度（贴底） */
function footerHeight(cfg: PosterConfig): number {
  return C.footerLine + C.footerPadding
}

/** 基准高度：隐藏封面时扣除照片占用的竖向空间，保留原有下方留白 */
function baseHeight(state: RenderState, cfg: PosterConfig): number {
  if (hasCover(state, cfg)) return C.baseHeight
  const rect = coverLayoutRect(state)
  const removed = rect ? rect.height : C.photoSize
  return Math.max(Math.round(C.baseHeight - removed), 0)
}

/** 有效歌词字号（基于基准高度，避免行数影响整体密度） */
function resolveFontSize(state: RenderState, cfg: PosterConfig): number {
  const avail = baseHeight(state, cfg) - lyricTop(state, cfg) - C.lyricToFooter - footerHeight(cfg)
  return fitLyricFontSize(state.lines, lyricCfg(cfg), {
    maxWidth: C.width - C.cardInset * 2,
    targetHeight: Math.max(avail, 120),
    min: FONT_MIN,
    max: FONT_MAX,
    fillRatio: 0.95
  })
}

export function measure(state: RenderState, cfg: PosterConfig): TemplateSize {
  const fs = resolveFontSize(state, cfg)
  const lcfg = lyricCfg(cfg)
  const contentH = state.lines.length
    ? lyricBlockHeight(state.lines, lcfg, fs)
    : emptyLyricHeight(lcfg, fs)
  const needed = Math.round(
    lyricTop(state, cfg) + contentH + C.lyricToFooter + footerHeight(cfg)
  )
  return { width: C.width, height: Math.max(baseHeight(state, cfg), needed) }
}

function drawPhoto(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig) {
  if (!hasCover(state, cfg)) return
  const img = state.coverImage
  // 方角、无描边：与参考图的“拍立得照片”一致
  drawCoverInRoundRect(
    ctx,
    img,
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    C.cardInset,
    C.photoTop,
    C.photoSize,
    C.photoSize,
    0,
    false
  )
}

/** 满宽 6 格调色条：颜色取自封面，从暗到亮 */
function drawPalette(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  width: number,
  top: number
) {
  const extracted = state.coverImage ? extractCoverPalette(state.coverImage, 6) : []
  const colors =
    extracted.length >= 2 ? extracted.map((c) => css(c)) : FALLBACK_PALETTE

  let x = 0
  const total = PALETTE_WEIGHTS.reduce((a, b) => a + b, 0)
  for (let i = 0; i < colors.length; i++) {
    const w = i === colors.length - 1
      ? width - x
      : (width * (PALETTE_WEIGHTS[i] ?? 0)) / total
    ctx.fillStyle = colors[i]
    ctx.fillRect(x, top, Math.ceil(w) + 1, C.paletteHeight)
    x += w
  }
}

/** 压缩字距（部分浏览器支持 ctx.letterSpacing，不支持时静默忽略） */
function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string) {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  try {
    c.letterSpacing = value
  } catch {
    /* ignore */
  }
}

/** 全大写大标题（左）+ 歌手（左） */
function drawHeadline(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  top: number
) {
  const maxWidth = width - C.cardInset * 2

  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'

  // 标题：特粗、紧字距、全大写
  const title = truncateText(
    ctx,
    (state.song.title || '未知歌曲').toUpperCase(),
    maxWidth
  )
  ctx.fillStyle = INK
  ctx.font = `600 ${C.titleSize}px ${FONT_STACK}`
  setLetterSpacing(ctx, '-2px')
  ctx.fillText(title, C.cardInset, top + 6)
  setLetterSpacing(ctx, '0px')

  // 歌手
  if (state.song.artist) {
    ctx.fillStyle = INK_ARTIST
    ctx.font = `500 ${C.artistSize}px ${FONT_STACK}`
    ctx.fillText(
      truncateText(ctx, state.song.artist, maxWidth),
      C.cardInset,
      top + C.titleLine + C.gapTitleArtist
    )
  }
  ctx.restore()
}

/** 页脚：左水印 / 右专辑 */
function drawFooter(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  height: number
) {
  const baseline = height - C.footerPadding

  ctx.save()
  ctx.textBaseline = 'alphabetic'
  ctx.font = `400 ${C.footerSize}px ${FONT_STACK}`

  if (cfg.showWatermark && cfg.watermark) {
    ctx.textAlign = 'left'
    ctx.fillStyle = INK_FOOTER
    ctx.fillText(
      truncateText(ctx, cfg.watermark, width * 0.55),
      C.cardInset,
      baseline
    )
  }

  if (cfg.showAlbum && state.song.album) {
    ctx.textAlign = 'right'
    ctx.fillStyle = 'rgba(58, 55, 47, 0.72)'
    ctx.fillText(
      truncateText(ctx, state.song.album, width * 0.42),
      width - C.cardInset,
      baseline
    )
  }
  ctx.restore()
}

export function draw(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig) {
  const { width, height } = measure(state, cfg)
  const lcfg = lyricCfg(cfg)
  const fs = resolveFontSize(state, cfg)

  ctx.clearRect(0, 0, width, height)

  // 米白纸面（不裁圆角、不用模糊封面背景）
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, width, height)

  drawPhoto(ctx, state, cfg)
  drawPalette(ctx, state, width, paletteBottom(state, cfg) - C.paletteHeight)

  if (cfg.showSong) drawHeadline(ctx, state, cfg, width, headTop(state, cfg))

  const top = lyricTop(state, cfg)

  if (state.lines.length) {
    if (state.karaoke) {
      // 视频：整块歌词 + 卡拉 OK（未唱 = 墨色变淡 → 已唱 = 用户选的高亮色）
      drawKaraokeBlock(ctx, state.lines, lcfg, {
        x: C.cardInset,
        y: top,
        maxWidth: width - C.cardInset * 2,
        fs,
        align: cfg.textAlign,
        color: INK_LYRIC,
        ink: (alpha = 1) => (alpha >= 1 ? INK_LYRIC : `rgba(70,66,58,${alpha})`),
        shadow: 'rgba(255,255,255,0.4)',
        karaoke: state.karaoke,
        baseColor: 'rgba(70,66,58,0.32)'
      })
    } else {
      drawLyricBlock(ctx, state.lines, lcfg, {
        x: C.cardInset,
        y: top,
        maxWidth: width - C.cardInset * 2,
        fs,
        align: cfg.textAlign,
        color: INK_LYRIC,
        ink: (alpha = 1) => (alpha >= 1 ? INK_LYRIC : `rgba(70,66,58,${alpha})`),
        shadow: 'rgba(255,255,255,0.4)'
      })
    }
  } else {
    // 未选中歌词：歌词样式占位（墨色主行 + 浅墨翻译行），紧接标题下方
    drawEmptyLyrics(ctx, lcfg, {
      x: C.cardInset,
      y: top,
      maxWidth: width - C.cardInset * 2,
      fs,
      align: cfg.textAlign,
      color: INK_LYRIC,
      ink: (alpha = 1) => (alpha >= 1 ? INK_LYRIC : `rgba(70,66,58,${alpha})`),
      shadow: 'rgba(255,255,255,0.4)'
    })
  }

  drawFooter(ctx, state, cfg, width, height)
}
