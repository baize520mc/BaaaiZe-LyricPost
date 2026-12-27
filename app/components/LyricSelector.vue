<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useLyrics } from '~/composables/useLyrics'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { useSelection } from '~/composables/useSelection'
import { useLyricPlayer, toAmllLyricLines } from '~/composables/useLyricPlayer'

const { currentLyrics, translationLyrics, showTranslation } = useLyrics()
const { currentPosition, currentSong, isPlaying } = useAudioPlayer()
const { selectedIndices, toggle: toggleSelection } = useSelection()

const {
  isInitialized,
  initializeLyricPlayer,
  setLyrics,
  updateTime,
  setSelectedIndices,
  onLineClick,
  setBackgroundAlbum,
  setPlaying,
  relayout
} = useLyricPlayer()

const containerRef = ref<HTMLElement | null>(null)
const selectedCount = computed(() => selectedIndices.value.length)

// 歌词 + 翻译 → AMLL 歌词行
const buildAmllLines = () =>
  toAmllLyricLines(
    currentLyrics.value,
    showTranslation.value ? translationLyrics.value : undefined
  )

// 歌词/翻译变化 → 重建 AMLL 视图
watch([currentLyrics, translationLyrics, showTranslation, isInitialized], () => {
  if (!isInitialized.value) return
  const lines = buildAmllLines()
  if (lines.length > 0) setLyrics(lines)
})

// 播放进度 → 逐字高亮（不自动滚动，由 useLyricPlayer 冻结）
watch(currentPosition, (pos) => {
  if (isInitialized.value) updateTime(pos)
})

// 播放/暂停状态 → 驱动 AMLL 逐字卡拉OK高亮（resume 让 mask 动画随播放推进，
// pause 冻结）。这是逐字点亮而非整行一起亮的关键。不驱动滚动。
watch([isPlaying, isInitialized], ([playing, initialized]) => {
  if (initialized) setPlaying(playing)
})

// 选中态变化 → 行高亮。依赖 isInitialized：从渲染页切回时本组件会重新挂载、
// AMLL 播放器重建，selectedIndices 本身没变（watch 不会触发），必须等初始化完成后
// 主动同步一次，否则选中行高亮会一直缺失，直到用户再点一次歌词。
watch([selectedIndices, isInitialized], ([indices, initialized]) => {
  if (initialized) setSelectedIndices(indices)
})

// 封面变化 → AMLL 动态背景（依赖 isInitialized，确保背景初始化完成后再设封面）
// 音乐平台封面无 CORS 头，走本服务端图片代理，满足 AMLL setAlbum 的 crossOrigin=anonymous
watch(
  [() => currentSong.value?.cover, isInitialized],
  ([cover, initialized]) => {
    if (initialized) {
      const url = cover
        ? `/api/proxy/image?url=${encodeURIComponent(cover)}`
        : ''
      setBackgroundAlbum(url)
    }
  },
  { immediate: true }
)

// 动态背景始终流动（装饰性，与播放状态无关，不 pause）

onLineClick((lineIndex) => {
  toggleSelection(lineIndex)
})

onMounted(() => {
  if (containerRef.value) initializeLyricPlayer(containerRef.value)
})

// 窄屏 T/P 切换用 v-show（display:none）隐藏/显示本组件；AMLL 在 display:none 时布局尺寸
// 变为 0，恢复可见后不会自动重算（歌词消失）。用 ResizeObserver 检测 0→非 0 的可见性
// 变化，触发 relayout 重建歌词视图。
let resizeObserver: ResizeObserver | null = null
let wasHidden = false
onMounted(() => {
  if (!containerRef.value) return
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const visible = entry.contentRect.width > 0 && entry.contentRect.height > 0
      if (visible && wasHidden) {
        wasHidden = false
        if (isInitialized.value) relayout()
      } else if (!visible) {
        wasHidden = true
      }
    }
  })
  resizeObserver.observe(containerRef.value)
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div class="lyric-selector">
    <div ref="containerRef" class="amll-container"></div>
    <div v-if="!currentLyrics.length" class="lyric-empty">暂无歌词</div>
    <div v-if="selectedCount" class="selection-hint">已选 {{ selectedCount }} 行歌词</div>
  </div>
</template>

<style scoped>
.lyric-selector {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}
.amll-container {
  flex: 1;
  min-height: 0;
  position: relative;
}
.lyric-empty {
  padding: var(--spacing-2xl);
  text-align: center;
  color: var(--text-tertiary);
}
.selection-hint {
  padding: var(--spacing-sm);
  text-align: center;
  font-size: 13px;
  color: var(--text-tertiary);
  border-top: 1px solid var(--border-tertiary);
}
</style>

<style>
/* AMLL 覆盖（全局，因 AMLL DOM 由 JS 动态创建） */
.amll-container {
  --amll-lp-color: var(--text-primary);
  /* 悬浮态用半透明浅色，选中态保持实色，便于区分 */
  --amll-lp-hover-bg-color: var(--bg-primary-10);
  --amll-lp-font-size: 22px;
}
/* 歌词文本加粗 */
.amll-container .FmKaba_lyricMainLine span {
  font-weight: 600;
}
/* AMLL 动态背景 canvas：铺满容器，置于歌词之下 */
.amll-container .amll-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
  pointer-events: none;
}
/* 歌词层置于背景之上 */
.amll-container .amll-lyric-player {
  position: absolute;
  inset: 0;
  z-index: 1;
}
/* 选中行整行高亮（悬浮态由上面的半透明变量区分） */
.amll-lyric-player .lyric-line-selected {
  background-color: var(--bg-hover);
}
</style>
