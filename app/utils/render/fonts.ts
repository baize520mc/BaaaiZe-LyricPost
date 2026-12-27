/**
 * 苹方字体预加载
 * Canvas 绘制前必须确保 'PingFang SC' 已加载，否则静默回退系统字体。
 * 按需加载，避免一次性下载 4 个字重（每个约 8MB）。
 */

const FONT_FAMILY = 'PingFang SC'

const loaded = new Set<string>()

async function loadOne(font: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  if (loaded.has(font)) return
  try {
    // 等待字体加载完成；失败不抛，回退系统字体
    await document.fonts.load(font)
    loaded.add(font)
  } catch {
    // 忽略，回退系统字体
  }
}

/**
 * 预加载指定字重的苹方字体（用于 Canvas 渲染）
 * fonts.css 只注册了 300/400/500/600 四档，请求其它字重会拿到回退字体。
 * @param weights 需要的字重数组，如 [400, 500, 600]
 */
export async function ensureFonts(weights: number[] = [300, 400, 500, 600]): Promise<void> {
  const sizes = [48, 52, 28, 22] // 覆盖海报用到的字号，触发相同字体族的加载
  const tasks: Promise<void>[] = []
  for (const weight of weights) {
    for (const size of sizes) {
      tasks.push(loadOne(`${weight} ${size}px '${FONT_FAMILY}'`))
    }
  }
  await Promise.all(tasks)
}
