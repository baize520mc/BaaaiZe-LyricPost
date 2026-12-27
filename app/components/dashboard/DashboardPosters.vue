<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import { errorMessageOf, formatPercent, isUnauthorized } from '~/utils/dashboard'

const emit = defineEmits<{ (e: 'unauthorized'): void }>()

interface PosterItem {
  id: number
  time: string
  title: string
  artist: string
  cover: string
  templateName: string
  mode: string
  modeLabel: string
  success: boolean
  error: string | null
  lineCount: number | null
  duration: number | null
}

interface PosterStats {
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
}

interface PosterResponse extends PosterStats {
  list: { items: PosterItem[]; total: number; page: number; pageSize: number }
}

const rangeOptions = [
  { value: 'all', label: '全部时间' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' }
]
const successOptions = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' }
]
const modeOptions = [
  { value: 'all', label: '全部' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'live', label: 'Live 图' }
]

const loading = ref(true)
const error = ref('')
const stats = ref<PosterStats | null>(null)
const list = ref<PosterItem[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)

const range = ref('all')
const success = ref('all')
const template = ref('all')
const mode = ref('all')
const keyword = ref('')
const appliedKeyword = ref('')

const maxTrend = computed(() => Math.max(1, ...(stats.value?.last7 || []).map((d) => d.count)))
const successRate = computed(() => (stats.value?.total ? stats.value.success / stats.value.total : 0))
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    const params: Record<string, string | number> = {
      range: range.value,
      success: success.value,
      template: template.value,
      mode: mode.value,
      page: page.value,
      pageSize: pageSize.value
    }
    if (appliedKeyword.value) params.q = appliedKeyword.value
    const response = await $fetch<PosterResponse>('/api/admin/posters', { params })
    stats.value = {
      total: response.total,
      success: response.success,
      failed: response.failed,
      uniqueSongs: response.uniqueSongs,
      today: response.today,
      todaySuccess: response.todaySuccess,
      todayFailed: response.todayFailed,
      last7: response.last7,
      templates: response.templates,
      modes: response.modes,
      topSongs: response.topSongs,
      topArtists: response.topArtists
    }
    list.value = response.list.items
    total.value = response.list.total
    page.value = response.list.page
    pageSize.value = response.list.pageSize
  } catch (e) {
    if (isUnauthorized(e)) {
      emit('unauthorized')
      return
    }
    error.value = errorMessageOf(e, '加载海报数据失败')
  } finally {
    loading.value = false
  }
}

const reload = () => {
  page.value = 1
  void load()
}

const pickRange = (value: string) => {
  if (range.value === value) return
  range.value = value
  reload()
}
const pickSuccess = (value: string) => {
  if (success.value === value) return
  success.value = value
  reload()
}
const pickTemplate = (value: string) => {
  if (template.value === value) return
  template.value = value
  reload()
}
const pickMode = (value: string) => {
  if (mode.value === value) return
  mode.value = value
  reload()
}
const applySearch = () => {
  appliedKeyword.value = keyword.value.trim()
  reload()
}
const goPage = (next: number) => {
  if (next < 1 || next > totalPages.value) return
  page.value = next
  void load()
}

const formatDuration = (seconds: number | null) => {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return ''
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

onMounted(load)
</script>

<template>
  <div class="dash-content">
    <div class="dash-page-head">
      <div class="dash-page-title">海报详情</div>
      <button class="dash-btn sm" type="button" :disabled="loading" @click="load">
        <AppIcon name="reset" :size="14" :class="{ 'dash-spin': loading }" />
        刷新
      </button>
    </div>

    <div v-if="error" class="dash-error">{{ error }}</div>

    <template v-if="stats">
      <div class="dash-cards">
        <div class="dash-card">
          <span class="dash-card-label">累计导出</span>
          <span class="dash-card-value">{{ stats.total }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">成功</span>
          <span class="dash-card-value">{{ stats.success }}</span>
          <span class="dash-card-sub">成功率 {{ formatPercent(successRate) }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">失败</span>
          <span class="dash-card-value">{{ stats.failed }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">今日</span>
          <span class="dash-card-value">{{ stats.today }}</span>
          <span class="dash-card-sub">成功 {{ stats.todaySuccess }} · 失败 {{ stats.todayFailed }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">涉及歌曲</span>
          <span class="dash-card-value">{{ stats.uniqueSongs }}</span>
        </div>
      </div>

      <div class="dash-grid-2">
        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">近 7 天导出</span>
          </div>
          <div class="dash-trend">
            <div v-for="day in stats.last7" :key="day.key" class="dash-trend-col">
              <span class="dash-trend-num">{{ day.count }}</span>
              <div class="dash-trend-bar" :style="{ height: `${Math.max(2, (day.count / maxTrend) * 78)}%` }" />
              <span class="dash-trend-label">{{ day.label }}</span>
            </div>
          </div>
        </section>

        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">热门歌曲</span>
          </div>
          <div class="dash-list">
            <div v-for="song in stats.topSongs.slice(0, 5)" :key="song.key" class="dash-item">
              <img v-if="song.cover" class="dash-cover" :src="song.cover" alt="" referrerpolicy="no-referrer" />
              <div v-else class="dash-cover placeholder"><AppIcon name="music-note" :size="18" /></div>
              <div class="dash-truncate" style="flex: 1">
                <div class="dash-strong dash-truncate">{{ song.title || '未知歌曲' }}</div>
                <div class="dash-muted dash-truncate">{{ song.artist || '未知歌手' }}</div>
              </div>
              <span class="dash-badge primary">{{ song.count }} 次</span>
            </div>
            <div v-if="!stats.topSongs.length" class="dash-empty">暂无数据</div>
          </div>
        </section>
      </div>

      <div class="dash-grid-2">
        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">按模板</span>
          </div>
          <div v-for="item in stats.templates" :key="item.id" class="dash-bar-row">
            <span class="dash-bar-label">{{ item.name }}</span>
            <div class="dash-bar-track">
              <div class="dash-bar-fill" :style="{ width: `${(item.count / Math.max(1, stats.templates[0]?.count || 1)) * 100}%` }" />
            </div>
            <span class="dash-bar-value">{{ item.count }} 次</span>
          </div>
          <div v-if="!stats.templates.length" class="dash-empty">暂无数据</div>
        </section>

        <section class="dash-panel">
          <div class="dash-panel-head">
            <span class="dash-panel-title">按导出类型</span>
          </div>
          <div v-for="item in stats.modes" :key="item.mode" class="dash-bar-row">
            <span class="dash-bar-label">{{ item.label }}</span>
            <div class="dash-bar-track">
              <div class="dash-bar-fill" :style="{ width: `${(item.count / Math.max(1, stats.modes[0]?.count || 1)) * 100}%` }" />
            </div>
            <span class="dash-bar-value">{{ item.count }} 次</span>
          </div>
          <div v-if="!stats.modes.length" class="dash-empty">暂无数据</div>
        </section>
      </div>
    </template>

    <section class="dash-panel">
      <div class="dash-panel-head">
        <span class="dash-panel-title">导出记录</span>
        <div class="dash-row dash-wrap">
          <div class="dash-chips">
            <button
              v-for="item in rangeOptions"
              :key="item.value"
              class="dash-chip"
              :class="{ active: range === item.value }"
              type="button"
              @click="pickRange(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
          <input
            v-model="keyword"
            class="dash-input dash-search"
            type="search"
            placeholder="搜索歌曲 / 歌手"
            aria-label="搜索歌曲或歌手"
            @keyup.enter="applySearch"
          />
          <button class="dash-btn sm" type="button" @click="applySearch">
            <AppIcon name="search" :size="14" />
            搜索
          </button>
        </div>
      </div>

      <div class="dash-chips">
        <button
          v-for="item in successOptions"
          :key="item.value"
          class="dash-chip"
          :class="{ active: success === item.value }"
          type="button"
          @click="pickSuccess(item.value)"
        >
          {{ item.label }}
        </button>
        <span class="dash-tiny" style="align-self: center; margin: 0 4px">模板</span>
        <button
          class="dash-chip"
          :class="{ active: template === 'all' }"
          type="button"
          @click="pickTemplate('all')"
        >
          全部
        </button>
        <button
          v-for="item in stats?.templates || []"
          :key="item.id"
          class="dash-chip"
          :class="{ active: template === item.id }"
          type="button"
          @click="pickTemplate(item.id)"
        >
          {{ item.name }}
        </button>
        <span class="dash-tiny" style="align-self: center; margin: 0 4px">类型</span>
        <button
          v-for="item in modeOptions"
          :key="item.value"
          class="dash-chip"
          :class="{ active: mode === item.value }"
          type="button"
          @click="pickMode(item.value)"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="dash-list">
        <div v-for="item in list" :key="item.id" class="dash-item">
          <img v-if="item.cover" class="dash-cover" :src="item.cover" alt="" referrerpolicy="no-referrer" />
          <div v-else class="dash-cover placeholder"><AppIcon name="image" :size="18" /></div>
          <div class="dash-truncate" style="flex: 1; min-width: 100px">
            <div class="dash-row" style="gap: 8px">
              <span class="dash-strong dash-truncate">{{ item.title || '未知歌曲' }}</span>
              <span class="dash-muted dash-truncate">{{ item.artist || '未知歌手' }}</span>
            </div>
            <div class="dash-row dash-wrap" style="gap: 6px; margin-top: 4px">
              <span class="dash-tiny">{{ item.time }}</span>
              <span class="dash-tiny">{{ item.templateName }} · {{ item.modeLabel }}</span>
              <span v-if="item.lineCount != null" class="dash-tiny">{{ item.lineCount }} 行</span>
              <span v-if="item.duration != null" class="dash-tiny">{{ formatDuration(item.duration) }}</span>
            </div>
            <div v-if="!item.success && item.error" class="dash-tiny dash-break" style="color: var(--color-error); margin-top: 4px">
              {{ item.error }}
            </div>
          </div>
          <span class="dash-badge" :class="item.success ? 'ok' : 'fail'">{{ item.success ? '成功' : '失败' }}</span>
        </div>
        <div v-if="!loading && !list.length" class="dash-empty">暂无记录</div>
        <div v-if="loading" class="dash-empty">加载中…</div>
      </div>

      <div v-if="total > 0" class="dash-pager">
        <button class="dash-btn sm" type="button" :disabled="page <= 1 || loading" @click="goPage(page - 1)">
          上一页
        </button>
        <span>第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 条</span>
        <button class="dash-btn sm" type="button" :disabled="page >= totalPages || loading" @click="goPage(page + 1)">
          下一页
        </button>
      </div>
    </section>
  </div>
</template>
