/**
 * Template A —— 方卡（1:1）
 * 视觉：封面主色渐变卡片 + 左侧歌词 + 底部歌名/歌手/水印 + 右下封面缩略图。
 * 画布宽固定 1179，显示封面时最小高 1179（1:1）；隐藏封面时随歌词与页脚内容收缩。
 */
import type {
  PosterConfig,
  PosterSongMeta,
  RenderState,
  TemplateSize
} from '../types'
import { roundRectPath, truncateText } from '../canvas'
import {
  FONT_STACK,
  drawBackground,
  drawCoverInRoundRect,
  inkFor,
  resolveBackgroundBase,
  type InkStyle
} from '../paint'
import {
  drawEmptyLyrics,
  drawKaraokeBlock,
  drawLyricBlock,
  emptyLyricHeight,
  fitLyricFontSize,
  lyricBlockHeight
} from '../lyrics'

const CARD = {
  width: 1179,
  paddingX: 52,
  paddingTop: 52,
  minHeight: 1179
}

const FOOTER = {
  paddingX: 42,
  paddingTop: 30,
  paddingBottom: 34,
  songSize: 40,
  songLine: 48,
  artistSize: 30,
  artistLine: 38,
  brandSize: 24,
  brandLine: 30,
  gapSongArtist: 8,
  gapArtistBrand: 18,
  coverSize: 132,
  coverGap: 24
}

const FONT_MIN = 32
/** 自动字号上限（歌词少时不再撑到 110，观感更克制） */
const FONT_MAX = 88

function hasCover(state: RenderState, cfg: PosterConfig): boolean {
  return cfg.showCover && !!state.coverImage
}

/** 页脚总高：随 showSong / showWatermark / showCover 动态变化（全隐藏则为 0） */
function footerHeight(state: RenderState, cfg: PosterConfig): number {
  const hasText = cfg.showSong || cfg.showWatermark
  const cover = hasCover(state, cfg)
  if (!hasText && !cover) return 0

  const textH = hasText
    ? FOOTER.paddingTop +
      (cfg.showSong ? FOOTER.songLine + FOOTER.gapSongArtist + FOOTER.artistLine : 0) +
      (cfg.showWatermark ? FOOTER.gapArtistBrand + FOOTER.brandLine : 0) +
      FOOTER.paddingBottom
    : 0
  const coverH = cover ? FOOTER.paddingTop + FOOTER.coverSize + FOOTER.paddingBottom : 0
  return Math.max(textH, coverH)
}

/** 计算有效歌词字号 */
function resolveFontSize(state: RenderState, cfg: PosterConfig): number {
  const fh = footerHeight(state, cfg)
  const targetH = CARD.minHeight - CARD.paddingTop - fh
  return fitLyricFontSize(state.lines, cfg, {
    maxWidth: CARD.width - CARD.paddingX * 2,
    targetHeight: Math.max(targetH, 120),
    min: FONT_MIN,
    max: FONT_MAX,
    fillRatio: 0.86
  })
}

/** 测量画布尺寸（预览与导出共用的唯一入口） */
export function measure(state: RenderState, cfg: PosterConfig): TemplateSize {
  const fs = resolveFontSize(state, cfg)
  const fh = footerHeight(state, cfg)
  const contentH = state.lines.length
    ? lyricBlockHeight(state.lines, cfg, fs)
    : emptyLyricHeight(cfg, fs)
  const bottomPad = fh > 0 ? (state.lines.length ? CARD.paddingTop : 0) : CARD.paddingTop
  const needed = Math.round(CARD.paddingTop + contentH + fh + bottomPad)
  const height = Math.max(CARD.minHeight, needed)
  return { width: CARD.width, height }
}

/** 页脚：分隔线 + 歌名/歌手/专辑 + 水印 + 右下封面缩略图 */
function drawFooter(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  height: number,
  fh: number,
  ink: InkStyle
) {
  if (fh <= 0) return
  const footerTop = height - fh

  ctx.save()
  ctx.strokeStyle = ink.text(0.12)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(FOOTER.paddingX, footerTop)
  ctx.lineTo(width - FOOTER.paddingX, footerTop)
  ctx.stroke()

  // 歌名 / 歌手 / 专辑（多行截断）
  if (cfg.showSong) {
    const maxLeftWidth =
      width - FOOTER.paddingX * 2 - (cfg.showCover && state.coverImage ? FOOTER.coverSize + FOOTER.coverGap : 0)
    let y = footerTop + FOOTER.paddingTop
    ctx.textBaseline = 'top'
    ctx.textAlign = 'left'
    ctx.fillStyle = ink.text(1)
    ctx.font = `600 ${FOOTER.songSize}px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, songTitle(state.song), maxLeftWidth), FOOTER.paddingX, y)
    y += FOOTER.songLine + FOOTER.gapSongArtist

    const sub = subtitle(state.song, cfg.showAlbum)
    if (sub) {
      ctx.fillStyle = ink.text(0.72)
      ctx.font = `400 ${FOOTER.artistSize}px ${FONT_STACK}`
      ctx.fillText(truncateText(ctx, sub, maxLeftWidth), FOOTER.paddingX, y)
    }
  }

  // 水印
  if (cfg.showWatermark && cfg.watermark) {
    const brandY =
      footerTop +
      fh -
      FOOTER.paddingBottom -
      FOOTER.brandLine +
      4
    ctx.textBaseline = 'top'
    ctx.textAlign = 'left'
    ctx.fillStyle = ink.text(0.5)
    ctx.font = `400 ${FOOTER.brandSize}px ${FONT_STACK}`
    ctx.fillText(
      truncateText(
        ctx,
        cfg.watermark,
        width -
          FOOTER.paddingX * 2 -
          (cfg.showCover && state.coverImage ? FOOTER.coverSize + FOOTER.coverGap : 0)
      ),
      FOOTER.paddingX,
      brandY
    )
  }

  // 右下封面缩略图
  if (cfg.showCover && state.coverImage) {
    const img = state.coverImage
    const size = FOOTER.coverSize
    const x = width - FOOTER.paddingX - size
    const y = footerTop + (fh - size) / 2
    drawCoverInRoundRect(
      ctx,
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      x,
      y,
      size,
      size,
      cfg.coverRadius,
      true,
      ink.text(0.18)
    )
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

/** 绘制（调用方负责画布尺寸 = measure 结果） */
export function draw(ctx: CanvasRenderingContext2D, state: RenderState, cfg: PosterConfig) {
  const { width, height } = measure(state, cfg)
  const fs = resolveFontSize(state, cfg)
  const fh = footerHeight(state, cfg)

  ctx.clearRect(0, 0, width, height)
  ctx.save()
  if (cfg.cardRadius > 0) {
    roundRectPath(ctx, 0, 0, width, height, cfg.cardRadius)
    ctx.clip()
  }

  drawBackground(ctx, state, cfg, width, height)

  const ink = inkFor(cfg.backgroundMode, resolveBackgroundBase(state, cfg))

  const lyricTop = CARD.paddingTop
  const lyricAreaH = height - fh - lyricTop - CARD.paddingTop
  if (state.lines.length) {
    const blockH = lyricBlockHeight(state.lines, cfg, fs)
    const y = lyricTop + Math.max(0, (lyricAreaH - blockH) / 2)
    if (state.karaoke) {
      // 视频：整块歌词 + 卡拉 OK（未唱浅色 → 已唱本色）
      drawKaraokeBlock(ctx, state.lines, cfg, {
        x: CARD.paddingX,
        y,
        maxWidth: width - CARD.paddingX * 2,
        fs,
        align: cfg.textAlign,
        ink: ink.text,
        shadow: ink.shadow,
        karaoke: state.karaoke,
        baseColor: ink.text(0.3)
      })
    } else {
      drawLyricBlock(ctx, state.lines, cfg, {
        x: CARD.paddingX,
        y,
        maxWidth: width - CARD.paddingX * 2,
        fs,
        align: cfg.textAlign,
        ink: ink.text,
        shadow: ink.shadow
      })
    }
  } else {
    // 未选中歌词：用歌词样式画占位（主行 + 中文翻译行），位置与真实歌词一致
    const emptyH = emptyLyricHeight(cfg, fs)
    drawEmptyLyrics(ctx, cfg, {
      x: CARD.paddingX,
      y: lyricTop + Math.max(0, (lyricAreaH - emptyH) / 2),
      maxWidth: width - CARD.paddingX * 2,
      fs,
      align: cfg.textAlign,
      ink: ink.text,
      shadow: ink.shadow
    })
  }

  drawFooter(ctx, state, cfg, width, height, fh, ink)
  ctx.restore()
}
