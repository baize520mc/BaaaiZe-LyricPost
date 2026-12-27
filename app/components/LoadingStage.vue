<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useAppFlow } from '~/composables/useAppFlow'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { useMusicSources } from '~/composables/useMusicSources'
import { useLyrics } from '~/composables/useLyrics'
import { isPreviewClipDuration, normalizeDurationSeconds, probeAudioDuration } from '~/utils/audioProbe'
import { logEvent } from '~/utils/eventLog'

const { goEditor, goHome } = useAppFlow()
const { currentSong, stop, setAudioIncomplete } = useAudioPlayer()
const { getSongUrl, getLyrics } = useMusicSources()
const { fetchLyrics } = useLyrics()

const progressLabel = ref('正在获取歌词…')
const error = ref('')
/** 音频问题：missing 未获取到可播放文件；preview 仅获取到试听片段 */
const warning = ref<'missing' | 'preview' | null>(null)

const load = async () => {
  const song = currentSong.value
  if (!song) {
    error.value = '未选择歌曲'
    return
  }

  // 1. 取播放链，并检测音频文件是否能播放、是否为试听片段
  let audioProblem: 'missing' | 'preview' | null = null
  try {
    progressLabel.value = '正在解析播放链接…'
    const urlResult = await getSongUrl({
      id: song.id,
      title: song.title,
      artist: song.artist,
      cover: song.cover,
      album: song.album,
      albumId: '',
      duration: song.duration,
      musicPlatform: song.musicPlatform,
      musicId: song.musicId,
      songmid: song.songmid,
      songId: song.songId,
      hasUrl: false
    })
    const url = urlResult.success && urlResult.url ? urlResult.url : ''
    if (!url) {
      audioProblem = 'missing'
      logEvent({ category: 'source', level: 'error', source: '播放链接', message: `未获取到播放文件：${song.title} - ${song.artist}` })
    } else {
      song.musicUrl = url
      song.playUrl = url
      progressLabel.value = '正在检测音频文件…'
      const actualSeconds = await probeAudioDuration(url)
      const expectedSeconds = normalizeDurationSeconds(song.duration)
      if (actualSeconds <= 0) {
        audioProblem = 'missing'
        logEvent({ category: 'source', level: 'error', source: '音频检测', message: `音频文件不可播放：${song.title} - ${song.artist}` })
      } else if (isPreviewClipDuration(actualSeconds, expectedSeconds)) {
        audioProblem = 'preview'
        logEvent({
          category: 'source',
          level: 'warn',
          source: '音频检测',
          message: `仅获取到试听片段：${song.title} - ${song.artist}`,
          meta: { actualSeconds, expectedSeconds }
        })
      }
    }
  } catch (e) {
    console.warn('[LoadingStage] 音频文件检测失败，仅做歌词海报:', e)
    audioProblem = 'missing'
    logEvent({ category: 'source', level: 'error', source: '音频检测', message: `音频处理失败：${song.title} - ${song.artist}（${(e as Error)?.message || '未知错误'}）` })
  }

  // 2. 获取歌词
  progressLabel.value = '正在获取歌词…'
  const ok = await fetchLyrics({
    id: song.id,
    title: song.title,
    artist: song.artist,
    cover: song.cover,
    album: song.album,
    albumId: '',
    duration: song.duration,
    musicPlatform: song.musicPlatform,
    musicId: song.musicId,
    songmid: song.songmid,
    songId: song.songId,
    hasUrl: false
  })

  if (!ok) {
    error.value = '歌词获取失败，请重试或换一首歌'
    logEvent({ category: 'source', level: 'error', source: '歌词获取', message: `歌词获取失败：${song.title} - ${song.artist}` })
    return
  }

  // 3. 音频异常：加载最后阶段询问用户是否继续；否则直接进编辑器
  if (audioProblem) {
    warning.value = audioProblem
    return
  }

  // 4. 进编辑器；音频由编辑器挂载后再起播（避免在加载页就出声）
  goEditor()
}

const continueToEditor = () => {
  if (currentSong.value) {
    logEvent({ level: 'warn', source: '加载页', message: `音频不完整，继续进入编辑：${currentSong.value.title}（${warning.value === 'preview' ? '试听片段' : '无音频'}）` })
  }
  warning.value = null
  setAudioIncomplete(true)
  goEditor()
}

const backToSearch = () => {
  if (currentSong.value) {
    logEvent({ source: '加载页', message: `音频不完整，返回搜索页：${currentSong.value.title}` })
  }
  warning.value = null
  stop()
  goHome()
}

onMounted(load)
</script>

<template>
  <div class="loading-stage">
    <div v-if="currentSong" class="song-panel">
      <img v-if="currentSong.cover" class="song-cover" :src="currentSong.cover" alt="" />
      <div v-else class="song-cover placeholder" />
      <div class="song-meta">
        <div class="song-name">{{ currentSong.title }}</div>
        <div class="song-sub">{{ currentSong.artist }}</div>
      </div>
    </div>

    <div v-if="error" class="error-text">{{ error }}</div>
    <div v-else-if="!warning" class="progress-area">
      <div class="progress-bar">
        <div class="progress-fill" />
      </div>
      <div class="progress-label">{{ progressLabel }}</div>
    </div>

    <Teleport to="body">
      <div
        v-if="warning"
        class="modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="audio-warning-title"
      >
        <div class="dialog">
          <div id="audio-warning-title" class="dialog-title">没有获取到完整音频文件</div>
          <div class="dialog-text">合成视频选项不可用</div>
          <div class="dialog-hint">可以通过登录提高播放稳定性</div>
          <div class="dialog-actions">
            <button class="dialog-btn" type="button" @click="backToSearch">返回搜索页</button>
            <button class="dialog-btn primary" type="button" @click="continueToEditor">
              继续进入编辑
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.loading-stage {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-lg);
  padding: var(--spacing-lg);
  max-width: 720px;
  margin: 0 auto;
  min-height: 100vh;
  justify-content: center;
}

.song-panel {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  padding: var(--spacing-md);
  border-radius: var(--radius-lg);
  background: var(--bg-secondary);
}

.song-cover {
  width: 64px;
  height: 64px;
  border-radius: var(--radius-md);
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
  font-size: 18px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.song-sub {
  font-size: 14px;
  color: var(--text-tertiary);
}

.progress-area {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
}
.progress-bar {
  height: 4px;
  border-radius: 2px;
  background: var(--bg-tertiary);
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  width: 40%;
  background: var(--primary);
  border-radius: 2px;
  animation: loading 1.2s ease-in-out infinite;
}
@keyframes loading {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(350%); }
}

.progress-label {
  font-size: 14px;
  color: var(--text-tertiary);
  text-align: center;
}
.error-text {
  color: var(--color-error);
  font-size: 15px;
  text-align: center;
}

.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--overlay-60);
  backdrop-filter: blur(4px);
}
.dialog {
  width: 100%;
  max-width: 340px;
  padding: var(--spacing-lg);
  border-radius: var(--radius-xl);
  border: 1px solid var(--border-secondary);
  background: var(--bg-secondary);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
}
.dialog-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  text-align: center;
}
.dialog-text {
  margin-top: var(--spacing-sm);
  font-size: 14px;
  color: var(--text-secondary);
  text-align: center;
}
.dialog-hint {
  margin-top: var(--spacing-xs);
  font-size: 12px;
  color: var(--text-tertiary);
  text-align: center;
}
.dialog-actions {
  display: flex;
  gap: var(--spacing-sm);
  margin-top: var(--spacing-lg);
}
.dialog-btn {
  flex: 1;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 14px;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.dialog-btn:hover {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}
.dialog-btn.primary {
  background: var(--primary);
  color: #fff;
}
.dialog-btn.primary:hover {
  background: var(--primary-hover);
  color: #fff;
}
</style>
