/**
 * 海报共享状态（模块级单例）
 *
 * 预览（PosterCanvas）与导出（ExportStage）共用同一份 config / coverImage，
 * 彻底修掉「导出用默认参数、与实际预览不一致」的历史 bug。
 */
import { computed, ref, readonly } from 'vue'
import { useLyrics } from '~/composables/useLyrics'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { useSelection } from '~/composables/useSelection'
import { measurePoster } from '~/utils/render/drawFrame'
import type {
  PosterConfig,
  PosterLine,
  RenderState,
  TemplateId
} from '~/utils/render/types'
import { defaultPosterConfig, POSTER_LIMITS } from '~/utils/render/types'
import { getTemplate, TEMPLATE_LIST } from '~/utils/render/templates/index'
import { proxyImageUrl } from '~/utils/proxyImage'

/** 每个模板各自一份参数（切换模板不迁移、不互相影响） */
function createTemplateConfigs(): Record<TemplateId, PosterConfig> {
  const out = {} as Record<TemplateId, PosterConfig>
  for (const tpl of TEMPLATE_LIST) {
    out[tpl.id] = {
      ...defaultPosterConfig,
      templateId: tpl.id,
      textAlign: tpl.defaultAlign
    }
  }
  return out
}

const templateConfigs = ref<Record<TemplateId, PosterConfig>>(createTemplateConfigs())

/** 当前选中的模板 */
const activeId = ref<TemplateId>(defaultPosterConfig.templateId)

/** 当前模板自己的参数 */
const config = computed<PosterConfig>(() => templateConfigs.value[activeId.value])

/** 已加载的在线封面（null = 无封面 / 加载失败） */
const onlineCoverImage = ref<HTMLImageElement | null>(null)

/** 用户自定义封面（null = 未选择） */
const customCoverImage = ref<HTMLImageElement | null>(null)

/** 封面来源：在线获取 / 自定义 */
const coverSource = ref<'online' | 'custom'>('online')

/** 在线封面原始 URL（缩略图预览用） */
const onlineCoverUrl = ref('')

/** 自定义封面的本地 URL（缩略图预览用） */
const customCoverUrl = ref('')

/** 实际使用的封面（自定义未选时回退在线封面） */
const coverImage = computed<HTMLImageElement | null>(() =>
  coverSource.value === 'custom' && customCoverImage.value
    ? customCoverImage.value
    : onlineCoverImage.value
)

/** 当前封面预览 URL（模板缩略图跟随封面来源） */
const coverPreviewUrl = computed(() => {
  if (coverSource.value === 'custom' && customCoverUrl.value) return customCoverUrl.value
  return onlineCoverUrl.value
})

/** 当前封面 URL（去重用，避免重复请求） */
let currentCoverUrl = ''
let pendingLoad: Promise<void> | null = null

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/**
 * 加载封面（自动去重，同一 URL 复用同一 Promise）
 * 走 /api/proxy/image 绕开第三方封面（QQ 音乐）的 CORS 限制。
 */
export function loadCover(url: string): Promise<void> {
  if (!url) {
    onlineCoverImage.value = null
    onlineCoverUrl.value = ''
    currentCoverUrl = ''
    pendingLoad = null
    resetCustomCover()
    return Promise.resolve()
  }
  if (url === currentCoverUrl && pendingLoad) return pendingLoad
  if (url === currentCoverUrl && onlineCoverImage.value) return Promise.resolve()

  // 换歌（封面 URL 变化）时丢弃上一首的自定义封面
  if (url !== currentCoverUrl) resetCustomCover()
  currentCoverUrl = url
  onlineCoverUrl.value = url
  pendingLoad = new Promise<void>((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (currentCoverUrl === url) onlineCoverImage.value = img
      pendingLoad = null
      resolve()
    }
    img.onerror = () => {
      if (currentCoverUrl === url) onlineCoverImage.value = null
      pendingLoad = null
      resolve()
    }
    img.src = proxyImageUrl(url)
  })
  return pendingLoad
}

/** 选择自定义封面：校验类型并解码，失败保持原封面 */
export function loadCustomCover(file: File): Promise<boolean> {
  if (file.type && !file.type.startsWith('image/')) return Promise.resolve(false)
  const url = URL.createObjectURL(file)
  return new Promise<boolean>((resolve) => {
    const img = new Image()
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url)
        resolve(false)
        return
      }
      if (customCoverUrl.value) URL.revokeObjectURL(customCoverUrl.value)
      customCoverUrl.value = url
      customCoverImage.value = img
      coverSource.value = 'custom'
      resolve(true)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(false)
    }
    img.src = url
  })
}

/** 切回在线封面 */
export function useOnlineCover() {
  coverSource.value = 'online'
}

/** 释放自定义封面并回到在线封面 */
function resetCustomCover() {
  if (customCoverUrl.value) URL.revokeObjectURL(customCoverUrl.value)
  customCoverUrl.value = ''
  customCoverImage.value = null
  coverSource.value = 'online'
}

/** 清空封面（返回首页 / 换歌前） */
export function clearCover() {
  onlineCoverImage.value = null
  onlineCoverUrl.value = ''
  currentCoverUrl = ''
  pendingLoad = null
  resetCustomCover()
}

export function usePoster() {
  const { currentLyrics, translationLyrics, romaLyrics } = useLyrics()
  const { currentSong } = useAudioPlayer()
  const { selectedIndices } = useSelection()

  /** 选中歌词 → PosterLine[]（翻译/罗马音始终带上，是否绘制由 cfg 决定） */
  const selectedLines = computed<PosterLine[]>(() => {
    const trans = translationLyrics.value
    const roma = romaLyrics.value
    return selectedIndices.value.map((idx) => ({
      content: currentLyrics.value[idx]?.content ?? '',
      translation: trans[idx]?.content || undefined,
      roma: roma[idx]?.content || undefined
    }))
  })

  /** 渲染状态 */
  const renderState = computed<RenderState>(() => ({
    song: {
      title: currentSong.value?.title ?? '',
      artist: currentSong.value?.artist ?? '',
      album: currentSong.value?.album ?? '',
      coverUrl: currentSong.value?.cover ?? ''
    },
    lines: selectedLines.value,
    coverImage: coverImage.value
  }))

  /** 当前画布尺寸（模板 + 歌词决定，宽固定、高自适应） */
  const size = computed(() => measurePoster(renderState.value, config.value))

  /** 数据可用性（参数面板据此禁用无数据的开关） */
  const hasTranslation = computed(() =>
    translationLyrics.value.some((line) => !!line?.content)
  )
  const hasRoma = computed(() => romaLyrics.value.some((line) => !!line?.content))
  const selectedCount = computed(() => selectedIndices.value.length)

  /** 更新当前模板的参数（数值自动夹在 POSTER_LIMITS 范围内） */
  function updateConfig(patch: Partial<PosterConfig>) {
    const next: PosterConfig = { ...config.value, ...patch }
    next.fontSize = Math.round(
      clamp(next.fontSize, POSTER_LIMITS.fontSize.min, POSTER_LIMITS.fontSize.max)
    )
    next.lineHeight = clamp(
      Math.round(next.lineHeight * 100) / 100,
      POSTER_LIMITS.lineHeight.min,
      POSTER_LIMITS.lineHeight.max
    )
    next.lineGap = Math.round(
      clamp(next.lineGap, POSTER_LIMITS.lineGap.min, POSTER_LIMITS.lineGap.max)
    )
    next.coverRadius = Math.round(
      clamp(next.coverRadius, POSTER_LIMITS.coverRadius.min, POSTER_LIMITS.coverRadius.max)
    )
    next.cardRadius = Math.round(
      clamp(next.cardRadius, POSTER_LIMITS.cardRadius.min, POSTER_LIMITS.cardRadius.max)
    )
    next.backgroundDim =
      Math.round(clamp(next.backgroundDim, POSTER_LIMITS.backgroundDim.min, POSTER_LIMITS.backgroundDim.max) * 100) / 100
    next.backgroundBlur = Math.round(
      clamp(next.backgroundBlur, POSTER_LIMITS.backgroundBlur.min, POSTER_LIMITS.backgroundBlur.max)
    )
    next.templateId = activeId.value
    templateConfigs.value = { ...templateConfigs.value, [activeId.value]: next }
  }

  /**
   * 切换模板。
   * 每个模板各存一份参数：切走时原模板的设置留在它自己的槽位里，
   * 切回来原样恢复；这里**不做任何参数迁移**。
   */
  function setTemplate(id: TemplateId) {
    if (id === activeId.value) return
    activeId.value = id
  }

  /** 恢复默认：只重置当前模板，其它模板的设置保留 */
  function resetConfig() {
    const id = activeId.value
    templateConfigs.value = {
      ...templateConfigs.value,
      [id]: {
        ...defaultPosterConfig,
        templateId: id,
        textAlign: getTemplate(id).defaultAlign
      }
    }
  }

  return {
    config: readonly(config),
    activeTemplateId: readonly(activeId),
    coverImage: readonly(coverImage),
    coverSource: readonly(coverSource),
    coverPreviewUrl,
    selectedLines,
    renderState,
    size,
    hasTranslation,
    hasRoma,
    selectedCount,
    updateConfig,
    setTemplate,
    resetConfig,
    loadCover,
    loadCustomCover,
    useOnlineCover,
    clearCover
  }
}
