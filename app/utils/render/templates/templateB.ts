/**
 * Template B —— 竖版（9:16）
 * 参考「灵动歌词」App 分享卡片（非开源，仅参考版式）。
 * 视觉：模糊/渐变背景 + 顶部大封面（左右各留 5%）+ 封面下左对齐歌词 + 右对齐歌名/专辑/水印。
 * 画布宽固定 1179，基准高 2096（9:16）；歌词过多时向下增长（不压缩字号至不可读）。
 */
import type { PosterConfig, PosterSongMeta, RenderState, TemplateSize } from '../types'
import { roundRectPath, truncateText } from '../canvas'
import { FONT_STACK, containCoverRect, drawBackground, drawCoverInRoundRect, inkFor, resolveBackgroundBase, type InkStyle } from '../paint'
import { drawEmptyLyrics, drawKaraokeBlock, drawLyricBlock, emptyLyricHeight, fitLyricFontSize, lyricBlockHeight } from '../lyrics'

const B = {
  width: 1179,
  baseHeight: 2096,
  /** 左右各留 5% 白边 → 封面宽 1061 */
  paddingX: 59,
  /** 大封面（左右各留 5%，接近满宽） */
  coverTop: 96,
  coverSize: 1061,
  /** 封面圆角相对 coverRadius 的放大倍数 */
  coverRadiusScale: 1.6,
  coverRadiusMax: 64,
  /** 封面与歌词的间距 */
  coverToLyric: 72,
  /** 底部信息 */
  bottomPadding: 88,
  titleSize: 46,
  titleLine: 58,
  artistSize: 30,
  artistLine: 40,
  brandSize: 24,
  brandLine: 30,
  gapTitleArtist: 10,
  gapArtistBrand: 22,
  /** 歌词区与底部信息的最小间距 */
  metaGap: 40
}

const FONT_MIN = 30
const FONT_MAX = 96

function hasBigCover(state: RenderState, cfg: PosterConfig) {
  // 竖版始终显示封面，不受封面显隐开关影响
  return !!state.coverImage
}

/** 布局用大封面矩形：忽略显隐，用于计算隐藏封面后扣除的竖向空间 */
function coverLayoutRect(state: RenderState) {
  const img = state.coverImage as HTMLImageElement
  if (!img) return null
  return containCoverRect(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    B.paddingX,
    B.coverTop,
    B.coverSize,
    B.coverSize
  )
}

/** 大封面按原比例完整显示的矩形（正方形框内 contain） */
function coverRect(state: RenderState, cfg: PosterConfig) {
  if (!hasBigCover(state, cfg)) return null
  return coverLayoutRect(state)
}

/** 歌词区顶部 y */
function lyricTop(state: RenderState, cfg: PosterConfig): number {
  const rect = coverRect(state, cfg)
  return rect ? rect.y + rect.height + B.coverToLyric : B.coverTop
}

/** 底部信息块高度（歌名/歌手 + 水印；全隐藏则为 0） */
function bottomHeight(cfg: PosterConfig): number {
  const text = cfg.showSong ? B.titleLine + B.gapTitleArtist + B.artistLine : 0
  const brand = cfg.showWatermark && cfg.watermark ? (text ? B.gapArtistBrand : 0) + B.brandLine : 0
  const content = text + brand
  return content > 0 ? content + B.bottomPadding : 0
}

/** 计算有效歌词字号（基于基准高度，避免歌词越多整体越挤） */
function resolveFontSize(state: RenderState, cfg: PosterConfig): number {
  const avail = B.baseHeight - lyricTop(state, cfg) - B.metaGap - bottomHeight(cfg)
  return fitLyricFontSize(state.lines, cfg, {
    maxWidth: B.width - B.paddingX * 2,
    targetHeight: Math.max(avail, 160),
    min: FONT_MIN,
    max: FONT_MAX,
    fillRatio: 0.84
  })
}

export function measure(state: RenderState, cfg: PosterConfig): TemplateSize {
  const fs = resolveFontSize(state, cfg)
  const contentH = state.lines.length
    ? lyricBlockHeight(state.lines, cfg, fs)
    : emptyLyricHeight(cfg, fs)
  const needed = Math.round(lyricTop(state, cfg) + contentH + B.metaGap + bottomHeight(cfg))
  const height = Math.max(B.baseHeight, needed)
  return { width: B.width, height }
}

/** 顶部居中大封面（带投影 + 细描边） */
function drawBigCover(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number
) {
  if (!hasBigCover(state, cfg)) return
  const img = state.coverImage as HTMLImageElement
  const rect = coverRect(state, cfg)
  if (!rect) return
  const radius = Math.min(cfg.coverRadius * B.coverRadiusScale, B.coverRadiusMax)

  // 投影
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = 56
  ctx.shadowOffsetY = 22
  roundRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fill()
  ctx.restore()

  drawCoverInRoundRect(
    ctx,
    img,
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    B.paddingX,
    B.coverTop,
    B.coverSize,
    B.coverSize,
    radius
  )
}

/** 右下角歌名 / 歌手 / 水印（右对齐） */
function drawBottomMeta(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  height: number,
  ink: InkStyle
) {
  const bh = bottomHeight(cfg)
  if (bh <= 0) return

  const right = width - B.paddingX
  const bottom = height - B.bottomPadding
  const hasBrand = cfg.showWatermark && !!cfg.watermark

  ctx.save()
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'

  let y = bottom
  if (hasBrand) {
    y -= B.brandLine
    ctx.fillStyle = ink.text(0.45)
    ctx.font = `400 ${B.brandSize}px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, cfg.watermark, width - B.paddingX * 2), right, y + 6)
    if (cfg.showSong) y -= B.gapArtistBrand
  }

  if (cfg.showSong) {
    // 歌手 / 专辑
    y -= B.artistLine
    const sub = subtitle(state.song, cfg.showAlbum)
    if (sub) {
      ctx.fillStyle = ink.text(0.7)
      ctx.font = `400 ${B.artistSize}px ${FONT_STACK}`
      ctx.fillText(truncateText(ctx, sub, width - B.paddingX * 2), right, y + 4)
    }
    // 歌名
    y -= B.gapTitleArtist + B.titleLine
    ctx.fillStyle = ink.text(1)
    ctx.font = `600 ${B.titleSize}px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, songTitle(state.song), width - B.paddingX * 2), right, y)
  }
  ctx.restore()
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

export function draw(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig) {
  const { width, height } = measure(state, cfg)
  const fs = resolveFontSize(state, cfg)

  ctx.clearRect(0, 0, width, height)
  ctx.save()
  if (cfg.cardRadius > 0) {
    roundRectPath(ctx, 0, 0, width, height, cfg.cardRadius)
    ctx.clip()
  }

  drawBackground(ctx, state, cfg, width, height)
  const ink = inkFor(cfg.backgroundMode, resolveBackgroundBase(state, cfg))
  drawBigCover(ctx, state, cfg, width)

  const top = lyricTop(state, cfg)
  if (state.lines.length) {
    // 歌词紧贴封面下方，左边缘与封面左边缘对齐
    if (state.karaoke) {
      drawKaraokeBlock(ctx, state.lines, cfg, {
        x: B.paddingX,
        y: top,
        maxWidth: B.coverSize,
        fs,
        align: cfg.textAlign,
        ink: ink.text,
        shadow: ink.shadow,
        karaoke: state.karaoke,
        baseColor: ink.text(0.3)
      })
    } else {
      drawLyricBlock(ctx, state.lines, cfg, {
        x: B.paddingX,
        y: top,
        maxWidth: B.coverSize,
        fs,
        align: cfg.textAlign,
        ink: ink.text,
        shadow: ink.shadow
      })
    }
  } else {
    // 未选中歌词：歌词样式占位，紧接封面下方（与真实歌词同一位置）
    drawEmptyLyrics(ctx, cfg, {
      x: B.paddingX,
      y: top,
      maxWidth: B.coverSize,
      fs,
      align: cfg.textAlign,
      ink: ink.text,
      shadow: ink.shadow
    })
  }

  drawBottomMeta(ctx, state, cfg, width, height, ink)
  ctx.restore()
}
