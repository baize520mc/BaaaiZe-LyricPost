/**
 * 歌词块排版：测量高度 / 自动字号 / 绘制（两种模板共用）
 * 预览与导出、模板 A / B 共用同一套排版逻辑，保证「所见即所得」。
 */
import type {
  KaraokeLineTiming,
  KaraokeState,
  KaraokeWord,
  PosterConfig,
  PosterLine,
  TextAlign
} from './types'
import { FONT_STACK, getMeasureCtx } from './paint'
import { truncateText } from './canvas'

/** 翻译小字相对主歌词的字号比例 */
const TRANS_SCALE = 0.52
/** 罗马音小字相对主歌词的字号比例 */
const ROMA_SCALE = 0.48
/** 小字与主歌词之间的额外间距（px） */
const EXTRA_GAP = 6
/** 小字行高倍数（相对其字号） */
const SMALL_LINE = 1.35

/** 单行额外高度（翻译 / 罗马音小字） */
export function lineExtraHeight(line: PosterLine, cfg: PosterConfig, fs: number): number {
  let extra = 0
  if (cfg.showTranslation && line.translation) extra += Math.round(fs * TRANS_SCALE) * SMALL_LINE + EXTRA_GAP
  if (cfg.showRoma && line.roma) extra += Math.round(fs * ROMA_SCALE) * SMALL_LINE + EXTRA_GAP
  return extra
}

/** 歌词块总高度（主歌词 + 翻译 + 罗马音 + 行间距） */
export function lyricBlockHeight(lines: PosterLine[], cfg: PosterConfig, fs: number): number {
  const lineHeightPx = Math.round(fs * cfg.lineHeight)
  let total = 0
  for (const line of lines) {
    total += lineHeightPx + lineExtraHeight(line, cfg, fs) + cfg.lineGap
  }
  return total
}

export interface FitFontOptions {
  /** 单行可用宽度（px） */
  maxWidth: number
  /** 歌词区目标高度（px）：文字少时据此放大字号 */
  targetHeight: number
  /** 字号上下限 */
  min: number
  max: number
  /** 高度填充比例（0–1），留白越大字号越小 */
  fillRatio?: number
}

/**
 * 计算实际歌词字号：
 * - autoFontSize 关闭 → 直接取配置字号（夹在 [min,max]）
 * - 开启 → 高度方向让歌词块填满 targetHeight*fillRatio，宽度方向保证最长行不溢出；
 *   **下限是用户设定的「字号」**（不再缩到 min）：行数多时字号不再被压到看不清，
 *   而是让歌词块撑高画布（各模板 measure 会按内容向下增长，宽度不变）。
 */
export function fitLyricFontSize(
  lines: PosterLine[],
  cfg: PosterConfig,
  opts: FitFontOptions
): number {
  const clampFixed = () => Math.round(Math.min(opts.max, Math.max(opts.min, cfg.fontSize)))

  const n = lines.length
  if (!n || !cfg.autoFontSize) return clampFixed()

  // 用户字号（autoFontSize 时作为下限，保证「短歌词不放大过头、长歌词不缩小」）
  const floor = Math.min(opts.max, Math.max(opts.min, cfg.fontSize))

  // 统计小字行数
  let nTrans = 0
  let nRoma = 0
  for (const line of lines) {
    if (cfg.showTranslation && line.translation) nTrans++
    if (cfg.showRoma && line.roma) nRoma++
  }

  // 1) 高度约束：blockH(fs) ≈ targetHeight * fillRatio
  const mainScale = n * cfg.lineHeight
  const extraScale = nTrans * TRANS_SCALE * cfg.lineHeight + nRoma * ROMA_SCALE * cfg.lineHeight
  const constExtra = (nTrans + nRoma) * EXTRA_GAP + n * cfg.lineGap
  const denom = mainScale + extraScale
  const fill = opts.fillRatio ?? 0.9
  let fs = opts.max
  if (denom > 0) {
    const num = opts.targetHeight * fill - constExtra
    if (num > 0) fs = num / denom
  }

  // 2) 宽度约束：最长行不超过 maxWidth（留 4% 余量）
  const ctx = getMeasureCtx()
  if (ctx) {
    let mainEm = 0
    let transEm = 0
    let romaEm = 0
    ctx.font = `${cfg.fontWeight} 100px ${FONT_STACK}`
    for (const line of lines) {
      mainEm = Math.max(mainEm, ctx.measureText(line.content).width / 100)
    }
    if (nTrans || nRoma) {
      ctx.font = `400 100px ${FONT_STACK}`
      for (const line of lines) {
        if (cfg.showTranslation && line.translation) {
          transEm = Math.max(transEm, ctx.measureText(line.translation).width / 100)
        }
        if (cfg.showRoma && line.roma) {
          romaEm = Math.max(romaEm, ctx.measureText(line.roma).width / 100)
        }
      }
    }
    const usable = opts.maxWidth * 0.96
    const mainCap = mainEm > 0 ? usable / mainEm : Infinity
    const transCap = transEm > 0 ? usable / (transEm * TRANS_SCALE) : Infinity
    const romaCap = romaEm > 0 ? usable / (romaEm * ROMA_SCALE) : Infinity
    // 先抬到用户字号下限（画面变高，而不是字变小），再受宽度约束压缩
    fs = Math.min(Math.max(fs, floor), mainCap, transCap, romaCap)
  } else {
    fs = Math.max(fs, floor)
  }

  return Math.round(Math.min(opts.max, Math.max(opts.min, fs)))
}

export interface DrawLyricBlockOptions {
  /** 歌词区左边界 */
  x: number
  /** 歌词区顶部 y */
  y: number
  /** 歌词区宽度 */
  maxWidth: number
  /** 有效字号 */
  fs: number
  /** 对齐方式 */
  align: TextAlign
  /** 主歌词颜色（默认白） */
  color?: string
  /** 文字配色函数（浅色背景传 ink.text，可让翻译/罗马音一起跟随） */
  ink?: (alpha?: number) => string
  /** 文字投影色（默认黑，浅底传 ink.shadow） */
  shadow?: string
}

/** 绘制歌词块（主歌词 + 可选翻译/罗马音；按 align 对齐） */
export function drawLyricBlock(
  ctx: CanvasRenderingContext2D,
  lines: PosterLine[],
  cfg: PosterConfig,
  opts: DrawLyricBlockOptions
) {
  const { x, y, maxWidth, fs, align } = opts
  const lineHeightPx = Math.round(fs * cfg.lineHeight)
  const anchorX = align === 'left' ? x : align === 'center' ? x + maxWidth / 2 : x + maxWidth
  const ink = opts.ink ?? ((alpha = 1) => `rgba(255,255,255,${alpha})`)

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = align
  ctx.shadowColor = opts.shadow ?? 'rgba(0,0,0,0.35)'
  ctx.shadowBlur = 2
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 1

  let cy = y
  for (const line of lines) {
    ctx.font = `${cfg.fontWeight} ${fs}px ${FONT_STACK}`
    ctx.fillStyle = opts.color ?? ink(1)
    ctx.fillText(truncateText(ctx, line.content, maxWidth), anchorX, cy)

    let extra = 0
    if (cfg.showTranslation && line.translation) {
      const tSize = Math.round(fs * TRANS_SCALE)
      ctx.font = `400 ${tSize}px ${FONT_STACK}`
      ctx.fillStyle = ink(0.58)
      ctx.fillText(truncateText(ctx, line.translation, maxWidth), anchorX, cy + lineHeightPx + EXTRA_GAP)
      extra += tSize * SMALL_LINE + EXTRA_GAP
    }
    if (cfg.showRoma && line.roma) {
      const rSize = Math.round(fs * ROMA_SCALE)
      ctx.font = `400 ${rSize}px ${FONT_STACK}`
      ctx.fillStyle = ink(0.45)
      ctx.fillText(
        truncateText(ctx, line.roma, maxWidth),
        anchorX,
        cy + lineHeightPx + EXTRA_GAP + extra
      )
      extra += rSize * SMALL_LINE + EXTRA_GAP
    }

    cy += lineHeightPx + extra + cfg.lineGap
  }
  ctx.restore()
}

export interface KaraokeDrawOptions extends DrawLyricBlockOptions {
  karaoke: KaraokeState
  /** 未唱部分的颜色（只有「参与点亮」的行用它，其它行与静态海报一致） */
  baseColor: string
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)

/** 逐行歌词没有词级时间：整行淡入的时长（毫秒） */
const LINE_FADE_MS = 500

/**
 * 整行淡入比例：该行开始后 0.5 秒内从 0 升到 1，之后恒为 1。
 * 逐行歌词不做卡拉 OK 扫过，只做这一次淡入。
 */
function lineFadeAlpha(time: number, timing?: KaraokeLineTiming): number {
  if (!timing) return 0
  return clamp01((time - timing.start) / LINE_FADE_MS)
}

/**
 * 卡拉 OK 歌词块：与 `drawLyricBlock` 完全同版式（主歌词 + 翻译 + 罗马音、同字重/行高/对齐）。
 * 只有「带时序」的行才做点亮，其余行与静态海报**一模一样**（不显示未唱色）：
 * - 有逐词时序 → 按词推进（唱到哪个词就亮到哪个词，词内平滑）
 * - 只有整行时序 → 从左到右柔化扫过
 * 翻译 / 罗马音与图片导出保持一致，不参与点亮。
 */
export function drawKaraokeBlock(
  ctx: CanvasRenderingContext2D,
  lines: PosterLine[],
  cfg: PosterConfig,
  opts: KaraokeDrawOptions
) {
  const { x, y, maxWidth, fs, align, karaoke, baseColor } = opts
  const lineHeightPx = Math.round(fs * cfg.lineHeight)
  const anchorX = align === 'left' ? x : align === 'center' ? x + maxWidth / 2 : x + maxWidth
  const ink = opts.ink ?? ((alpha = 1) => `rgba(255,255,255,${alpha})`)
  const staticColor = opts.color ?? ink(1)
  const highlight = karaoke.highlightColor || staticColor
  const shadowColor = opts.shadow ?? 'rgba(0,0,0,0.35)'

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = align
  ctx.shadowColor = shadowColor
  ctx.shadowBlur = 2
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 1

  /** 点亮时临时关掉投影：Safari 在 clip 内重复 fillText 会把投影叠成一块黑斑 */
  const paintHighlight = (paint: () => void) => {
    ctx.save()
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.fillStyle = highlight
    paint()
    ctx.restore()
  }

  let cy = y
  lines.forEach((line, index) => {
    const timing = karaoke.timings[index]
    ctx.font = `${cfg.fontWeight} ${fs}px ${FONT_STACK}`

    const text = truncateText(ctx, line.content, maxWidth)
    const textWidth = ctx.measureText(text).width
    const leftX = align === 'left' ? x : align === 'center' ? anchorX - textWidth / 2 : anchorX - textWidth

    if (!timing) {
      // 不参与点亮的行：与图片导出完全一致
      ctx.fillStyle = staticColor
      ctx.fillText(text, anchorX, cy)
    } else {
      ctx.fillStyle = baseColor
      ctx.fillText(text, anchorX, cy)

      const words = timing.words
      // 逐词：文字没被截断、且每个词都能在行内按顺序定位时才逐词点亮
      if (words && words.length > 1 && text === line.content) {
        let cursor = 0
        let matched = true
        for (const word of words) {
          const at = text.indexOf(word.text, cursor)
          if (at < 0) {
            matched = false
            break
          }
          // 词在行内的真实起点（按前缀宽度算，空格自然计入）
          const wx = leftX + ctx.measureText(text.slice(0, at)).width
          const ww = ctx.measureText(word.text).width
          const ratio = timeInWord(karaoke.time, word)
          if (ratio > 0) {
            paintHighlight(() => {
              ctx.beginPath()
              ctx.rect(wx - 1, cy - 4, ww * ratio + 1, lineHeightPx + 8)
              ctx.clip()
              ctx.fillText(text, anchorX, cy)
            })
          }
          cursor = at + word.text.length
        }
        // 词与行文对不上（脏数据）→ 退化为整行淡入
        if (!matched) {
          ctx.fillStyle = baseColor
          ctx.fillText(text, anchorX, cy)
          drawLineFade(ctx, text, anchorX, cy, lineFadeAlpha(karaoke.time, timing), highlight)
        }
      } else {
        drawLineFade(ctx, text, anchorX, cy, lineFadeAlpha(karaoke.time, timing), highlight)
      }
    }

    let extra = 0
    if (cfg.showTranslation && line.translation) {
      const tSize = Math.round(fs * TRANS_SCALE)
      ctx.font = `400 ${tSize}px ${FONT_STACK}`
      ctx.fillStyle = ink(0.58)
      ctx.fillText(truncateText(ctx, line.translation, maxWidth), anchorX, cy + lineHeightPx + EXTRA_GAP)
      extra += tSize * SMALL_LINE + EXTRA_GAP
    }
    if (cfg.showRoma && line.roma) {
      const rSize = Math.round(fs * ROMA_SCALE)
      ctx.font = `400 ${rSize}px ${FONT_STACK}`
      ctx.fillStyle = ink(0.45)
      ctx.fillText(
        truncateText(ctx, line.roma, maxWidth),
        anchorX,
        cy + lineHeightPx + EXTRA_GAP + extra
      )
      extra += rSize * SMALL_LINE + EXTRA_GAP
    }

    cy += lineHeightPx + extra + cfg.lineGap
  })
  ctx.restore()
}

/** 词内比例：没到 = 0，唱完 = 1，词中间平滑 */
function timeInWord(time: number, word: KaraokeWord): number {
  if (time <= word.start) return 0
  if (time >= word.end) return 1
  const span = word.end - word.start
  return span > 0 ? clamp01((time - word.start) / span) : 1
}

/**
 * 整行淡入：不做横向扫过（逐行歌词没有词级时间，扫过是假装的时间轴），
 * 整行在 0.5 秒内由未唱色淡成已唱色，之后保持已唱。
 * 期间关掉投影 —— Safari 在 clip / 多次 fillText 下会把投影叠成黑斑。
 */
function drawLineFade(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  y: number,
  alpha: number,
  highlight: string
) {
  if (alpha <= 0) return
  ctx.save()
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.fillStyle = highlight
  ctx.fillText(text, anchorX, y)
  ctx.restore()
}

/** 未选中歌词时的占位文案：主行套用歌词样式，中文放在「翻译」位置 */
export const EMPTY_LYRIC: PosterLine = {
  content: 'No lyrics selected',
  translation: '还未选中歌词'
}

/**
 * 空态占位：用真正的歌词样式画一行占位（主行 "No lyrics selected" +
 * 翻译行 "还未选中歌词"），位置由调用方按各模板的歌词区算好。
 * 翻译行强制绘制（不受 showTranslation 开关影响），因为它是这句英文的中文对照。
 */
export function drawEmptyLyrics(
  ctx: CanvasRenderingContext2D,
  cfg: PosterConfig,
  opts: DrawLyricBlockOptions
) {
  const emptyCfg: PosterConfig = { ...cfg, showTranslation: true, showRoma: false }
  drawLyricBlock(ctx, [EMPTY_LYRIC], emptyCfg, opts)
}

/** 空态占位块的高度（用于在歌词区里垂直居中） */
export function emptyLyricHeight(cfg: PosterConfig, fs: number): number {
  return lyricBlockHeight([EMPTY_LYRIC], { ...cfg, showTranslation: true, showRoma: false }, fs)
}
