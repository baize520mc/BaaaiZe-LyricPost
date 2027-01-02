/**
 * Template D —— 语录（4:5，lyriks 风）
 * 视觉：封面主色竖向渐变满版背景 + 居中大字号歌词 + 底部「封面 + 歌名/歌手/水印」信息组
 *（水印与歌名同属右侧文字列，作为一个整体与封面居中对齐）。
 * 画布宽固定 1179，基准高 1474（= 4:5），歌词过多时向下增长。
 */
import type { PosterConfig, PosterSongMeta, RenderState, TemplateSize } from '../types'
import { roundRectPath, truncateText } from '../canvas'
import {
  FONT_STACK,
  css,
  containCoverRect,
  darken,
  drawBlurredCoverBackground,
  drawCoverInRoundRect,
  drawSolidBackground,
  extractCoverColor,
  inkFor,
  lighten,
  resolveBackgroundBase,
  type InkStyle
} from '../paint'
import { drawEmptyLyrics, drawKaraokeBlock, drawLyricBlock, emptyLyricHeight, fitLyricFontSize, lyricBlockHeight } from '../lyrics'

const D = {
  width: 1179,
  baseHeight: 1474,
  /** 内容内边距（lyriks 24 × 1179/400） */
  padding: 72,
  /** 底部信息行 */
  coverSize: 165,
  coverRadius: 18,
  coverTextGap: 28,
  titleSize: 53,
  titleLine: 64,
  artistSize: 47,
  artistLine: 56,
  gapTitleArtist: 8,
  /** 歌手 → 水印 的间距 */
  gapArtistBrand: 18,
  /** 歌词区 → 信息行 */
  metaGap: 40,
  brandSize: 24,
  brandLine: 30
}

const FONT_MIN = 32
/** 自动字号上限（歌词少时不再撑到 110，观感更克制） */
const FONT_MAX = 84

function hasCover(state: RenderState, cfg: PosterConfig) {
  return cfg.showCover && !!state.coverImage
}

/** 布局用封面矩形：始终按封面图计算，隐藏封面时保留其占位高度与上下留白 */
function coverLayoutRect(state: RenderState) {
  const img = state.coverImage as HTMLImageElement
  if (!img) return null
  return containCoverRect(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    D.padding,
    0,
    D.coverSize,
    D.coverSize
  )
}

/** 底部封面按原比例完整显示的矩形（正方形框内 contain） */
function coverRect(state: RenderState, cfg: PosterConfig) {
  if (!hasCover(state, cfg)) return null
  return coverLayoutRect(state)
}

function songTitle(song: PosterSongMeta) {
  return song.title || '未知歌曲'
}

function subtitle(song: PosterSongMeta, showAlbum: boolean) {
  const artist = song.artist || ''
  const album = showAlbum ? song.album || '' : ''
  if (artist && album) return `${artist} · ${album}`
  return artist || album
}

/** 副标题（歌手 · 专辑），歌名隐藏时整块不画 */
function songSub(state: RenderState, cfg: PosterConfig) {
  return cfg.showSong ? subtitle(state.song, cfg.showAlbum) : ''
}

/** 水印是否作为信息列的一行参与排版 */
function showBrand(cfg: PosterConfig) {
  return cfg.showWatermark && !!cfg.watermark
}

/**
 * 信息列文字团高度：歌名 / 歌手·专辑 / 水印 三行按显隐累加。
 * 三行作为一个整体，在封面右侧垂直居中。
 */
function metaTextH(state: RenderState, cfg: PosterConfig): number {
  let h = 0
  if (cfg.showSong) {
    h = D.titleLine
    if (songSub(state, cfg)) h += D.gapTitleArtist + D.artistLine
  }
  if (showBrand(cfg)) h += (h > 0 ? D.gapArtistBrand : 0) + D.brandLine
  return h
}

/** 底部信息行高度（封面高度与文字团取大者） */
function metaHeight(state: RenderState, cfg: PosterConfig): number {
  const textH = metaTextH(state, cfg)
  const rect = coverLayoutRect(state)
  if (textH <= 0 && !rect) return 0
  return Math.max(textH, rect ? rect.height : 0)
}

/** 信息行文字的左基准线（水印也在这一列，保证与歌名/专辑左对齐） */
function metaTextX(state: RenderState, cfg: PosterConfig): number {
  if (!hasCover(state, cfg)) return D.padding
  const rect = coverLayoutRect(state)
  return rect ? rect.x + rect.width + D.coverTextGap : D.padding
}

/** 歌词区（垂直居中）上下边界 */
function lyricBounds(state: RenderState, cfg: PosterConfig, height: number) {
  const mh = metaHeight(state, cfg)
  return {
    top: D.padding,
    bottom: height - D.padding - mh - (mh > 0 ? D.metaGap : 0)
  }
}

function resolveFontSize(state: RenderState, cfg: PosterConfig): number {
  const bounds = lyricBounds(state, cfg, D.baseHeight)
  return fitLyricFontSize(state.lines, cfg, {
    maxWidth: D.width - D.padding * 2,
    targetHeight: Math.max(bounds.bottom - bounds.top, 160),
    min: FONT_MIN,
    max: FONT_MAX,
    fillRatio: 0.78
  })
}

export function measure(state: RenderState, cfg: PosterConfig): TemplateSize {
  const fs = resolveFontSize(state, cfg)
  const mh = metaHeight(state, cfg)
  const contentH = state.lines.length
    ? lyricBlockHeight(state.lines, cfg, fs)
    : emptyLyricHeight(cfg, fs)
  const needed = Math.round(
    D.padding + contentH + (mh > 0 ? D.metaGap : 0) + mh + D.padding
  )
  return { width: D.width, height: Math.max(D.baseHeight, needed) }
}

/**
 * 背景（lyriks gradient-spotify）：主色顶 → 压暗底部 的竖向渐变；
 * blur 模式 = 模糊封面 + 0.45 压暗（lyriks 的 blur-artwork）。
 */
function drawLyriksBackground(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  height: number
) {
  const base = state.coverImage ? extractCoverColor(state.coverImage) : null

  if (cfg.backgroundMode === 'solid') {
    drawSolidBackground(ctx, resolveBackgroundBase(state, cfg) ?? { r: 46, g: 52, b: 66 }, width, height)
  } else if (cfg.backgroundMode === 'blur' && state.coverImage) {
    drawBlurredCoverBackground(ctx, state.coverImage, width, height, cfg.backgroundBlur)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
    ctx.fillRect(0, 0, width, height)
  } else {
    const c0 = base ? lighten(base, 0.05) : { r: 29, g: 185, b: 84 }
    const mid = base ? darken(base, 0.36) : { r: 20, g: 108, b: 56 }
    const c1 = base ? darken(base, 0.6) : { r: 25, g: 20, b: 20 }
    const g = ctx.createLinearGradient(0, 0, 0, height)
    g.addColorStop(0, css(c0))
    g.addColorStop(0.55, css(mid))
    g.addColorStop(1, css(c1))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, width, height)

    // 顶部轻遮罩，保证浅色封面时白字仍可读
    const scrim = ctx.createLinearGradient(0, 0, 0, height)
    scrim.addColorStop(0, 'rgba(0,0,0,0.06)')
    scrim.addColorStop(0.5, 'rgba(0,0,0,0.14)')
    scrim.addColorStop(1, 'rgba(0,0,0,0.26)')
    ctx.fillStyle = scrim
    ctx.fillRect(0, 0, width, height)
  }

  if (cfg.backgroundDim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(0.9, cfg.backgroundDim)})`
    ctx.fillRect(0, 0, width, height)
  }
}

/** 底部信息组：左侧封面 + 右侧一列（歌名 / 歌手·专辑 / 水印），整组垂直居中 */
function drawMeta(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  height: number,
  ink: InkStyle
) {
  const mh = metaHeight(state, cfg)
  if (mh <= 0) return

  const bottom = height - D.padding
  const textX = metaTextX(state, cfg)
  const metaTop = bottom - mh

  if (hasCover(state, cfg)) {
    const img = state.coverImage as HTMLImageElement
    const y = metaTop + (mh - D.coverSize) / 2
    drawCoverInRoundRect(
      ctx,
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      D.padding,
      y,
      D.coverSize,
      D.coverSize,
      Math.min(cfg.coverRadius * 0.65, 40),
      true,
      ink.text(0.18)
    )
  }

  const maxWidth = Math.max(120, width - textX - D.padding)
  const sub = songSub(state, cfg)
  const textH = metaTextH(state, cfg)

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  // 文字团在信息行内垂直居中（与左侧封面居中对齐）
  let y = metaTop + (mh - textH) / 2

  if (cfg.showSong) {
    ctx.fillStyle = ink.text(1)
    ctx.font = `600 ${D.titleSize}px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, songTitle(state.song), maxWidth), textX, y)
    y += D.titleLine

    if (sub) {
      y += D.gapTitleArtist
      ctx.fillStyle = ink.text(0.7)
      ctx.font = `600 ${D.artistSize}px ${FONT_STACK}`
      ctx.fillText(truncateText(ctx, sub, maxWidth), textX, y)
      y += D.artistLine
    }
  }

  if (showBrand(cfg)) {
    if (cfg.showSong) y += D.gapArtistBrand
    ctx.fillStyle = ink.text(0.52)
    ctx.font = `400 ${D.brandSize}px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, cfg.watermark, maxWidth), textX, y)
  }

  ctx.restore()
}

export function draw(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig) {
  const { width, height } = measure(state, cfg)
  const fs = resolveFontSize(state, cfg)
  const bounds = lyricBounds(state, cfg, height)

  ctx.clearRect(0, 0, width, height)
  ctx.save()
  if (cfg.cardRadius > 0) {
    roundRectPath(ctx, 0, 0, width, height, cfg.cardRadius)
    ctx.clip()
  }

  drawLyriksBackground(ctx, state, cfg, width, height)

  const ink = inkFor(cfg.backgroundMode, resolveBackgroundBase(state, cfg))

  if (state.lines.length) {
    const blockH = lyricBlockHeight(state.lines, cfg, fs)
    const areaH = bounds.bottom - bounds.top
    const y = bounds.top + Math.max(0, (areaH - blockH) / 2)
    if (state.karaoke) {
      drawKaraokeBlock(ctx, state.lines, cfg, {
        x: D.padding,
        y,
        maxWidth: width - D.padding * 2,
        fs,
        align: cfg.textAlign,
        ink: ink.text,
        shadow: ink.shadow,
        karaoke: state.karaoke,
        baseColor: ink.text(0.3)
      })
    } else {
      drawLyricBlock(ctx, state.lines, cfg, {
        x: D.padding,
        y,
        maxWidth: width - D.padding * 2,
        fs,
        align: cfg.textAlign,
        ink: ink.text,
        shadow: ink.shadow
      })
    }
  } else {
    // 未选中歌词：歌词样式占位，在歌词区内垂直居中
    const emptyH = emptyLyricHeight(cfg, fs)
    const areaH = bounds.bottom - bounds.top
    drawEmptyLyrics(ctx, cfg, {
      x: D.padding,
      y: bounds.top + Math.max(0, (areaH - emptyH) / 2),
      maxWidth: width - D.padding * 2,
      fs,
      align: cfg.textAlign,
      ink: ink.text,
      shadow: ink.shadow
    })
  }

  drawMeta(ctx, state, cfg, width, height, ink)
  ctx.restore()
}
