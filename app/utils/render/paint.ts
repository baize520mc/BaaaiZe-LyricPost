/**
 * 海报渲染公共绘制工具（两种模板共用）
 * - 颜色运算 + 封面取色
 * - 背景绘制（封面主色渐变 / 模糊封面 / 无封面兜底）
 * - 文字测量上下文（模块级复用）
 *
 * 只依赖 CanvasRenderingContext2D，可在浏览器与未来的服务端渲染（node-canvas）中复用。
 */
import type { BackgroundMode, PosterConfig, RenderState } from './types'

export interface RGB {
  r: number
  g: number
  b: number
}

/** 全站海报字体族（苹方优先，逐级回退） */
export const FONT_STACK =
  "'PingFang SC', -apple-system, 'Noto Sans SC', 'Microsoft YaHei', sans-serif"

export const clamp255 = (v: number) => Math.min(255, Math.max(0, v))

export const mix = (a: RGB, b: RGB, t: number): RGB => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t
})

export const lighten = (c: RGB, t: number) => mix(c, { r: 255, g: 255, b: 255 }, t)
export const darken = (c: RGB, t: number) => mix(c, { r: 0, g: 0, b: 0 }, t)

export const desaturate = (c: RGB, t: number) => {
  const l = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b
  return mix(c, { r: l, g: l, b: l }, t)
}

export const css = (c: RGB, a?: number) =>
  a === undefined
    ? `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`
    : `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`

/** #RGB / #RRGGBB → RGB（解析失败返回 null） */
export function rgbToHex(c: RGB): string {
  const h = (v: number) =>
    Math.min(255, Math.max(0, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`
}

export function hexToRgb(hex: string): RGB | null {
  const s = (hex || '').trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{3}$/.test(s) && !/^[0-9a-fA-F]{6}$/.test(s)) return null
  const full = s.length === 3 ? s.split('').map((ch) => ch + ch).join('') : s
  const n = Number.parseInt(full, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

/** 相对视觉亮度（0–1，用于判断文字该用白还是黑） */
export const luminance = (c: RGB) => (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255

/** WCAG 相对亮度（非线性，用于算对比度） */
function wcagLuminance(c: RGB): number {
  const ch = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b)
}

/** 对比度（1–21） */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = wcagLuminance(a)
  const lb = wcagLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** 从候选色里挑与背景对比度最高的一个（用于模板 C 的高亮色默认值） */
export function bestContrastColor(colors: RGB[], bg: RGB): RGB | null {
  let best: RGB | null = null
  let bestRatio = 0
  for (const c of colors) {
    const ratio = contrastRatio(c, bg)
    if (ratio > bestRatio) {
      best = c
      bestRatio = ratio
    }
  }
  return best
}

/**
 * 当前背景的基色（取色 / 纯色都返回它）：
 * - 纯色模式优先用 `cfg.solidColor`，留空则从封面取色
 * - 其它模式从封面取色（无封面返回 null）
 */
export function resolveBackgroundBase(state: RenderState, cfg: PosterConfig): RGB | null {
  if (cfg.backgroundMode === 'solid') {
    const picked = cfg.solidColor ? hexToRgb(cfg.solidColor) : null
    if (picked) return picked
  }
  return state.coverImage ? extractCoverColor(state.coverImage) : null
}

/** 文字配色：浅背景用墨色，深背景用白色 */
export interface InkStyle {
  /** 是否浅背景（文字为深色） */
  light: boolean
  /** 主文字色（alpha 缺省为 1） */
  text: (alpha?: number) => string
  /** 文字投影色（浅底改用浅色投影，避免脏边） */
  shadow: string
}

const INK_DARK: InkStyle = {
  light: false,
  text: (alpha = 1) => (alpha >= 1 ? '#ffffff' : `rgba(255,255,255,${alpha})`),
  shadow: 'rgba(0,0,0,0.35)'
}

const INK_LIGHT: InkStyle = {
  light: true,
  text: (alpha = 1) => (alpha >= 1 ? '#1b1b18' : `rgba(27,27,24,${alpha})`),
  shadow: 'rgba(255,255,255,0.4)'
}

/**
 * 按背景计算文字配色：只有「纯色背景」且底色够亮时才切深色字，
 * 渐变 / 模糊背景本身由封面主色压暗生成，始终用白字。
 */
export function inkFor(mode: BackgroundMode, base: RGB | null): InkStyle {
  if (mode !== 'solid' || !base) return INK_DARK
  return luminance(base) > 0.62 ? INK_LIGHT : INK_DARK
}

/** 测量上下文（模块级复用，用于精确测量文字宽度） */
let measureCtx: CanvasRenderingContext2D | null | undefined
export function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    try {
      const c = document.createElement('canvas')
      measureCtx = c.getContext('2d')
    } catch {
      measureCtx = null
    }
  }
  return measureCtx ?? null
}

/** 从封面提取主色（缩到 24×24 采样，取非透明像素均值） */
export function extractCoverColor(img: HTMLImageElement): RGB | null {
  let canvas: HTMLCanvasElement
  try {
    canvas = document.createElement('canvas')
  } catch {
    return null
  }
  const size = 24
  canvas.width = size
  canvas.height = size
  const cx = canvas.getContext('2d', { willReadFrequently: true })
  if (!cx) return null
  try {
    cx.drawImage(img, 0, 0, size, size)
    const data = cx.getImageData(0, 0, size, size).data
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 100) continue
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      n++
    }
    if (!n) return null
    return { r: r / n, g: g / n, b: b / n }
  } catch {
    return null
  }
}

/**
 * 从封面提取一组（默认 6 个）主色，按亮度从暗到亮排序。
 * 用于 Template C 的调色条：先把 32×32 采样像素按 32 级量化聚类，
 * 取占比最高的若干个、且彼此色差足够大的颜色。
 */
export function extractCoverPalette(img: HTMLImageElement, count = 6): RGB[] {
  let canvas: HTMLCanvasElement
  try {
    canvas = document.createElement('canvas')
  } catch {
    return []
  }
  const size = 32
  canvas.width = size
  canvas.height = size
  const cx = canvas.getContext('2d', { willReadFrequently: true })
  if (!cx) return []

  let data: Uint8ClampedArray
  try {
    cx.drawImage(img, 0, 0, size, size)
    data = cx.getImageData(0, 0, size, size).data
  } catch {
    return []
  }

  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 100) continue
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    const cur = buckets.get(key)
    if (cur) {
      cur.r += r
      cur.g += g
      cur.b += b
      cur.n++
    } else {
      buckets.set(key, { r, g, b, n: 1 })
    }
  }
  if (!buckets.size) return []

  const candidates = [...buckets.values()]
    .map((c) => ({ r: c.r / c.n, g: c.g / c.n, b: c.b / c.n, n: c.n }))
    .sort((a, b) => b.n - a.n)

  const picked: RGB[] = []
  for (const c of candidates) {
    const far = picked.every((p) => {
      const dr = p.r - c.r
      const dg = p.g - c.g
      const db = p.b - c.b
      return Math.sqrt(dr * dr + dg * dg + db * db) > 42
    })
    if (!far) continue
    picked.push({ r: c.r, g: c.g, b: c.b })
    if (picked.length >= count) break
  }

  // 颜色不足时用灰度补足，保证色条始终填满
  while (picked.length < count) {
    const l = picked.length
    picked.push({ r: 40 + l * 30, g: 40 + l * 30, b: 40 + l * 30 })
  }

  return picked.sort(
    (a, b) =>
      0.299 * a.r + 0.587 * a.g + 0.114 * a.b - (0.299 * b.r + 0.587 * b.g + 0.114 * b.b)
  )
}

/** 底部可读性暗化遮罩（上轻下深，保证页脚白字可读） */
function drawReadabilityMask(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = `rgba(0,0,0,0)`
  const g = ctx.createLinearGradient(0, 0, 0, height)
  g.addColorStop(0, 'rgba(0,0,0,0.10)')
  g.addColorStop(0.3, 'rgba(0,0,0,0.03)')
  g.addColorStop(0.7, 'rgba(0,0,0,0.03)')
  g.addColorStop(1, 'rgba(0,0,0,0.24)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)
}

/**
 * 低饱和封面主色渐变背景（Apple Music 卡片质感）：
 * 对角线性渐变（左上亮 → 右下暗）+ 左上径向柔光 bloom + 底部可读性暗化遮罩。
 */
export function drawGradientBackground(
  ctx: CanvasRenderingContext2D,
  base: RGB,
  width: number,
  height: number
) {
  const c0 = lighten(desaturate(base, 0.45), 0.26)
  const c1 = desaturate(base, 0.38)
  const c2 = desaturate(darken(base, 0.5), 0.38)
  const c3 = darken(desaturate(base, 0.35), 0.7)

  const g = ctx.createLinearGradient(0, 0, width, height)
  g.addColorStop(0, css(c0))
  g.addColorStop(0.35, css(c1))
  g.addColorStop(0.7, css(c2))
  g.addColorStop(1, css(c3))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)

  // 左上径向柔光（bloom）
  const bloom = lighten(desaturate(base, 0.2), 0.35)
  const r = Math.max(width, height) * 0.72
  const radial = ctx.createRadialGradient(
    width * 0.3,
    height * 0.2,
    0,
    width * 0.3,
    height * 0.2,
    r
  )
  radial.addColorStop(0, css(bloom, 0.5))
  radial.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = radial
  ctx.fillRect(0, 0, width, height)

  drawReadabilityMask(ctx, width, height)
}

/** 无封面 / 取色失败时的兜底背景（中性暗蓝灰） */
export function drawFallbackBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
) {
  drawGradientBackground(ctx, { r: 46, g: 52, b: 66 }, width, height)
}

/**
 * 模糊封面背景（cover-fit 铺满 + 高斯模糊 + 可读性暗化）
 * 先铺底色再模糊绘制，避免模糊采样导致边缘透明。
 */
export function drawBlurredCoverBackground(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  blur: number
) {
  const b = Math.max(0, blur)
  const srcW = img.naturalWidth || img.width || 1
  const srcH = img.naturalHeight || img.height || 1

  ctx.fillStyle = '#0b0b0d'
  ctx.fillRect(0, 0, width, height)

  // blur > 0 时略微放大，遮住模糊后的透明边
  const scale = Math.max(width / srcW, height / srcH) * (b > 0 ? 1.14 : 1.01)
  const dw = srcW * scale
  const dh = srcH * scale

  ctx.save()
  if (b > 0) {
    try {
      ctx.filter = `blur(${b}px) saturate(1.12)`
    } catch {
      // 不支持 filter 的环境退化为未模糊封面
    }
  }
  ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh)
  ctx.restore()

  drawReadabilityMask(ctx, width, height)
}

/** 纯色背景（平涂，不加渐变，文字配色由 inkFor 决定） */
export function drawSolidBackground(
  ctx: CanvasRenderingContext2D,
  base: RGB,
  width: number,
  height: number
) {
  ctx.fillStyle = css(base)
  ctx.fillRect(0, 0, width, height)
}

/** 背景分发：按模式绘制 + 应用用户压暗系数 */
export function drawBackground(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  cfg: PosterConfig,
  width: number,
  height: number
) {
  if (cfg.backgroundMode === 'solid') {
    const base = resolveBackgroundBase(state, cfg)
    drawSolidBackground(ctx, base ?? { r: 46, g: 52, b: 66 }, width, height)
  } else if (cfg.backgroundMode === 'blur' && state.coverImage) {
    drawBlurredCoverBackground(ctx, state.coverImage, width, height, cfg.backgroundBlur)
  } else if (state.coverImage) {
    const base = extractCoverColor(state.coverImage)
    if (base) drawGradientBackground(ctx, base, width, height)
    else drawFallbackBackground(ctx, width, height)
  } else {
    drawFallbackBackground(ctx, width, height)
  }

  if (cfg.backgroundDim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(0.9, cfg.backgroundDim)})`
    ctx.fillRect(0, 0, width, height)
  }
}

/** 封面在给定框内按原比例完整显示（contain）后的绘制矩形 */
export function containCoverRect(
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  boxW: number,
  boxH: number
) {
  if (!srcW || !srcH || boxW <= 0 || boxH <= 0) {
    return { x, y, width: 0, height: 0 }
  }
  const scale = Math.min(boxW / srcW, boxH / srcH)
  const width = srcW * scale
  const height = srcH * scale
  return {
    x: x + (boxW - width) / 2,
    y: y + (boxH - height) / 2,
    width,
    height
  }
}

/** 在圆角矩形框内按原比例完整绘制封面（contain，不裁切，含内描边） */
export function drawCoverInRoundRect(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  radius: number,
  stroke = true,
  strokeColor = 'rgba(255,255,255,0.18)'
) {
  const rect = containCoverRect(srcW, srcH, x, y, boxW, boxH)
  if (rect.width <= 0 || rect.height <= 0) return
  const r = Math.max(0, Math.min(radius, rect.width / 2, rect.height / 2))
  ctx.save()
  if (r > 0) {
    beginRoundRect(ctx, rect.x, rect.y, rect.width, rect.height, r)
    ctx.clip()
  } else {
    ctx.beginPath()
    ctx.rect(rect.x, rect.y, rect.width, rect.height)
    ctx.clip()
  }
  ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height)
  ctx.restore()

  // 内描边（玻璃边缘感）；拍立得式模板可关闭
  if (!stroke) return
  ctx.save()
  if (r > 0) beginRoundRect(ctx, rect.x, rect.y, rect.width, rect.height, r)
  else {
    ctx.beginPath()
    ctx.rect(rect.x, rect.y, rect.width, rect.height)
  }
  ctx.strokeStyle = strokeColor
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
}

/** 圆角矩形路径（内部使用，避免与 canvas.ts 循环依赖） */
function beginRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/** 空态提示（未选歌词时海报中间的一行字） */
export function drawEmptyHint(
  ctx: CanvasRenderingContext2D,
  width: number,
  top: number,
  bottom: number,
  text = '在左侧选择歌词行',
  color = 'rgba(255,255,255,0.4)'
) {
  ctx.save()
  ctx.fillStyle = color
  ctx.font = `400 30px ${FONT_STACK}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, width / 2, top + (bottom - top) / 2)
  ctx.restore()
}
