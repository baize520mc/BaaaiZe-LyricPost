<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, nextTick, computed } from 'vue'
import { usePoster } from '~/composables/usePoster'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { drawFrame, measurePoster } from '~/utils/render/drawFrame'
import { ensureFonts } from '~/utils/render/fonts'
import type { KaraokeState, PosterConfig, PosterLine, RenderState } from '~/utils/render/types'

/**
 * 默认使用编辑页的共享状态（usePoster）。
 * 渲染页做视频预览时会传入单句歌词 + 卡拉 OK 进度覆盖，复用同一套绘制。
 */
const props = defineProps<{
  lines?: PosterLine[]
  karaoke?: KaraokeState | null
  config?: PosterConfig
}>()

const { config, size, renderState, selectedLines, loadCover } = usePoster()
const { currentSong } = useAudioPlayer()

const activeConfig = computed<PosterConfig>(() => props.config ?? config.value)

const activeState = computed<RenderState>(() => {
  if (!props.lines) return renderState.value
  return { ...renderState.value, lines: props.lines, karaoke: props.karaoke ?? undefined }
})
const activeSize = computed(() =>
  props.lines ? measurePoster(activeState.value, activeConfig.value) : size.value
)

const canvasRef = ref<HTMLCanvasElement | null>(null)
const wrapRef = ref<HTMLDivElement | null>(null)

// 容器可用尺寸（用于海报自动缩放 fit）
const containerSize = ref({ w: 0, h: 0 })

// 已加载字重（避免重复加载）
let loadedWeight = 0

// 绘制：把 measure 出来的画布等比缩放塞进容器（完整可见，不滚动）
const render = () => {
  const canvas = canvasRef.value
  if (!canvas) return
  const dpr = window.devicePixelRatio || 1
  const { width, height } = activeSize.value
  const availW = containerSize.value.w
  const availH = containerSize.value.h

  let scale = 1
  if (availW > 0 && availH > 0) {
    scale = Math.min(availW / width, availH / height)
  }
  const displayW = Math.max(1, Math.round(width * scale))
  const displayH = Math.max(1, Math.round(height * scale))

  canvas.width = Math.round(displayW * dpr)
  canvas.height = Math.round(displayH * dpr)
  canvas.style.width = `${displayW}px`
  canvas.style.height = `${displayH}px`
  canvas.style.borderRadius = `${Math.round(activeConfig.value.cardRadius * scale)}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  // 空态（未选歌词）由模板自己画提示，这里不再特判
  drawFrame(ctx, activeState.value, activeConfig.value)
}

// 字体加载后重绘（确保 Canvas 用苹方而非系统回退）
const syncFonts = async () => {
  const weight = activeConfig.value.fontWeight
  if (weight === loadedWeight) return
  loadedWeight = weight
  await ensureFonts([weight, 400, 600])
  render()
}

watch([activeState, activeConfig], render, { deep: true })
watch(() => activeConfig.value.fontWeight, syncFonts)
watch(
  () => currentSong.value?.cover,
  (url) => {
    void loadCover(url || '').then(render)
  },
  { immediate: true }
)

// 监听容器尺寸变化，重新 fit 缩放
let resizeObserver: ResizeObserver | null = null
const observeContainer = () => {
  if (typeof ResizeObserver === 'undefined' || !wrapRef.value) return
  resizeObserver = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect
    if (!rect) return
    containerSize.value = { w: rect.width, h: rect.height }
    render()
  })
  resizeObserver.observe(wrapRef.value)
}

const measureContainer = () => {
  if (!wrapRef.value) return
  const rect = wrapRef.value.getBoundingClientRect()
  containerSize.value = { w: rect.width, h: rect.height }
}

onMounted(async () => {
  measureContainer()
  observeContainer()
  render()
  await nextTick()
  // 首次挂载时容器可能尚未完成布局，再量一次
  measureContainer()
  render()
  void syncFonts()
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

defineExpose({
  render,
  canvas: canvasRef,
  selectedCount: () => selectedLines.value.length
})
</script>

<template>
  <div ref="wrapRef" class="poster-canvas-wrap">
    <canvas ref="canvasRef" class="poster-canvas" />
  </div>
</template>

<style scoped>
.poster-canvas-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  padding: var(--spacing-lg);
}
.poster-canvas {
  /* 显示尺寸与圆角由 JS 按容器 fit 缩放设置 */
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
}
</style>
