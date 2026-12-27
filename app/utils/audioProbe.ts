/** 试听片段判定：实际时长低于歌曲时长的比例阈值 */
export const PREVIEW_SHORTFALL_RATIO = 0.8
/** 试听片段判定：实际时长与歌曲时长相差的秒数下限 */
export const PREVIEW_SHORTFALL_SECONDS = 30
/** 只有达到该时长的歌曲才参与试听判定，避免短音频误判 */
export const PREVIEW_MIN_EXPECTED_SECONDS = 120
/** 元数据探测超时（毫秒） */
export const AUDIO_PROBE_TIMEOUT_MS = 8000

/**
 * 播放地址是否只是试听片段：实际时长明显短于歌曲时长。
 * 期望时长未知（0/NaN）或不足 2 分钟时不判定。
 */
export function isPreviewClipDuration(actualSeconds: unknown, expectedSeconds: unknown): boolean {
  const actual = Number(actualSeconds)
  const expected = Number(expectedSeconds)
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false
  if (actual <= 0 || expected < PREVIEW_MIN_EXPECTED_SECONDS) return false
  return (
    actual < expected * PREVIEW_SHORTFALL_RATIO && expected - actual > PREVIEW_SHORTFALL_SECONDS
  )
}

/** 时长归一化（秒）：大于 10000 的数值视为毫秒 */
export function normalizeDurationSeconds(value: unknown): number {
  const duration = Number(value || 0)
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return duration > 10000 ? duration / 1000 : duration
}

/**
 * 读取音频元数据时长（秒）：仅加载 metadata。
 * 超时返回 0，解码或加载失败返回 -1。仅在客户端调用。
 */
export function probeAudioDuration(src: string, timeoutMs = AUDIO_PROBE_TIMEOUT_MS): Promise<number> {
  if (!src) return Promise.resolve(0)
  return new Promise((resolve) => {
    const audio = new Audio()
    let settled = false
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    const cleanup = () => {
      audio.onloadedmetadata = null
      audio.onerror = null
      audio.src = ''
      audio.load()
    }
    const finish = (duration = 0) => {
      if (settled) return
      settled = true
      if (timeoutId !== null) clearTimeout(timeoutId)
      audio.onloadedmetadata = null
      audio.onerror = null
      cleanup()
      resolve(duration)
    }
    timeoutId = setTimeout(() => finish(0), timeoutMs)
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => finish(audio.duration)
    audio.onerror = () => finish(-1)
    audio.src = src
  })
}
