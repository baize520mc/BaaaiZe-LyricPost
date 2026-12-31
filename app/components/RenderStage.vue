<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue'
import { useAppFlow } from '~/composables/useAppFlow'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { usePoster } from '~/composables/usePoster'
import { useLyrics } from '~/composables/useLyrics'
import { useSelection } from '~/composables/useSelection'
import { exportPosterImage, renderPosterBlob, type ExportFormat } from '~/utils/render/exportImage'
import { ensureFonts } from '~/utils/render/fonts'
import { bestContrastColor, extractCoverPalette, hexToRgb, rgbToHex } from '~/utils/render/paint'
import {
  VIDEO_LIMITS,
  type KaraokeLineTiming,
  type KaraokeState,
  type PosterConfig,
  type PosterLine,
  type RenderState
} from '~/utils/render/types'
import {
  canExportVideoClientSide,
  downloadBlob,
  exportKaraokeVideo,
  videoExportUnavailableReason,
  videoFrameSize
} from '~/utils/video/exportVideo'
import { clipWindow } from '~/utils/video/clip'
import PosterCanvas from './PosterCanvas.vue'
import PlayerBar from './PlayerBar.vue'
import AppIcon from './AppIcon.vue'

type ExportMode = 'image' | 'video' | 'live'

/** 模板 C 的相纸色，用于挑对比度最高的高亮色 */
const PAPER_HEX = '#EDE9D7'

const { goEditor } = useAppFlow()
const { currentSong, audioIncomplete } = useAudioPlayer()
// 与编辑页共用参数与渲染状态，预览直接用编辑页的 PosterCanvas
const { config, size, renderState, selectedCount, selectedLines, loadCover, coverImage, updateConfig } = usePoster()
const { currentLyrics } = useLyrics()
const { selectedIndices } = useSelection()

const mode = ref<ExportMode>('image')
const format = ref<ExportFormat>('png')
const scale = ref(2)
const fps = ref<number>(30)
const lineIndex = ref<number | null>(null)
const rendering = ref(false)
/** 渲染完成后的一行实测数据（尺寸 / 帧率 / 时长 / 音频轨），用于判断有无声音 */
const renderInfo = ref('')
const progress = ref(0)
const progressLabel = ref('')
const error = ref('')

const isVideoMode = computed(() => mode.value === 'video')
/** 视频与 Live 图共用「选一句 + 点亮」的预览与参数 */
const isMotionMode = computed(() => mode.value !== 'image')
const isLiveMode = computed(() => mode.value === 'live')
const isC = computed(() => config.value.templateId === 'templateC')
const videoSupported = computed(() => canExportVideoClientSide())
const videoBlockedReason = computed(() => videoExportUnavailableReason())
/** 音频文件缺失或为试听片段时，视频与 Live 图不可用 */
const motionDisabled = computed(() => !videoSupported.value || audioIncomplete.value)
watch(audioIncomplete, (blocked) => {
  if (blocked && mode.value !== 'image') mode.value = 'image'
})

/** Live 图：5 位码 + 三个成品的下载地址 */
type LivePhase = 'idle' | 'uploading' | 'queued' | 'packing' | 'done' | 'failed'
const livePhase = ref<LivePhase>('idle')
const liveCode = ref('')
const liveSeconds = ref(0)
const liveLinks = ref<{ motion: string | null; still: string | null; mov: string | null; pvt: string | null }>({
  motion: null,
  still: null,
  mov: null,
  pvt: null
})
const liveError = ref('')
const copied = ref(false)
const copyFailed = ref(false)
/** 目标平台：Apple 只给码 + 快捷指令；安卓直接把动态照片文件拉下来 */
const livePlatform = ref<'ios' | 'android'>('ios')
/** iOS 快捷指令：读取 5 位码并保存实况照片 */
const SHORTCUT_URL = 'https://bzweb.link/lyricpost-live'
/** Live 图：社交平台限 3 秒（整句太长时只取其中一段，画面/时序与完整版同源） */
const CLIP_SECONDS = 3
const clipToThree = ref(false)
const clipAnchor = ref<'head' | 'middle' | 'tail'>('head')
const liveExpiresAt = ref(0)
let pollTimer: ReturnType<typeof setTimeout> | null = null
let liveClock: ReturnType<typeof setInterval> | null = null

const liveStatusText = computed(() => {
  switch (livePhase.value) {
    case 'uploading':
      return '上传中'
    case 'queued':
      return '排队中'
    case 'packing':
      return '封装中'
    case 'done':
      return `已完成 · ${Math.max(1, Math.round(liveSeconds.value / 60))} 分钟后过期`
    case 'failed':
      return liveError.value || '封装失败'
    default:
      return ''
  }
})

// 与编辑页一致：≥900px 左右分栏，否则上下堆叠
const isWide = ref(false)
let mql: MediaQueryList | null = null
const updateWide = () => {
  isWide.value = window.matchMedia('(min-width: 900px)').matches
}
onMounted(() => {
  mql = window.matchMedia('(min-width: 900px)')
  isWide.value = mql.matches
  mql.addEventListener('change', updateWide)
})
onBeforeUnmount(() => {
  mql?.removeEventListener('change', updateWide)
  if (pollTimer) clearTimeout(pollTimer)
  if (liveClock) clearInterval(liveClock)
})

const scaleOptions = computed(() => [1, 2, 3])

const songDuration = computed(() =>
  currentSong.value?.duration ? currentSong.value.duration / 1000 : 0
)

/**
 * 视频画面 = 编辑页选中的整块歌词；其中「渲染页里选中的那一句」才有卡拉 OK，
 * 且 BGM 只切那一句的区间。每行带整行起止（秒）与逐词时序（毫秒）。
 * 行尾 = 下一句主歌词的起点（最后一句最多 +4s，且不越过歌曲时长）。
 */
const videoLines = computed(() => {
  const list = currentLyrics.value
  const total = songDuration.value
  return selectedIndices.value
    .map((index, position) => {
      const line = list[index]
      if (!line) return null
      const start = line.time / 1000
      const next = list[index + 1]
      const rawEnd = next
        ? next.time / 1000
        : Math.max(start + 1, total ? Math.min(start + 4, total) : start + 4)
      const words = (line.words ?? [])
        .filter((word) => word.content)
        .map((word) => ({
          start: word.time,
          end: word.time + Math.max(1, word.duration),
          text: word.content
        }))
      // 有逐词时间就用「最后一个词唱完」作为句尾（比下一句起点更接近真实时长）
      const wordsEnd = words.length > 1 ? words[words.length - 1]!.end / 1000 : 0
      const trimmedEnd = wordsEnd > start ? Math.min(rawEnd, wordsEnd) : rawEnd
      const end = Math.max(start + 0.4, trimmedEnd)
      return {
        index,
        position,
        content: line.content,
        start,
        end,
        tooLong: end - start > VIDEO_LIMITS.maxLineSeconds,
        words: words.length > 1 ? words : undefined
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
})

/** 渲染页里选中的那一句：只有它有卡拉 OK + 用它切 BGM 片段 */
const chosenLine = computed(() => videoLines.value.find((line) => line.index === lineIndex.value) ?? null)

/** 整块歌词的时序：只有选中句有时序，其余行留空（不点亮） */
const karaokeTimings = computed<Array<KaraokeLineTiming | undefined>>(() => {
  const target = chosenLine.value
  return selectedLines.value.map((_, position) =>
    target && position === target.position
      ? {
          start: Math.round(target.start * 1000),
          end: Math.round(target.end * 1000),
          words: target.words
        }
      : undefined
  )
})

/** 预览停在哪一刻：选中行的 40% 处 */
const previewMoment = computed(() => {
  const target = chosenLine.value
  if (!target) return 0
  return (target.start + (target.end - target.start) * 0.4) * 1000
})

/** 模板 C 的默认高亮色：封面色板里与相纸对比度最高的那个 */
const autoHighlight = computed(() => {
  const paper = hexToRgb(PAPER_HEX)
  const img = coverImage.value
  if (!paper || !img) return '#8A6F6B'
  const palette = extractCoverPalette(img, 6)
  const picked = bestContrastColor(palette, paper)
  return picked ? rgbToHex(picked) : '#8A6F6B'
})

const paletteColors = computed(() => {
  const img = coverImage.value
  if (!img) return [] as string[]
  return extractCoverPalette(img, 6).map((c) => rgbToHex(c))
})

/** 只有模板 C 用自定义高亮色；其它模板已唱部分就是歌词本色（模板内部决定） */
const highlightColor = computed(() => (isC.value ? config.value.karaokeColor || autoHighlight.value : ''))

const pickHighlight = (color: string) => updateConfig({ karaokeColor: color.toLowerCase() })
const onCustomHighlight = (e: Event) => pickHighlight((e.target as HTMLInputElement).value)
/** 色值比较统一小写（`<input type="color">` 与 rgbToHex 都是小写，但用户手选可能是大写） */
const sameColor = (a: string, b: string) => !!a && a.toLowerCase() === b.toLowerCase()

/** 视频 / Live 图都要满幅矩形：透明圆角在视频里会变成黑角 */
const videoConfig = computed<PosterConfig>(() => ({ ...config.value, cardRadius: 0 }))
const stageConfig = computed<PosterConfig>(() => (isMotionMode.value ? videoConfig.value : config.value))

/** 视频 / Live 图预览：整块已选歌词，只有选中句点亮 */
const previewLines = computed<PosterLine[] | undefined>(() =>
  isMotionMode.value && selectedLines.value.length ? selectedLines.value : undefined
)
const previewKaraoke = computed<KaraokeState | null>(() => {
  if (!previewLines.value || !chosenLine.value) return null
  return {
    time: previewMoment.value,
    highlightColor: highlightColor.value,
    timings: karaokeTimings.value
  }
})

const filenameBase = computed(
  () => `${currentSong.value?.title ?? 'lyric-poster'}_${currentSong.value?.artist ?? ''}`.trim()
)

const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

/** 列表里显示的是「这一句本身有多长」，不是它在整首里的位置 */
const formatDuration = (seconds: number) => `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`

const pickLine = (index: number) => {
  lineIndex.value = lineIndex.value === index ? null : index
}

/** 导出结果上报（后台海报统计） */
const reportPoster = (success: boolean, errorText?: string) => {
  const song = currentSong.value
  if (!song) return
  $fetch('/api/poster-report', {
    method: 'POST',
    body: {
      title: song.title,
      artist: song.artist,
      cover: song.cover || '',
      template: config.value.templateId,
      mode: mode.value,
      success,
      error: errorText || '',
      lineCount: selectedLines.value.length,
      duration: song.duration ? song.duration / 1000 : null
    }
  }).catch(() => {})
}

const doRender = async () => {
  error.value = ''
  renderInfo.value = ''
  rendering.value = true
  progress.value = 0
  progressLabel.value = ''
  try {
    await ensureFonts([config.value.fontWeight, 400, 600])
    await loadCover(currentSong.value?.cover ?? '')

    if (isMotionMode.value) {
      if (audioIncomplete.value) throw new Error('音频文件不完整，无法合成视频')
      const target = chosenLine.value
      if (!target) throw new Error('先在右侧选一句歌词')
      const audioUrl = currentSong.value?.playUrl ?? ''
      if (!audioUrl) throw new Error('播放链接未就绪')
      // 画面仍是整块已选歌词；只有 target 那一行有点亮时序
      const fullStart = target.start
      const fullEnd = Math.max(target.end, fullStart + 0.4)
      // Live 图限 3 秒：只截取「整句」里的一段，帧时间仍用绝对歌曲时间，所以效果与完整版完全一致
      const win =
        isLiveMode.value && clipToThree.value
          ? clipWindow(fullStart, fullEnd, CLIP_SECONDS, clipAnchor.value)
          : { start: fullStart, end: fullEnd }
      const startTime = win.start
      const endTime = win.end
      const state: RenderState = {
        ...renderState.value,
        lines: selectedLines.value,
        karaoke: {
          time: Math.round(startTime * 1000),
          highlightColor: highlightColor.value,
          timings: karaokeTimings.value
        }
      }
      const result = await exportKaraokeVideo({
        state,
        config: videoConfig.value,
        startTime,
        endTime,
        audioUrl,
        fps: fps.value,
        // iOS 实况照片：首帧画成静态海报，和静止图完全一致
        posterFirstFrame: isLiveMode.value && livePlatform.value === 'ios',
        onProgress: (p, label) => {
          progress.value = p
          if (label) progressLabel.value = label
        }
      })
      renderInfo.value = `${result.width}×${result.height} · ${fps.value}fps · ${result.duration.toFixed(1)}s · 音频 ${(result.audio.sampleRate / 1000).toFixed(1)}k/${result.audio.channels}ch ${result.audio.chunks}块 ${result.audio.mode}`

      if (isLiveMode.value) {
        progressLabel.value = '生成静止图'
        // iOS 实况照片：静止图 = 视频第一帧。视频的第一步已经用 posterFirstFrame 把首帧
        // 画成静态海报，所以这里出的图与视频首帧逐像素同源；宽度也对齐到 1080，
        // 长按展开时不会出现「海报 → 未唱歌词」的跳变。安卓仍按图片海报导出。
        const stillState: RenderState = { ...renderState.value, lines: selectedLines.value }
        const stillScale =
          livePlatform.value === 'ios' ? videoFrameSize(size.value).width / size.value.width : 2
        const still = await renderPosterBlob(stillState, videoConfig.value, undefined, 'jpeg', stillScale)
        progressLabel.value = '上传'
        const form = new FormData()
        form.append('still', still, 'still.jpg')
        form.append('clip', result.blob, 'clip.mp4')
        form.append('template', config.value.templateId)
        form.append('lineText', target.content)
        form.append('lineStart', String(startTime))
        form.append('lineEnd', String(endTime))
        const created = await $fetch<{ code: string; expiresAt: number }>('/api/livephoto/create', {
          method: 'POST',
          body: form
        })
        liveCode.value = created.code
        liveExpiresAt.value = created.expiresAt
        liveSeconds.value = Math.max(0, Math.round((created.expiresAt - Date.now()) / 1000))
        reportPoster(true)
        livePhase.value = 'queued'
        liveLinks.value = { motion: null, still: null, mov: null, pvt: null }
        liveError.value = ''
        autoDownloaded.value = false
        // Apple 走快捷指令：码自动进剪贴板（失败也有复制按钮兜底）；安卓不需要码
        if (livePlatform.value === 'ios') void copyCode()
        startLiveClock()
        schedulePoll()
        return
      }

      downloadBlob(result.blob, `${filenameBase.value}_${formatTime(startTime)}.mp4`)
      reportPoster(true)
      return
    }

    if (!selectedCount.value) throw new Error('先选歌词')
    await exportPosterImage(
      renderState.value,
      config.value,
      size.value,
      format.value,
      scale.value,
      filenameBase.value || 'lyric-poster'
    )
    reportPoster(true)
  } catch (e) {
    error.value = (e as Error)?.message || '渲染失败'
    reportPoster(false, error.value)
  } finally {
    rendering.value = false
    progress.value = 0
    progressLabel.value = ''
  }
}

interface LiveMeta {
  ok: boolean
  code: string
  status: 'queued' | 'encoding' | 'packing' | 'done' | 'failed' | 'missing'
  progress: number
  error: string | null
  message?: string
  expiresAt: number | null
  files: { motion: string | null; still: string | null; mov: string | null; pvt: string | null }
}

const schedulePoll = () => {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = setTimeout(async () => {
    if (!liveCode.value) return
    try {
      const meta = await $fetch<LiveMeta>(`/api/livephoto/${liveCode.value}`)
      if (!meta.ok) {
        livePhase.value = 'failed'
        liveError.value = meta.message || '短码不存在或已过期'
        return
      }
      liveLinks.value = meta.files
      if (meta.status === 'done') {
        livePhase.value = 'done'
        // 安卓：封装完成立刻把动态照片文件拉下来，不用再点链接
        if (livePlatform.value === 'android' && !autoDownloaded.value) {
          autoDownloaded.value = true
          downloadMotion()
        }
        return
      }
      if (meta.status === 'failed') {
        livePhase.value = 'failed'
        liveError.value = meta.error || '封装失败'
        return
      }
      livePhase.value = meta.status === 'packing' ? 'packing' : 'queued'
      schedulePoll()
    } catch (e) {
      livePhase.value = 'failed'
      liveError.value = (e as Error)?.message || '查询失败'
    }
  }, 1200)
}

const startLiveClock = () => {
  if (liveClock) clearInterval(liveClock)
  liveClock = setInterval(() => {
    liveSeconds.value = Math.max(0, Math.round((liveExpiresAt.value - Date.now()) / 1000))
  }, 15_000)
}

const copyCode = async () => {
  if (!liveCode.value) return
  const ok = await writeClipboard(liveCode.value)
  copied.value = ok
  copyFailed.value = !ok
  setTimeout(() => {
    copied.value = false
    copyFailed.value = false
  }, 2000)
}

/**
 * 非安全上下文（http + 自定义域名）下 navigator.clipboard 不存在，
 * 必须退回 execCommand('copy')，否则「复制」按钮完全无效。
 */
const writeClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 继续走兜底
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '-1000px'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

/** 安卓：包装完成后自动下载动态照片文件 */
const autoDownloaded = ref(false)
const downloadMotion = () => {
  const url = liveLinks.value.motion
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = ''
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

const canRender = computed(() => {
  if (rendering.value) return false
  if (isMotionMode.value && audioIncomplete.value) return false
  if (isMotionMode.value) return !!chosenLine.value && !chosenLine.value.tooLong
  return selectedCount.value > 0
})
</script>

<template>
  <div class="render" :class="{ 'is-narrow': !isWide }">
    <header class="render-bar">
      <button class="back-btn" aria-label="返回编辑" @click="goEditor">
        <AppIcon name="arrow-left" :size="22" />
      </button>
      <img v-if="currentSong?.cover" class="song-cover" :src="currentSong.cover" alt="" />
      <div v-else class="song-cover placeholder" />
      <div class="song-meta">
        <div class="song-name">{{ currentSong?.title }}</div>
        <div class="song-sub">{{ currentSong?.artist }} · {{ currentSong?.album }}</div>
      </div>
    </header>

    <main class="render-main">
      <div class="render-card" :class="{ 'is-wide': isWide }">
        <aside class="settings">
          <section class="group">
            <div class="row">
              <span class="label">导出</span>
              <div class="seg">
                <button
                  class="seg-btn"
                  :class="{ active: mode === 'image' }"
                  @click="mode = 'image'"
                >
                  图片
                </button>
                <button
                  class="seg-btn"
                  :class="{ active: mode === 'video' }"
                  :disabled="motionDisabled"
                  @click="mode = 'video'"
                >
                  视频
                </button>
                <button
                  class="seg-btn"
                  :class="{ active: mode === 'live' }"
                  :disabled="motionDisabled"
                  @click="mode = 'live'"
                >
                  Live 图
                </button>
              </div>
            </div>
            <p v-if="videoBlockedReason && !audioIncomplete" class="motion-hint">
              {{
                videoBlockedReason === 'insecure'
                  ? '视频 / Live 图需要通过 HTTPS 访问'
                  : '当前浏览器不支持视频合成'
              }}
            </p>

            <template v-if="mode === 'image'">
              <div class="row">
                <span class="label">格式</span>
                <div class="seg">
                  <button
                    class="seg-btn"
                    :class="{ active: format === 'png' }"
                    @click="format = 'png'"
                  >
                    PNG
                  </button>
                  <button
                    class="seg-btn"
                    :class="{ active: format === 'jpeg' }"
                    @click="format = 'jpeg'"
                  >
                    JPG
                  </button>
                </div>
              </div>
              <div class="row">
                <span class="label">分辨率</span>
                <div class="seg">
                  <button
                    v-for="s in scaleOptions"
                    :key="s"
                    class="seg-btn"
                    :class="{ active: scale === s }"
                    @click="scale = s"
                  >
                    {{ s }}×
                  </button>
                </div>
              </div>
            </template>

            <template v-if="mode !== 'image'">
              <div v-if="mode === 'live'" class="row">
                <span class="label">平台</span>
                <div class="seg">
                  <button
                    class="seg-btn"
                    :class="{ active: livePlatform === 'ios' }"
                    @click="livePlatform = 'ios'"
                  >
                    Apple
                  </button>
                  <button
                    class="seg-btn"
                    :class="{ active: livePlatform === 'android' }"
                    @click="livePlatform = 'android'"
                  >
                    安卓
                  </button>
                </div>
              </div>

              <div class="row">
                <span class="label">帧率</span>
                <div class="seg">
                  <button
                    v-for="f in VIDEO_LIMITS.fpsOptions"
                    :key="f"
                    class="seg-btn"
                    :class="{ active: fps === f }"
                    @click="fps = f"
                  >
                    {{ f }}
                  </button>
                </div>
              </div>

              <template v-if="mode === 'live'">
                <div class="row">
                  <span class="label">时长</span>
                  <div class="seg">
                    <button
                      class="seg-btn"
                      :class="{ active: !clipToThree }"
                      @click="clipToThree = false"
                    >
                      整句
                    </button>
                    <button
                      class="seg-btn"
                      :class="{ active: clipToThree }"
                      @click="clipToThree = true"
                    >
                      ≤3s
                    </button>
                  </div>
                </div>
                <div v-if="clipToThree" class="row">
                  <span class="label">裁切</span>
                  <div class="seg seg--wrap">
                    <button
                      class="seg-btn"
                      :class="{ active: clipAnchor === 'head' }"
                      @click="clipAnchor = 'head'"
                    >
                      前 3s
                    </button>
                    <button
                      class="seg-btn"
                      :class="{ active: clipAnchor === 'middle' }"
                      @click="clipAnchor = 'middle'"
                    >
                      中间 3s
                    </button>
                    <button
                      class="seg-btn"
                      :class="{ active: clipAnchor === 'tail' }"
                      @click="clipAnchor = 'tail'"
                    >
                      后 3s
                    </button>
                  </div>
                </div>
              </template>

              <div v-if="isC" class="row">
                <span class="label">高亮</span>
                <div class="swatches">
                  <button
                    v-for="color in paletteColors"
                    :key="color"
                    class="swatch"
                    :class="{ active: sameColor(highlightColor, color) }"
                    :style="{ background: color }"
                    :aria-label="color"
                    :aria-pressed="sameColor(highlightColor, color)"
                    @click="pickHighlight(color)"
                  />
                  <label
                    class="swatch swatch--custom"
                    :class="{ active: !paletteColors.some((c) => sameColor(highlightColor, c)) }"
                    :aria-label="'自定义'"
                  >
                    <input
                      type="color"
                      :value="highlightColor"
                      @input="onCustomHighlight"
                    />
                  </label>
                </div>
              </div>

              <div class="lyric-block">
                <span class="lyric-block-title">歌词选择</span>
                <div class="lyric-picker" role="listbox">
                  <button
                    v-for="line in videoLines"
                    :key="line.index"
                    class="lyric-item"
                    :class="{ 'is-active': lineIndex === line.index, 'is-disabled': line.tooLong }"
                    role="option"
                    :aria-selected="lineIndex === line.index"
                    :aria-disabled="line.tooLong"
                    :disabled="line.tooLong"
                    @click="pickLine(line.index)"
                  >
                    <span class="lyric-text">{{ line.content }}</span>
                    <span class="lyric-time">{{ line.tooLong ? '超过 15s' : formatDuration(line.end - line.start) }}</span>
                  </button>
                  <p v-if="!videoLines.length" class="lyric-empty">还没有选择歌词</p>
                </div>
              </div>
            </template>
          </section>
        </aside>

        <section class="preview">
          <PosterCanvas :lines="previewLines" :karaoke="previewKaraoke" :config="stageConfig" />
          <div v-if="rendering" class="progress">
            <div class="progress-bar">
              <div class="progress-fill" :style="{ width: `${Math.round(progress * 100)}%` }" />
            </div>
            <span class="progress-label">{{ progressLabel }}</span>
          </div>
        </section>
      </div>

      <div v-if="mode === 'live' && livePhase !== 'idle'" class="live-result">
        <!-- Apple：只给 5 位码 + 快捷指令 -->
        <template v-if="livePlatform === 'ios'">
          <div class="live-row">
            <span class="live-code">{{ liveCode || '·····' }}</span>
            <button class="copy-btn" :disabled="!liveCode" @click="copyCode">
              {{ copied ? '已复制' : copyFailed ? '复制失败' : '复制' }}
            </button>
            <span class="live-status" :class="{ 'is-failed': livePhase === 'failed' }">{{ liveStatusText }}</span>
          </div>
          <p v-if="copyFailed" class="live-hint">选中 5 位码手动复制</p>
          <div v-if="livePhase === 'done'" class="live-links">
            <a class="live-shortcut" :href="SHORTCUT_URL" target="_blank" rel="noopener">用快捷指令保存实况照片</a>
            <a v-if="liveLinks.still" class="live-link" :href="liveLinks.still" download>备用 · JPG</a>
            <a v-if="liveLinks.mov" class="live-link" :href="liveLinks.mov" download>备用 · MOV</a>
            <a v-if="liveLinks.pvt" class="live-link" :href="liveLinks.pvt" download>.pvt</a>
          </div>
        </template>

        <!-- 安卓：直接把动态照片文件拉下来 -->
        <template v-else>
          <div class="live-row">
            <span class="live-status" :class="{ 'is-failed': livePhase === 'failed' }">{{ liveStatusText }}</span>
            <button
              v-if="livePhase === 'done' && liveLinks.motion"
              class="copy-btn"
              @click="downloadMotion"
            >
              重新下载
            </button>
          </div>
          <p v-if="livePhase === 'done'" class="live-hint">已开始下载动态照片，保存到相册即可。</p>
        </template>
      </div>

      <div v-if="error" class="render-error">{{ error }}</div>
      <div v-else-if="renderInfo" class="render-info">{{ renderInfo }}</div>
    </main>

    <footer class="render-footer" :class="{ 'is-narrow': !isWide }">
      <PlayerBar class="footer-player" />
      <button class="render-btn" :disabled="!canRender" @click="doRender">
        <AppIcon name="download" :size="18" />
        <span>{{ rendering ? '渲染中…' : '渲染' }}</span>
      </button>
    </footer>
  </div>
</template>

<style scoped>
.render {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  overflow: hidden;
}

.render-bar {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  padding: var(--spacing-md) var(--spacing-lg);
  background: var(--bg-secondary);
  flex-shrink: 0;
}
.back-btn {
  color: var(--text-secondary);
  padding: 4px;
  display: flex;
  align-items: center;
}
.back-btn:hover {
  color: var(--text-primary);
}
.song-cover {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-sm);
  object-fit: cover;
  flex-shrink: 0;
}
.song-cover.placeholder {
  background: var(--bg-quaternary);
}
.song-meta {
  flex: 1;
  min-width: 0;
}
.song-name {
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.song-sub {
  font-size: 13px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.render-main {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  padding: var(--spacing-md);
  overflow: hidden;
}

/* 窄屏：不锁一屏高度，设置 + 预览按内容排，超高时整页滚动 */
.render.is-narrow {
  height: auto;
  max-height: none;
  min-height: 100dvh;
  overflow: visible;
}
.render.is-narrow .render-main {
  flex: 1 0 auto;
  overflow: visible;
}
.render.is-narrow .render-card {
  flex: 0 0 auto;
  overflow: visible;
}
.render-footer.is-narrow {
  position: sticky;
  bottom: 0;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border-tertiary);
}

/* 大容器：设置 + 预览 */
.render-card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  padding: var(--spacing-md);
  background: var(--bg-secondary);
  border-radius: var(--radius-lg);
  overflow: hidden;
}
.render-card.is-wide {
  flex-direction: row;
}

.settings {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
  padding: var(--spacing-md);
  background: var(--bg-primary);
  border-radius: var(--radius-md);
  overflow-y: auto;
}
.render-card.is-wide .settings {
  width: 300px;
}

.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  min-height: 32px;
}
.label {
  flex: 0 0 56px;
  font-size: 13px;
  color: var(--text-secondary);
}
.motion-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.seg {
  display: flex;
  gap: 2px;
  margin-left: auto;
  padding: 2px;
  background: var(--bg-tertiary);
  border-radius: var(--radius-sm);
}

/* 三个字以上的分段（如前 3s / 中间 3s / 后 3s）在 300px 宽的设置栏里要能折行 */
.seg--wrap {
  flex-wrap: wrap;
  justify-content: flex-end;
  max-width: 210px;
}
.seg-btn {
  padding: 5px 12px;
  border-radius: 6px;
  font-size: 13px;
  color: var(--text-secondary);
}
.seg-btn.active {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}
.seg-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}
.swatch {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid var(--border-secondary);
}
.swatch.active {
  box-shadow:
    0 0 0 2px var(--bg-secondary),
    0 0 0 4px var(--primary);
}
.swatch--custom {
  position: relative;
  overflow: hidden;
  border-style: dashed;
  display: inline-grid;
  place-items: center;
}
.swatch--custom input {
  position: absolute;
  inset: -8px;
  width: 200%;
  height: 200%;
  opacity: 0;
  cursor: pointer;
}

.lyric-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1 1 auto;
  min-height: 0;
  padding: 10px;
  border-radius: var(--radius-md);
  background: var(--bg-primary);
  border: 1px solid var(--border-tertiary);
}
.lyric-block-title {
  flex-shrink: 0;
  padding-left: 2px;
  font-size: 11.5px;
  color: var(--text-tertiary);
}

.lyric-picker {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}
.lyric-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  text-align: left;
  font-size: 13px;
  color: var(--text-secondary);
}
.lyric-item:hover {
  background: var(--bg-hover);
}
.lyric-item.is-active {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}
.lyric-item.is-disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.lyric-empty {
  padding: 7px 8px;
  font-size: 12.5px;
  color: var(--text-quaternary);
}
.lyric-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lyric-time {
  flex-shrink: 0;
  font-size: 11.5px;
  color: var(--text-quaternary);
  font-variant-numeric: tabular-nums;
}

.preview {
  flex: 1;
  min-height: 0;
  min-width: 0;
  position: relative;
  display: flex;
  background: var(--bg-primary);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.progress {
  position: absolute;
  left: var(--spacing-lg);
  right: var(--spacing-lg);
  bottom: var(--spacing-lg);
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
}
.progress-bar {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.18);
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  background: var(--primary);
  transition: width 120ms linear;
}
.progress-label {
  font-size: 11.5px;
  color: var(--text-tertiary);
}

.render-error {
  flex-shrink: 0;
  color: var(--color-error);
  font-size: 13px;
}

.render-info {
  flex-shrink: 0;
  color: var(--text-quaternary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.live-result {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
  padding: var(--spacing-md);
  border-radius: var(--radius-lg);
  background: var(--bg-secondary);
  border: 1px solid var(--border-tertiary);
}

.live-row {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
}

.live-code {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.18em;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  user-select: all;
}

.live-hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-tertiary);
}

.copy-btn {
  flex-shrink: 0;
  padding: 6px 14px;
  border-radius: var(--radius-md);
  background: var(--bg-quaternary);
  color: var(--text-secondary);
  font-size: 13px;
  transition: background var(--transition-fast);
}

.copy-btn:hover:not(:disabled) {
  background: var(--bg-hover);
}

.copy-btn:disabled {
  color: var(--text-disabled);
}

.live-status {
  margin-left: auto;
  font-size: 12.5px;
  color: var(--text-quaternary);
}

.live-status.is-failed {
  color: var(--color-error);
}

.live-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--spacing-sm);
}

.live-link {
  padding: 6px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 12.5px;
  text-decoration: none;
  transition: background var(--transition-fast);
}

.live-link:hover {
  background: var(--bg-hover);
}

.live-shortcut {
  padding: 8px 16px;
  border-radius: var(--radius-md);
  background: var(--primary);
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition: background var(--transition-fast);
}

.live-shortcut:hover {
  background: var(--primary-hover, var(--primary));
}

.render-footer {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  padding: var(--spacing-sm) var(--spacing-lg);
  padding-bottom: calc(var(--spacing-sm) + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border-tertiary);
  background: var(--bg-secondary);
  flex-shrink: 0;
  position: relative;
  z-index: 4;
}
.footer-player {
  flex: 1 1 auto;
  min-width: 0;
}
.render-btn {
  padding: 12px 28px;
  border-radius: var(--radius-md);
  background: var(--primary);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.render-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.render-footer.is-narrow {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  padding: 10px var(--spacing-md);
  padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
}
.render-footer.is-narrow .footer-player {
  width: 100%;
}
.render-footer.is-narrow .render-btn {
  width: 100%;
  justify-content: center;
  padding: 10px 22px;
  font-size: 14px;
}
</style>
