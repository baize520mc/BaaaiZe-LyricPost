import { computed, onUnmounted, ref } from 'vue'
// 关键：AMLL DomLyricPlayer 依赖这份 CSS 渲染歌词（缺失会导致空白）
import '@applemusic-like-lyrics/core/style.css'
import type { ParsedLyricLine } from './useLyrics'

export interface PlayerLyricLine {
  startTime: number
  endTime: number
  words: Array<{
    startTime: number
    endTime: number
    word: string
    romanWord?: string
  }>
  translatedLyric?: string
  romanLyric?: string
  isBG?: boolean
  isDuet?: boolean
}

export interface LyricRenderConfig {
  alignPosition: number
  enableBlur: boolean
  enableScale: boolean
  enableSpring: boolean
}

const defaultConfig: LyricRenderConfig = {
  alignPosition: 0,
  enableBlur: false,
  enableScale: false,
  enableSpring: false
}

/**
 * 将内部 ParsedLyricLine 转换为 AMLL LyricLine（含逐词映射与翻译）
 * - words 存在：逐词映射 startTime/endTime/word
 * - 无 words：整行作为单词（整行卡拉OK式高亮）
 * - endTime 取下一行 time，末行 +4000ms 兜底
 */
export const toAmllLyricLines = (
  lines: ParsedLyricLine[],
  translations?: ParsedLyricLine[]
): PlayerLyricLine[] =>
  lines.map((line, i) => {
    const endTime = lines[i + 1]?.time ?? line.time + 4000
    const hasWords = (line.words?.length ?? 0) > 0
    const words = hasWords
      ? line.words!.map((w) => ({
          startTime: w.time,
          endTime: w.time + w.duration,
          word: w.content
        }))
      : line.content
        ? [{ startTime: line.time, endTime, word: line.content }]
        : []
    return {
      startTime: line.time,
      endTime,
      words,
      translatedLyric: translations?.[i]?.content || undefined
    }
  })

/**
 * AMLL LyricPlayer（DomLyricPlayer）封装 —— 仅做歌词选择交互。
 * 参照 reference/VoiceHub/app/components/AMLL/LyricPlayer.vue：
 * 1. 必须引入 core/style.css
 * 2. 用 rAF 循环持续调 player.update(delta) 驱动渲染
 * 3. 样式/效果用 setEnableSpring/setEnableBlur/setEnableScale/setAlignPosition 等真实 API
 *
 * 自动滚动处理：AMLL 无公开"禁用自动滚动"API，setCurrentTime 把逐字高亮与自动滚动
 * 耦合在同一条路径。这里冻结焦点（isAutoAlignSuspended）+ 清空 scrollEndTime（使
 * canResumeAutoAlign 恒 false）+ 补丁 resetScroll，确保列表不跟随播放滚动，
 * 用户手动滚动（scrollOffset，独立于焦点）仍可用。
 *
 * 动态背景：AMLL BackgroundRender（MeshGradientRenderer）渲染封面流体背景，
 * 插在歌词元素之前，播放状态与音频同步。
 */
export const useLyricPlayer = () => {
  const lyricPlayer = ref<any | null>(null)
  const background = ref<any | null>(null)
  const containerElement = ref<HTMLElement | null>(null)
  const isInitialized = ref(false)
  const config = ref<LyricRenderConfig>({ ...defaultConfig })
  const selectedIndices = ref<number[]>([])
  const onLineClickCallback = ref<((lineIndex: number) => void) | null>(null)

  let rafId = 0
  let lastTimestamp = -1
  let freezePatched = false

  const startLoop = () => {
    const onFrame = (timestamp: number) => {
      const player = lyricPlayer.value
      if (player?.update) {
        const delta = lastTimestamp === -1 ? 0 : timestamp - lastTimestamp
        lastTimestamp = timestamp
        try {
          player.update(delta)
        } catch (e) {
          console.warn('[useLyricPlayer] update 失败:', e)
        }
        // 持续重刷选中态：AMLL 行在 show() 时异步 rebuildElement 会把 wrapper 的
        // className 重置为 FmKaba_lyricLineWrapper（amll-core.mjs:6280），清掉我们
        // 后加的 .lyric-line-selected。每帧重刷确保选中行高亮不因 T/P 切换丢失。
        applySelectionClasses()
      }
      rafId = requestAnimationFrame(onFrame)
    }
    rafId = requestAnimationFrame(onFrame)
  }

  const stopLoop = () => {
    if (rafId) cancelAnimationFrame(rafId)
    rafId = 0
    lastTimestamp = -1
  }

  // 冻结自动滚动：置焦点挂起 + 清空 scrollEndTime（canResumeAutoAlign 恒 false）
  // + 补丁 resetScroll（任何解除冻结的路径都被重新冻结）
  const freezeAutoScroll = () => {
    const player = lyricPlayer.value
    if (!player) return
    try {
      const st = player.scrollState
      if (st) {
        st.isAutoAlignSuspended = true
        st.isTouchScrolled = true
      }
      const engine = player.scrollEngine
      if (engine) engine.scrollEndTime = void 0
      if (!freezePatched && typeof player.resetScroll === 'function') {
        freezePatched = true
        const original = player.resetScroll.bind(player)
        player.resetScroll = () => {
          original()
          const s = player.scrollState
          if (s) {
            s.isAutoAlignSuspended = true
            s.isTouchScrolled = true
          }
          const e = player.scrollEngine
          if (e) e.scrollEndTime = void 0
        }
      }
    } catch (e) {
      console.warn('[useLyricPlayer] 冻结自动滚动失败:', e)
    }
  }

  // 把选中态同步到 AMLL 行 DOM（.lyric-line-selected 类，与 hover 观感一致）
  const applySelectionClasses = () => {
    const groups = lyricPlayer.value?.currentLyricGroups
    if (!Array.isArray(groups)) return
    const sel = new Set(selectedIndices.value)
    groups.forEach((group: any, i: number) => {
      const el = group?.getElement?.()
      if (el) el.classList.toggle('lyric-line-selected', sel.has(i))
    })
  }

  const applyConfig = () => {
    const player = lyricPlayer.value
    if (!player) return
    const c = config.value
    try {
      player.setEnableSpring?.(c.enableSpring)
      player.setEnableBlur?.(c.enableBlur)
      player.setEnableScale?.(c.enableScale)
      player.setAlignPosition?.(c.alignPosition)
      player.setAlignAnchor?.('top')
      player.setEnableAutoSeekDetection?.(false)
      player.setHidePassedLines?.(false)
      // 逐字渐变宽度调小（默认 .5），让逐字点亮边界更清晰、更「逐字」而非整行模糊
      player.setWordFadeWidth?.(0.15)
      // 增大 overscan：预渲染视口外更多行，避免首次滚动时新进入的行
      // 从默认位置「从天而降」（它们此前未计算 transform）。
      player.setOverscanPx?.(6000)
    } catch (e) {
      console.warn('[useLyricPlayer] 应用配置失败:', e)
    }
  }

  /** 设置动态背景封面（传入封面 URL，AMLL 内部会以 crossOrigin=anonymous 加载） */
  const setBackgroundAlbum = async (url: string) => {
    const bg = background.value
    if (!bg?.setAlbum) return
    try {
      await bg.setAlbum(url || undefined)
    } catch (e) {
      console.warn('[useLyricPlayer] 设置动态背景封面失败:', e)
    }
  }

  /** 同步动态背景动画的播放状态 */
  const setBackgroundPlaying = (playing: boolean) => {
    const bg = background.value
    if (!bg) return
    try {
      if (playing) bg.resume?.()
      else bg.pause?.()
    } catch (e) {
      console.warn('[useLyricPlayer] 切换动态背景播放状态失败:', e)
    }
  }

  const initializeLyricPlayer = async (container: HTMLElement) => {
    if (isInitialized.value || !container) return
    try {
      containerElement.value = container
      const { LyricPlayer, BackgroundRender, MeshGradientRenderer } =
        await import('@applemusic-like-lyrics/core')
      if (!LyricPlayer) throw new Error('LyricPlayer 类未找到')

      const player = new LyricPlayer()
      lyricPlayer.value = player
      container.appendChild(player.getElement())

      // AMLL 动态背景（封面 MeshGradient 流体），插在歌词元素之前
      try {
        if (BackgroundRender && MeshGradientRenderer?.isSupported?.()) {
          const bg = BackgroundRender.new(MeshGradientRenderer)
          bg.setFPS?.(30)
          bg.setRenderScale?.(0.6)
          bg.setHasLyric?.(true)
          bg.resume?.()
          const bgEl = bg.getElement()
          bgEl.classList.add('amll-bg')
          // AMLL BackgroundRender 构造器内联设置了 zIndex=-1，会把 canvas 压到容器
          // 不透明背景之后（视觉上消失）。这里覆盖为 0，置于歌词层（z-index:1）之下。
          bgEl.style.zIndex = '0'
          container.insertBefore(bgEl, player.getElement())
          background.value = bg
        }
      } catch (e) {
        console.warn('[useLyricPlayer] 初始化动态背景失败:', e)
      }

      applyConfig()
      freezeAutoScroll()

      player.addEventListener?.('line-click', (evt: any) => {
        const lineIndex = evt?.lineIndex
        if (typeof lineIndex === 'number' && lineIndex >= 0) {
          onLineClickCallback.value?.(lineIndex)
        }
      })

      isInitialized.value = true
      startLoop()
    } catch (error) {
      console.error('[useLyricPlayer] 初始化失败:', error)
    }
  }

  const setLyrics = (lyrics: PlayerLyricLine[]) => {
    const player = lyricPlayer.value
    if (!player?.setLyricLines) return
    try {
      // initialTime 传 0（静态选择器从顶部开始）
      player.setLyricLines(lyrics, 0)
      // setLyricLines 内部 rebuildLyricView 会 resetScroll，需重新冻结
      freezeAutoScroll()
      player.update?.(0)
      applySelectionClasses()
    } catch (error) {
      console.error('[useLyricPlayer] 设置歌词失败:', error)
    }
  }

  const updateTime = (time: number) => {
    const player = lyricPlayer.value
    if (!player?.setCurrentTime) return
    try {
      player.setCurrentTime(Math.floor(time), false)
      // 逐字高亮由 setCurrentTime 驱动；重新冻结防止滚动
      freezeAutoScroll()
    } catch (error) {
      console.error('[useLyricPlayer] 更新时间失败:', error)
    }
  }

  const setSelectedIndices = (indices: number[]) => {
    selectedIndices.value = [...indices]
    applySelectionClasses()
  }

  // 播放状态驱动逐字卡拉OK高亮：resume 让 mask 动画随真实时间推进（字逐一点亮），
  // pause 冻结。参照 VoiceHub LyricPlayer.vue 的 playing prop 用法。不驱动滚动。
  const setPlaying = (playing: boolean) => {
    const player = lyricPlayer.value
    if (!player) return
    try {
      if (playing) player.resume?.()
      else player.pause?.()
    } catch (e) {
      console.warn('[useLyricPlayer] 切换播放状态失败:', e)
    }
  }

  // 容器从 display:none 恢复可见后，AMLL 不会自动重算布局（隐藏时尺寸为 0，行位置错乱）。
  // 强制重建歌词视图 + 重新冻结滚动 + 重刷选中态。保留当前播放进度避免逐字高亮丢失。
  const relayout = () => {
    const player = lyricPlayer.value
    if (!player) return
    try {
      const t = player.getCurrentTime?.() ?? 0
      player.rebuildLyricView?.(t)
      freezeAutoScroll()
      player.update?.(0)
      applySelectionClasses()
    } catch (e) {
      console.warn('[useLyricPlayer] 重新布局失败:', e)
    }
  }

  const onLineClick = (cb: (lineIndex: number) => void) => {
    onLineClickCallback.value = cb
  }

  const dispose = () => {
    stopLoop()
    if (background.value?.dispose) {
      try {
        background.value.dispose()
      } catch (error) {
        console.error('[useLyricPlayer] 清理动态背景失败:', error)
      }
    }
    background.value = null
    if (lyricPlayer.value?.dispose) {
      try {
        lyricPlayer.value.dispose()
      } catch (error) {
        console.error('[useLyricPlayer] 清理失败:', error)
      }
    }
    lyricPlayer.value = null
    isInitialized.value = false
    containerElement.value = null
    onLineClickCallback.value = null
    freezePatched = false
  }

  onUnmounted(() => dispose())

  return {
    lyricPlayer: computed(() => lyricPlayer.value),
    isInitialized: computed(() => isInitialized.value),
    config: computed(() => config.value),
    initializeLyricPlayer,
    setLyrics,
    updateTime,
    setSelectedIndices,
    onLineClick,
    setBackgroundAlbum,
    setBackgroundPlaying,
    setPlaying,
    relayout,
    dispose,
    applyConfig
  }
}
