/**
 * Live 图「限 3 秒」的裁切窗口。
 *
 * 视频本身仍按整句渲染，只是把 [start, end] 换成这句里的一个 3 秒窗口；
 * 因为帧时间用的是绝对歌曲时间（`startTime + i / fps`），裁出来的画面与
 * 「先出整句再裁」逐帧一致 —— 卡拉 OK 的进度也自然落在正确位置。
 */
export type ClipAnchor = 'head' | 'middle' | 'tail'

export interface ClipWindow {
  start: number
  end: number
}

export function clipWindow(
  start: number,
  end: number,
  seconds: number,
  anchor: ClipAnchor
): ClipWindow {
  const span = end - start
  // 本来就够短，或参数无效：原样返回
  if (!(seconds > 0) || !(span > seconds)) return { start, end }

  if (anchor === 'tail') return { start: end - seconds, end }
  if (anchor === 'middle') {
    const s = start + (span - seconds) / 2
    return { start: s, end: s + seconds }
  }
  return { start, end: start + seconds }
}
