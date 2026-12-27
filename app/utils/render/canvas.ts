/**
 * 圆角矩形路径（Canvas 无原生 roundRect 时的兼容实现）
 */
export function roundRectPath(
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

/** 线性渐变（防御非有限坐标，避免 createLinearGradient 抛 non-finite 错误） */
export function linearGradient(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: Array<[number, string]>
): CanvasGradient {
  const fx = (n: number, fallback = 0) => (Number.isFinite(n) ? n : fallback)
  const g = ctx.createLinearGradient(fx(x0), fx(y0), fx(x1), fx(y1))
  for (const [offset, color] of stops) g.addColorStop(offset, color)
  return g
}

/**
 * 截断超长文本（按像素宽度），返回可显示的字符串
 */
export function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let lo = 0
  let hi = text.length
  let best = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const candidate = text.slice(0, mid) + '…'
    if (ctx.measureText(candidate).width <= maxWidth) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return text.slice(0, best) + '…'
}
