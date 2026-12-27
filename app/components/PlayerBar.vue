<script setup lang="ts">
import { computed } from 'vue'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import AppIcon from './AppIcon.vue'

const {
  currentSong,
  audioIncomplete,
  isPlaying,
  currentPosition,
  duration,
  pause,
  resume,
  setPosition
} = useAudioPlayer()

const hasSong = computed(() => !!currentSong.value && !audioIncomplete.value)

const progress = computed(() => {
  if (!duration.value) return 0
  return Math.min(100, Math.max(0, (currentPosition.value / duration.value) * 100))
})

const togglePlay = () => {
  if (!hasSong.value) return
  if (isPlaying.value) pause()
  else resume()
}

const onSeek = (e: Event) => {
  const input = e.target as HTMLInputElement
  const pct = Number(input.value)
  if (duration.value) setPosition((pct / 100) * duration.value)
}

const fmt = (ms: number) => {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00'
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${m}:${sec.toString().padStart(2, '0')}`
}
</script>

<template>
  <div class="player-bar">
    <button
      class="play-btn"
      :disabled="!hasSong"
      :aria-label="isPlaying ? '暂停' : '播放'"
      @click="togglePlay"
    >
      <AppIcon :name="isPlaying ? 'pause' : 'play'" :size="20" />
    </button>

    <span class="time">{{ fmt(currentPosition) }}</span>

    <input
      class="progress"
      type="range"
      min="0"
      max="100"
      step="0.1"
      :value="progress"
      :disabled="!hasSong || !duration"
      aria-label="播放进度"
      @input="onSeek"
    />

    <span class="time">{{ fmt(duration) }}</span>
  </div>
</template>

<style scoped>
.player-bar {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  min-width: 0;
}

.play-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--bg-tertiary);
  color: var(--text-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.play-btn:hover:not(:disabled) {
  background: var(--bg-hover);
}
.play-btn:disabled {
  color: var(--text-disabled);
  cursor: default;
}

.time {
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.progress {
  flex: 1;
  min-width: 0;
  height: 4px;
  accent-color: var(--primary);
  cursor: pointer;
}
.progress:disabled {
  cursor: default;
  opacity: 0.4;
}
</style>
