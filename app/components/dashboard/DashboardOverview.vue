<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import {
  errorMessageOf,
  formatBytes,
  formatPercent,
  formatUptime,
  isUnauthorized
} from '~/utils/dashboard'

const emit = defineEmits<{ (e: 'unauthorized'): void }>()

interface OverviewData {
  now: number
  runtime: {
    startedAt: number
    uptimeSeconds: number
    nodeVersion: string
    ttlMinutes: number
    maxConcurrency: number
    queue: { active: number; pending: number; max: number }
    cleanup: { at: number | null; time: string; count: number }
    storage: { dataBytes: number; rendersBytes: number; logsBytes: number; dbBytes: number }
  }
  posters: {
    total: number
    success: number
    failed: number
    uniqueSongs: number
    today: number
    todaySuccess: number
    todayFailed: number
    last7: Array<{ key: string; label: string; count: number }>
    templates: Array<{ id: string; name: string; count: number }>
    modes: Array<{ mode: string; label: string; count: number }>
    topSongs: Array<{ key: string; title: string; artist: string; cover: string; count: number; lastTime: string }>
    topArtists: Array<{ key: string; name: string; count: number }>
    recent: Array<{
      id: number
      time: string
      title: string
      artist: string
      cover: string
      templateName: string
      modeLabel: string
      success: boolean
    }>
  }
  files: {
    activeCount: number
    failedCount: number
    orphanCount: number
    expiringSoon: number
    rendersBytes: number
    byType: Array<{ kind: string; label: string; count: number; bytes: number }>
  }
  sources: Array<{ platform: string; label: string; requests: number; failures: number; rate: number }>
  recentErrors: Array<{ id: number; time: string; level: string; source: string; message: string }>
}

const loading = ref(true)
const error = ref('')
const data = ref<OverviewData | null>(null)

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    data.value = await $fetch<OverviewData>('/api/admin/overview')
  } catch (e) {
    if (isUnauthorized(e)) {
      emit('unauthorized')
      return
    }
    error.value = errorMessageOf(e, '加载概览失败')
  } finally {
    loading.value = false
  }
}

const total = computed(() => data.value?.posters.total || 0)
const successRate = computed(() => (total.value ? (data.value?.posters.success || 0) / total.value : 0))
const maxTrend = computed(() => Math.max(1, ...(data.value?.posters.last7 || []).map((d) => d.count)))
const maxTemplate = computed(() => Math.max(1, ...(data.value?.posters.templates || []).map((d) => d.count)))
const maxMode = computed(() => Math.max(1, ...(data.value?.posters.modes || []).map((d) => d.count)))

const levelLabel = (level: string) => (level === 'error' ? '错误' : level === 'warn' ? '警告' : '正常')
const levelClass = (level: string) => (level === 'error' ? 'fail' : level === 'warn' ? 'warn' : 'info')

onMounted(load)
</script>

<template>
  <div class="dash-content">
    <div class="dash-page-head">
      <div class="dash-page-title">概览</div>
      <button class="dash-btn sm" type="button" :disabled="loading" @click="load">
        <AppIcon name="reset" :size="14" :class="{ 'dash-spin': loading }" />
        刷新
      </button>
    </div>

    <div v-if="error" class="dash-error">{{ error }}</div>
    <div v-else-if="loading && !data" class="dash-panel dash-empty">加载中…</div>

    <template v-else-if="data">
      <div class="dash-cards">
        <div class="dash-card">
          <span class="dash-card-label">今日导出</span>
          <span class="dash-card-value">{{ data.posters.today }}</span>
          <span class="dash-card-sub">成功 {{ data.posters.todaySuccess }} · 失败 {{ data.posters.todayFailed }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">累计导出</span>
          <span class="dash-card-value">{{ data.posters.total }}</span>
          <span class="dash-card-sub">成功 {{ data.posters.success }} · 失败 {{ data.posters.failed }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">成功率</span>
          <span class="dash-card-value">{{ formatPercent(successRate) }}</span>
          <span class="dash-card-sub">涉及 {{ data.posters.uniqueSongs }} 首歌曲</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">文件</span>
          <span class="dash-card-value">{{ data.files.activeCount }}</span>
          <span class="dash-card-sub">即将过期 {{ data.files.expiringSoon }} · 失败 {{ data.files.failedCount }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">存储占用</span>
          <span class="dash-card-value">{{ formatBytes(data.runtime.storage.dataBytes) }}</span>
          <span class="dash-card-sub">渲染 {{ formatBytes(data.files.rendersBytes) }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">渲染队列</span>
          <span class="dash-card-value">{{ data.runtime.queue.active }}</span>
          <span class="dash-card-sub">等待 {{ data.runtime.queue.pending }} · 上限 {{ data.runtime.maxConcurrency }}</span>
        </div>
      </div>

      <section class="dash-panel">
        <div class="dash-panel-head">
          <span class="dash-panel-title">近 7 天导出</span>
          <span class="dash-tiny">共 {{ data.posters.last7.reduce((sum, d) => sum + d.count, 0) }} 次</span>
        </div>
        <div class="dash-trend">
          <div v-for="day in data.posters.last7" :key="day.key" class="dash-trend-col">
            <span class="dash-trend-num">{{ day.count }}</span>
            <div class="dash-trend-bar" :style="{ height: `${Math.max(2, (day.count / maxTrend) * 78)}%` }" />
            <span class="dash-trend-label">{{ day.label }}</span>
          </div>
        </div>
      </section>

      <div class="dash-grid-2">
        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">音源（24 小时）</span>
          </div>
          <div v-for="source in data.sources" :key="source.platform" class="dash-bar-row">
            <span class="dash-bar-label">{{ source.label }}</span>
            <div class="dash-bar-track">
              <div
                class="dash-bar-fill"
                :class="{ fail: source.rate > 0.3, warn: source.rate > 0.1 && source.rate <= 0.3 }"
                :style="{ width: `${Math.min(100, source.rate * 100)}%` }"
              />
            </div>
            <span class="dash-bar-value">{{ source.failures }}/{{ source.requests }} · {{ formatPercent(source.rate) }}</span>
          </div>
        </section>

        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">导出分布</span>
          </div>
          <div v-for="item in data.posters.templates" :key="`t-${item.id}`" class="dash-bar-row">
            <span class="dash-bar-label">{{ item.name }}</span>
            <div class="dash-bar-track">
              <div class="dash-bar-fill" :style="{ width: `${(item.count / maxTemplate) * 100}%` }" />
            </div>
            <span class="dash-bar-value">{{ item.count }} 次</span>
          </div>
          <div v-for="item in data.posters.modes" :key="`m-${item.mode}`" class="dash-bar-row">
            <span class="dash-bar-label">{{ item.label }}</span>
            <div class="dash-bar-track">
              <div class="dash-bar-fill" :style="{ width: `${(item.count / maxMode) * 100}%` }" />
            </div>
            <span class="dash-bar-value">{{ item.count }} 次</span>
          </div>
          <div v-if="!data.posters.templates.length && !data.posters.modes.length" class="dash-empty">暂无数据</div>
        </section>
      </div>

      <div class="dash-grid-2">
        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">热门歌曲</span>
          </div>
          <div class="dash-list">
            <div v-for="song in data.posters.topSongs" :key="song.key" class="dash-item">
              <img v-if="song.cover" class="dash-cover" :src="song.cover" alt="" referrerpolicy="no-referrer" />
              <div v-else class="dash-cover placeholder"><AppIcon name="music-note" :size="18" /></div>
              <div class="dash-truncate" style="flex: 1">
                <div class="dash-strong dash-truncate">{{ song.title || '未知歌曲' }}</div>
                <div class="dash-muted dash-truncate">{{ song.artist || '未知歌手' }}</div>
              </div>
              <span class="dash-badge primary">{{ song.count }} 次</span>
            </div>
            <div v-if="!data.posters.topSongs.length" class="dash-empty">暂无数据</div>
          </div>
        </section>

        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">热门歌手</span>
          </div>
          <div class="dash-list">
            <div v-for="artist in data.posters.topArtists" :key="artist.key" class="dash-item">
              <div class="dash-avatar placeholder">{{ (artist.name || '?').slice(0, 1) }}</div>
              <div class="dash-truncate dash-strong" style="flex: 1">{{ artist.name || '未知歌手' }}</div>
              <span class="dash-badge primary">{{ artist.count }} 次</span>
            </div>
            <div v-if="!data.posters.topArtists.length" class="dash-empty">暂无数据</div>
          </div>
        </section>
      </div>

      <div class="dash-grid-2">
        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">最近导出</span>
          </div>
          <div class="dash-list">
            <div v-for="poster in data.posters.recent" :key="poster.id" class="dash-item">
              <img v-if="poster.cover" class="dash-cover" :src="poster.cover" alt="" referrerpolicy="no-referrer" />
              <div v-else class="dash-cover placeholder"><AppIcon name="image" :size="18" /></div>
              <div class="dash-truncate" style="flex: 1">
                <div class="dash-strong dash-truncate">{{ poster.title || '未知歌曲' }}</div>
                <div class="dash-tiny dash-truncate">{{ poster.artist }} · {{ poster.time }}</div>
              </div>
              <div class="dash-row" style="gap: 6px">
                <span class="dash-badge info">{{ poster.templateName }} · {{ poster.modeLabel }}</span>
                <span class="dash-badge" :class="poster.success ? 'ok' : 'fail'">
                  {{ poster.success ? '成功' : '失败' }}
                </span>
              </div>
            </div>
            <div v-if="!data.posters.recent.length" class="dash-empty">暂无数据</div>
          </div>
        </section>

        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">最近异常</span>
          </div>
          <div class="dash-list">
            <div v-for="item in data.recentErrors" :key="item.id" class="dash-item dash-item-col">
              <div class="dash-row">
                <span class="dash-badge" :class="levelClass(item.level)">{{ levelLabel(item.level) }}</span>
                <span class="dash-muted">{{ item.source || '系统' }}</span>
                <span class="dash-spacer" />
                <span class="dash-tiny">{{ item.time }}</span>
              </div>
              <div class="dash-log-msg">{{ item.message }}</div>
            </div>
            <div v-if="!data.recentErrors.length" class="dash-empty">暂无异常</div>
          </div>
        </section>
      </div>

      <div class="dash-grid-2">
        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">渲染服务</span>
          </div>
          <dl class="dash-kv">
            <dt>运行时长</dt>
            <dd>{{ formatUptime(data.runtime.uptimeSeconds) }}</dd>
            <dt>Node 版本</dt>
            <dd>{{ data.runtime.nodeVersion }}</dd>
            <dt>文件有效期</dt>
            <dd>{{ data.runtime.ttlMinutes }} 分钟</dd>
            <dt>并发上限</dt>
            <dd>{{ data.runtime.maxConcurrency }}</dd>
            <dt>文件清理</dt>
            <dd>{{ data.runtime.cleanup.at ? data.runtime.cleanup.time : '尚未执行' }}</dd>
            <dt>上次清理</dt>
            <dd>{{ data.runtime.cleanup.count }} 个</dd>
          </dl>
        </section>

        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">存储</span>
          </div>
          <dl class="dash-kv">
            <dt>数据目录</dt>
            <dd>{{ formatBytes(data.runtime.storage.dataBytes) }}</dd>
            <dt>渲染文件</dt>
            <dd>{{ formatBytes(data.runtime.storage.rendersBytes) }}</dd>
            <dt>日志</dt>
            <dd>{{ formatBytes(data.runtime.storage.logsBytes) }}</dd>
            <dt>数据库</dt>
            <dd>{{ formatBytes(data.runtime.storage.dbBytes) }}</dd>
            <dt>失败任务</dt>
            <dd>{{ data.files.failedCount }}</dd>
            <dt>残留目录</dt>
            <dd>{{ data.files.orphanCount }}</dd>
          </dl>
          <div v-for="item in data.files.byType" :key="item.kind" class="dash-row">
            <span class="dash-muted" style="width: 56px">{{ item.label }}</span>
            <span class="dash-tiny" style="flex: 1">{{ item.count }} 个</span>
            <span class="dash-tiny">{{ formatBytes(item.bytes) }}</span>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
