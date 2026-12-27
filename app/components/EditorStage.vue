<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useAppFlow } from '~/composables/useAppFlow'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { useLyrics } from '~/composables/useLyrics'
import LyricSelector from './LyricSelector.vue'
import PosterCanvas from './PosterCanvas.vue'
import PlayerBar from './PlayerBar.vue'
import ParamPanel from './ParamPanel.vue'
import AppIcon from './AppIcon.vue'

const { goExport, goHome } = useAppFlow()
const { currentSong, isPlaying, playAudio, stop, audioIncomplete } = useAudioPlayer()
const { lyricVersions, activeVersionId, setLyricVersion } = useLyrics()

/** 歌词版本切换（多个来源时才有意义） */
const versionMenuOpen = ref(false)
const versionMenuEl = ref<HTMLElement | null>(null)
const activeVersionLabel = computed(
  () => lyricVersions.value.find((v) => v.id === activeVersionId.value)?.label || '歌词版本'
)
const pickVersion = (id: string) => {
  setLyricVersion(id)
  versionMenuOpen.value = false
}
const onDocumentDown = (e: MouseEvent) => {
  if (!versionMenuOpen.value) return
  if (versionMenuEl.value && !versionMenuEl.value.contains(e.target as Node)) {
    versionMenuOpen.value = false
  }
}

// T = 歌词选择，P = 海报预览
const activePane = ref<'lyric' | 'preview' | 'params'>('lyric')

// 响应式：宽屏（≥900px）左右分栏同时显示歌词与预览；窄屏单栏切换
const isWide = ref(false)
let mql: MediaQueryList | null = null
const updateWide = () => {
  isWide.value = window.matchMedia('(min-width: 900px)').matches
}
onMounted(() => {
  mql = window.matchMedia('(min-width: 900px)')
  isWide.value = mql.matches
  mql.addEventListener('change', updateWide)
  document.addEventListener('mousedown', onDocumentDown)

  // 编辑器界面就绪后再起播（加载页不再出声）；渐入由 useAudioPlayer 负责
  const url = currentSong.value?.playUrl
  if (url && !isPlaying.value && !audioIncomplete.value) {
    playAudio(url).catch(() => {
      /* 自动播放被拦截时静默失败，用户可手动点播放 */
    })
  }

})
onBeforeUnmount(() => {
  mql?.removeEventListener('change', updateWide)
  document.removeEventListener('mousedown', onDocumentDown)
})

// 返回首页：停止播放并清空歌曲
const onBack = () => {
  stop()
  goHome()
}
</script>

<template>
  <div class="editor" :class="{ 'is-narrow': !isWide }">
    <header class="song-bar">
      <button class="back-btn" aria-label="返回" @click="onBack">
        <AppIcon name="arrow-left" :size="22" />
      </button>
      <img v-if="currentSong?.cover" class="song-cover" :src="currentSong.cover" alt="" />
      <div v-else class="song-cover placeholder" />
      <div class="song-meta">
        <div class="song-name">{{ currentSong?.title }}</div>
        <div class="song-sub">{{ currentSong?.artist }} · {{ currentSong?.album }}</div>
      </div>
    </header>

    <main class="editor-main" :class="{ 'is-wide': isWide }">
      <!-- 第一大容器：宽屏左右分栏（歌词选择 | 海报预览），窄屏顶部 T/P 切换 + 单栏 -->
      <div class="workspace-card" :class="{ 'is-wide': isWide }">
        <!-- 窄屏：T/P 切换标签放在第一容器顶部（紧凑） -->
        <div v-if="!isWide" class="card-tabs">
          <button
            class="pane-btn"
            :class="{ active: activePane === 'lyric' }"
            @click="activePane = 'lyric'"
          >
            <AppIcon name="text" :size="14" />
            <span>歌词</span>
          </button>
          <button
            class="pane-btn"
            :class="{ active: activePane === 'preview' }"
            @click="activePane = 'preview'"
          >
            <AppIcon name="image" :size="14" />
            <span>预览</span>
          </button>
          <button
            class="pane-btn"
            :class="{ active: activePane === 'params' }"
            @click="activePane = 'params'"
          >
            <AppIcon name="sliders" :size="14" />
            <span>参数</span>
          </button>
        </div>

        <!-- 宽屏：两个小容器左右分栏 -->
        <template v-if="isWide">
          <section class="sub-panel lyric-panel">
            <div class="panel-label">歌词</div>
            <div class="panel-body"><LyricSelector /></div>
          </section>
          <section class="sub-panel preview-panel">
            <div class="panel-label">预览</div>
            <div class="panel-body"><PosterCanvas /></div>
          </section>
        </template>

        <!-- 窄屏：单栏切换，内容自然撑高，超高时整页滚动（不再叠层定位、不再锁一屏） -->
        <div v-else class="narrow-stack">
          <LyricSelector
            class="narrow-pane narrow-pane--lyrics"
            :class="{ 'narrow-hidden': activePane !== 'lyric' }"
          />
          <PosterCanvas
            class="narrow-pane narrow-pane--preview"
            :class="{ 'narrow-hidden': activePane !== 'preview' }"
          />
          <div class="narrow-pane" :class="{ 'narrow-hidden': activePane !== 'params' }">
            <ParamPanel />
          </div>
        </div>
      </div>

      <!-- 第二大容器：宽屏时模板与参数在首屏下方（滚动后出现） -->
      <div v-if="isWide" class="params-card">
        <ParamPanel />
      </div>
    </main>

    <footer class="editor-footer" :class="{ 'is-narrow': !isWide }">
      <PlayerBar class="footer-player" />

      <div class="footer-actions">
        <!-- 歌词版本切换：多个来源时可选 -->
        <div ref="versionMenuEl" class="version-menu">
          <button
            class="lyric-version-btn"
            :disabled="lyricVersions.length <= 1"
            :aria-expanded="versionMenuOpen"
            aria-label="歌词版本"
            @click="versionMenuOpen = !versionMenuOpen"
          >
            <span class="lv-value">{{ activeVersionLabel }}</span>
            <AppIcon name="chevron-down" :size="14" />
          </button>

          <ul v-if="versionMenuOpen" class="version-list" role="listbox" aria-label="歌词版本">
            <li v-for="version in lyricVersions" :key="version.id">
              <button
                class="version-item"
                :class="{ active: version.id === activeVersionId }"
                role="option"
                :aria-selected="version.id === activeVersionId"
                @click="pickVersion(version.id)"
              >
                <span class="version-label">{{ version.label }}</span>
                <span class="version-count">{{ version.lines.length }}</span>
              </button>
            </li>
          </ul>
        </div>
        <button class="export-btn" aria-label="渲染" @click="goExport">
          <AppIcon name="download" :size="18" />
          <span>渲染</span>
        </button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  /* 用 dvh 适配移动端地址栏伸缩；旧浏览器回退 100vh。overflow:hidden 保证只有 main 滚动，底栏永远贴在视口底部 */
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  overflow: hidden;
}

.song-bar {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  padding: var(--spacing-md) var(--spacing-lg);
  background: var(--bg-secondary);
  flex-shrink: 0;
}

.back-btn {
  color: var(--text-secondary);
  line-height: 1;
  padding: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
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

/* 窄屏：T/P 切换标签（第一容器顶部，紧凑减小黑边） */
.card-tabs {
  flex-shrink: 0;
  display: flex;
  gap: 4px;
  background: var(--bg-tertiary);
  border-radius: var(--radius-md);
  padding: 3px;
  align-self: center;
}
.pane-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 12px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.pane-btn.active {
  background: var(--primary);
  color: #fff;
}

.editor-main {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  padding: var(--spacing-md);
  /* 首屏只显示第一容器；模板与参数在下方，滚动后出现 */
  overflow-y: auto;
}

/* 第一容器：占满首屏高度，params-card 在下方滚动后出现 */
.workspace-card {
  flex: 0 0 auto;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  background: var(--bg-secondary);
  border-radius: var(--radius-lg);
  padding: var(--spacing-md);
  overflow: hidden;
}
.workspace-card.is-wide {
  flex-direction: row;
}
/* 窄屏：顶部只留极小 padding，减小大容器顶部黑边 */
.workspace-card:not(.is-wide) {
  padding-top: var(--spacing-xs);
}
.sub-panel {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-primary);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.panel-label {
  flex-shrink: 0;
  padding: var(--spacing-sm) var(--spacing-md);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-tertiary);
  border-bottom: 1px solid var(--border-tertiary);
}
.panel-body {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

/* 第二容器：模板与参数（滚动后出现） */
.params-card {
  flex-shrink: 0;
  background: var(--bg-secondary);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

/* 窄屏：两个 pane 重叠在同一区域，visibility 切换（保持尺寸，AMLL 歌词不重建） */
.pane-stack {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
}
.pane-stack .pane {
  position: absolute;
  inset: 0;
}
.pane-scroll {
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--bg-secondary);
}
.pane-hidden {
  visibility: hidden;
  pointer-events: none;
}

/* ---- 窄屏：不锁一屏高度；内容过长就让整页滚动 ---- */
.editor.is-narrow {
  display: block;
  height: auto;
  max-height: none;
  min-height: 100dvh;
  overflow: visible;
}
.editor.is-narrow .editor-main {
  display: block;
  overflow: visible;
}
.editor.is-narrow .workspace-card {
  display: block;
  height: auto;
  overflow: visible;
}
.editor.is-narrow .narrow-stack {
  display: block;
  overflow: visible;
}
/* 窄屏走块级流后 align-self 失效，用自动外边距重新居中 */
.editor.is-narrow .card-tabs {
  margin: 0 auto;
  width: fit-content;
}
.editor.is-narrow .narrow-pane {
  display: block;
  height: auto;
  overflow: visible;
}
/* AMLL 需要一块有界的高度做虚拟滚动；其余 pane 由内容撑开 */
.editor.is-narrow .narrow-pane--lyrics {
  display: flex;
  flex-direction: column;
  height: min(72dvh, 620px);
  min-height: 340px;
}
.editor.is-narrow .narrow-pane--preview {
  display: flex;
  flex-direction: column;
}
/* 放在最后：display:none 必须盖过上面各 pane 的 display */
.editor.is-narrow .narrow-hidden {
  display: none;
}
/* 底栏留在文档末尾：页面滚动时自然出现在最下方，不再遮挡内容 */
.editor-footer.is-narrow {
  position: static;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border-tertiary);
}

.editor-footer {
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
.footer-actions {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  flex-shrink: 0;
}
.version-menu {
  position: relative;
  flex-shrink: 0;
}
.lyric-version-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 13px;
  flex-shrink: 0;
  max-width: 168px;
}
.lyric-version-btn:hover:not(:disabled) {
  background: var(--bg-hover);
}
.lyric-version-btn:disabled {
  color: var(--text-disabled);
  cursor: default;
}
.lv-value {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.version-list {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  min-width: 176px;
  margin: 0;
  padding: 4px;
  list-style: none;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-secondary);
  border-radius: var(--radius-md);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  z-index: 20;
}
.version-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 13px;
  text-align: left;
}
.version-item:hover {
  background: var(--bg-hover);
}
.version-item.active {
  color: var(--text-primary);
  background: var(--bg-quaternary);
}
.version-count {
  color: var(--text-quaternary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.export-btn {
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

/* 窄屏：底栏拆两行 —— 第一行播放控制（播放键 + 进度 + 时间），第二行歌词版本 + 导出。用 isWide 驱动的 class（而非 CSS 媒体查询），保证与 T/P 切换的断点完全一致 */
.editor-footer.is-narrow {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  padding: 10px var(--spacing-md);
  padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
}
.editor-footer.is-narrow .footer-player {
  width: 100%;
}
.editor-footer.is-narrow .footer-actions {
  width: 100%;
  justify-content: space-between;
}
.editor-footer.is-narrow .version-menu {
  flex: 1 1 auto;
  min-width: 0;
}
.editor-footer.is-narrow .lyric-version-btn {
  width: 100%;
  justify-content: center;
  max-width: none;
}
.editor-footer.is-narrow .export-btn {
  padding: 10px 22px;
  font-size: 14px;
}
</style>
