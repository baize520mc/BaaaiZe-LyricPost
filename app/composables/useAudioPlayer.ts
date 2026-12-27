import { ref } from 'vue'

/**
 * 歌曲播放（模块级单例）
 * 真正的 <audio> 元素：选歌后拿到播放链即循环播放，作为编辑背景音乐。
 * currentPosition 单位为毫秒，供歌词逐字高亮同步。
 */
export type PlayableSong = {
  id: string | number
  title: string
  artist: string
  album: string
  duration: number
  musicUrl: string
  cover: string
  musicPlatform: 'netease' | 'tencent' | 'migu'
  musicId: string
  songmid?: string
  songId?: string
  playUrl?: string
  sourceInfo?: string
}

const currentSong = ref<PlayableSong | null>(null)
/** 音频文件缺失或为试听片段，且用户选择继续编辑：禁用需要音频的选项 */
const audioIncomplete = ref(false)
const isPlaying = ref(false)
const currentPosition = ref(0) // 毫秒
const duration = ref(0) // 毫秒

let audioEl: HTMLAudioElement | null = null

/** 渐变时长（毫秒） */
const FADE_MS = 400
let fadeRaf: number | null = null
/** iOS Safari 上 audio.volume 是只读的，先探一次再决定能不能做渐变 */
let volumeWritable: boolean | null = null

const canFade = (el: HTMLAudioElement): boolean => {
  if (volumeWritable === null) {
    const before = el.volume
    try {
      el.volume = before > 0.5 ? 0.4 : 0.6
    } catch {
      volumeWritable = false
      return false
    }
    volumeWritable = el.volume !== before
    el.volume = before
  }
  return volumeWritable
}

const cancelFade = () => {
  if (fadeRaf !== null) {
    cancelAnimationFrame(fadeRaf)
    fadeRaf = null
  }
}

/** 把音量从当前值线性过渡到 target；不支持改音量（iOS）时直接返回 */
const fadeTo = (target: number, ms = FADE_MS): Promise<void> => {
  const el = audioEl
  cancelFade()
  if (!el || !canFade(el)) return Promise.resolve()
  const from = el.volume
  if (Math.abs(from - target) < 0.01) {
    el.volume = target
    return Promise.resolve()
  }
  const start = performance.now()
  return new Promise((resolve) => {
    const step = (now: number) => {
      const k = ms <= 0 ? 1 : Math.min(1, (now - start) / ms)
      el.volume = Math.max(0, Math.min(1, from + (target - from) * k))
      if (k < 1) {
        fadeRaf = requestAnimationFrame(step)
      } else {
        fadeRaf = null
        resolve()
      }
    }
    fadeRaf = requestAnimationFrame(step)
  })
}

const ensureAudio = (): HTMLAudioElement => {
  if (audioEl) return audioEl
  const el = new Audio()
  el.loop = true
  el.preload = 'auto'
  el.addEventListener('timeupdate', () => {
    currentPosition.value = el.currentTime * 1000
  })
  el.addEventListener('durationchange', () => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      duration.value = el.duration * 1000
    }
  })
  el.addEventListener('error', () => {
    isPlaying.value = false
  })
  audioEl = el
  return el
}

export const useAudioPlayer = () => {
  /** 选歌：记录歌曲信息，重置进度（此时可能还没有播放链 URL） */
  const playSong = (song: PlayableSong) => {
    stopAudio()
    currentSong.value = song
    audioIncomplete.value = false
    duration.value = song.duration || 0
    currentPosition.value = 0
  }

  /**
   * 拿到播放链后开始循环播放。
   * 返回 Promise：真正开始播放（playing 事件）时 resolve true；
   * 加载错误 / 自动播放被拦截 / 超时（timeoutMs）时 resolve false。
   */
  const playAudio = (url: string, timeoutMs = 20000): Promise<boolean> => {
    return new Promise((resolve) => {
      if (!url) {
        resolve(false)
        return
      }
      const el = ensureAudio()
      el.src = url
      isPlaying.value = true
      // 从 0 渐入，避免「啪」地一下出声
      el.volume = 0

      let settled = false
      const finish = (val: boolean) => {
        if (settled) return
        settled = true
        el.removeEventListener('playing', onPlaying)
        el.removeEventListener('error', onError)
        window.clearTimeout(timer)
        resolve(val)
      }
      const onPlaying = () => {
        fadeTo(1)
        finish(true)
      }
      const onError = () => {
        isPlaying.value = false
        finish(false)
      }
      const timer = window.setTimeout(() => finish(false), timeoutMs)

      el.addEventListener('playing', onPlaying)
      el.addEventListener('error', onError)
      el.play().catch(() => {
        // 浏览器自动播放策略可能拦截；标记未播放但不阻断海报制作
        isPlaying.value = false
        finish(false)
      })
    })
  }

  /** 暂停：先淡出再停，避免硬切 */
  const pause = () => {
    isPlaying.value = false
    const el = audioEl
    if (!el) return
    fadeTo(0).then(() => {
      // 用户可能在淡出期间又点了播放
      if (!isPlaying.value) el.pause()
    })
  }

  /** 继续播放：从 0 淡入 */
  const resume = () => {
    if (!currentSong.value) return
    if (audioEl?.src) {
      isPlaying.value = true
      audioEl.volume = 0
      audioEl
        .play()
        .then(() => fadeTo(1))
        .catch(() => {
          isPlaying.value = false
        })
    } else {
      isPlaying.value = true
    }
  }

  const stopAudio = () => {
    cancelFade()
    audioEl?.pause()
    if (audioEl) {
      audioEl.volume = 1
      audioEl.removeAttribute('src')
    }
    isPlaying.value = false
    currentPosition.value = 0
  }

  const stop = () => {
    stopAudio()
    currentSong.value = null
    audioIncomplete.value = false
  }

  const setAudioIncomplete = (value: boolean) => {
    audioIncomplete.value = value
  }

  const setPosition = (pos: number) => {
    currentPosition.value = pos
    if (audioEl) audioEl.currentTime = pos / 1000
  }

  return {
    currentSong,
    audioIncomplete,
    isPlaying,
    currentPosition,
    duration,
    playSong,
    playAudio,
    pause,
    resume,
    stop,
    setAudioIncomplete,
    setPosition
  }
}
