<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAppFlow } from '~/composables/useAppFlow'
import { useMusicSources, type UnifiedSong } from '~/composables/useMusicSources'
import { useAudioPlayer } from '~/composables/useAudioPlayer'
import { useMusicAuth, type MusicAuthPlatform } from '~/composables/useMusicAuth'
import AppIcon from './AppIcon.vue'
import LoginModal from './LoginModal.vue'

const { goLoading } = useAppFlow()
const { searchSongs } = useMusicSources()
const { playSong } = useAudioPlayer()
const { userFor } = useMusicAuth()

const keyword = ref('')
const platform = ref<'netease' | 'tencent' | 'migu'>('tencent')
const results = ref<UnifiedSong[]>([])
const searching = ref(false)
const error = ref('')
const loginOpen = ref(false)

const loginPlatform = computed<MusicAuthPlatform>(() => {
  if (platform.value === 'migu') return 'qq'
  return platform.value === 'netease' ? 'wy' : 'qq'
})
const authUser = computed(() => userFor(loginPlatform.value))

const openLogin = () => {
  loginOpen.value = true
}

const platformTabs = [
  { key: 'tencent', label: 'QQ' },
  { key: 'netease', label: '网易云' }
  // 酷狗（migu）音源已隐藏，代码保留
]

const doSearch = async () => {
  const kw = keyword.value.trim()
  if (!kw) return
  searching.value = true
  error.value = ''
  results.value = []
  try {
    results.value = await searchSongs(platform.value, kw, 30)
    if (!results.value.length) error.value = '未找到相关歌曲'
  } catch (e) {
    error.value = (e as Error)?.message || '搜索失败'
  } finally {
    searching.value = false
  }
}

const pickSong = (song: UnifiedSong) => {
  playSong({
    id: song.id,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration: song.duration,
    musicUrl: '',
    cover: song.cover,
    musicPlatform: song.musicPlatform,
    musicId: song.musicId,
    songmid: song.songmid,
    songId: song.songId
  })
  goLoading()
}
</script>

<template>
  <div class="home">
    <header class="title-area">
      <h1 class="app-title">BaaaiZe LyricPost</h1>
      <button class="login-btn" type="button" @click="openLogin">
        <template v-if="authUser">
          <img v-if="authUser.avatarUrl" class="login-avatar" :src="authUser.avatarUrl" alt="" referrerpolicy="no-referrer" />
          <span v-else class="login-avatar placeholder">{{ authUser.nickname.slice(0, 1) }}</span>
          <span class="login-name">{{ authUser.nickname }}</span>
        </template>
        <template v-else>
          <AppIcon name="log-in" :size="16" />
          <span>登录</span>
        </template>
      </button>
    </header>

    <LoginModal v-model:open="loginOpen" :initial-platform="loginPlatform" />

    <div class="platform-row" role="tablist">
      <button
        v-for="tab in platformTabs"
        :key="tab.key"
        class="platform-tab"
        :class="{ active: platform === tab.key }"
        role="tab"
        :aria-selected="platform === tab.key"
        @click="platform = tab.key"
      >
        {{ tab.label }}
      </button>
    </div>

    <div class="search-bar">
      <input
        v-model="keyword"
        class="search-input"
        type="text"
        placeholder="搜索歌曲"
        @keyup.enter="doSearch"
      />
      <button class="search-btn" :disabled="searching" @click="doSearch">
        <AppIcon name="search" :size="16" />
        <span>{{ searching ? '搜索中…' : '搜索' }}</span>
      </button>
    </div>

    <div v-if="error" class="error-text">{{ error }}</div>

    <ul class="result-list">
      <li v-for="song in results" :key="song.musicPlatform + ':' + song.musicId" class="song-item">
        <button class="song-card" @click="pickSong(song)">
          <img v-if="song.cover" class="song-cover" :src="song.cover" alt="" loading="lazy" />
          <div v-else class="song-cover placeholder" />
          <div class="song-meta">
            <div class="song-name">{{ song.title }}</div>
            <div class="song-sub">{{ song.artist }} · {{ song.album }}</div>
          </div>
        </button>
      </li>
    </ul>

    <div v-if="searching" class="loading-hint">加载中…</div>
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  padding: var(--spacing-lg);
  gap: var(--spacing-md);
  max-width: 720px;
  margin: 0 auto;
}

.title-area {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  padding-top: var(--spacing-xl);
}

.app-title {
  font-size: 28px;
  font-weight: 700;
  margin: 0;
}

.login-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 180px;
  padding: 7px 14px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 13px;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.login-btn:hover {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}
.login-avatar {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  border-radius: 50%;
  object-fit: cover;
  background: var(--bg-quaternary);
}
.login-avatar.placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-primary);
  font-size: 12px;
}
.login-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.platform-row {
  display: flex;
  gap: var(--spacing-sm);
}

.platform-tab {
  padding: 8px 16px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 14px;
  transition: background var(--transition-fast);
}
.platform-tab.active {
  background: var(--primary);
  color: #fff;
}

.search-bar {
  display: flex;
  gap: var(--spacing-sm);
}

.search-input {
  flex: 1;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  border: 1px solid var(--border-secondary);
  color: var(--text-primary);
  font-size: 15px;
  outline: none;
}
.search-input:focus {
  border-color: var(--primary-border);
}

.search-btn {
  padding: 0 20px;
  border-radius: var(--radius-md);
  background: var(--primary);
  color: #fff;
  font-size: 15px;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 6px;
}
.search-btn:disabled {
  opacity: 0.6;
}

.error-text {
  color: var(--color-error);
  font-size: 14px;
}

.result-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
}

.song-card {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  width: 100%;
  padding: var(--spacing-sm);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  transition: background var(--transition-fast);
  text-align: left;
}
.song-card:hover {
  background: var(--bg-tertiary);
}

.song-cover {
  width: 48px;
  height: 48px;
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
  color: var(--text-primary);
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

.loading-hint {
  text-align: center;
  color: var(--text-tertiary);
  font-size: 14px;
}
</style>
