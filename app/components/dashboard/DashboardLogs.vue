<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import { errorMessageOf, isUnauthorized } from '~/utils/dashboard'

const emit = defineEmits<{ (e: 'unauthorized'): void }>()

interface LogRecord {
  id: number
  createdAt: number
  time: string
  level: 'info' | 'warn' | 'error'
  category: string
  source: string
  message: string
  ip: string
  meta: Record<string, unknown> | null
}

interface LogsResponse {
  now: number
  items: LogRecord[]
  total: number
  page: number
  pageSize: number
  counts: Record<string, number>
}

const categoryOptions = [
  { value: 'all', label: '全部' },
  { value: 'frontend', label: '前台操作' },
  { value: 'admin', label: '后台操作' },
  { value: 'source', label: '音源' },
  { value: 'api', label: '接口' },
  { value: 'server', label: '服务' }
]
const levelOptions = [
  { value: 'all', label: '全部' },
  { value: 'info', label: '信息' },
  { value: 'warn', label: '警告' },
  { value: 'error', label: '错误' },
  { value: 'problem', label: '问题' }
]
const levelLabels: Record<string, string> = { info: '信息', warn: '警告', error: '错误' }
const categoryLabels: Record<string, string> = {
  frontend: '前台操作',
  admin: '后台操作',
  source: '音源',
  api: '接口',
  server: '服务'
}

const loading = ref(true)
const refreshing = ref(false)
const exporting = ref(false)
const clearing = ref(false)
const error = ref('')
const notice = ref('')
const items = ref<LogRecord[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(50)
const counts = ref<Record<string, number>>({})
const category = ref('all')
const level = ref('all')
const keyword = ref('')
const appliedKeyword = ref('')
const autoRefresh = ref(true)
const confirmClear = ref(false)

let timer: ReturnType<typeof setInterval> | null = null
let noticeTimer: ReturnType<typeof setTimeout> | null = null
let disposed = false

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const filterQuery = computed(() => {
  const params: Record<string, string> = {}
  if (category.value !== 'all') params.category = category.value
  if (level.value !== 'all') params.level = level.value
  if (appliedKeyword.value) params.q = appliedKeyword.value
  return params
})

const flash = (text: string) => {
  notice.value = text
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (notice.value = ''), 2200)
}

const load = async (quiet = false) => {
  if (!quiet) loading.value = true
  else refreshing.value = true
  try {
    const response = await $fetch<LogsResponse>('/api/admin/logs', {
      params: {
        ...filterQuery.value,
        page: page.value,
        pageSize: pageSize.value
      }
    })
    if (disposed) return
    items.value = response.items
    total.value = response.total
    page.value = response.page
    pageSize.value = response.pageSize
    counts.value = response.counts
    error.value = ''
  } catch (e) {
    if (disposed) return
    if (isUnauthorized(e)) {
      stopTimer()
      emit('unauthorized')
      return
    }
    // 自动刷新时不打断当前列表
    if (!quiet) error.value = errorMessageOf(e, '加载日志失败')
  } finally {
    if (!disposed) {
      loading.value = false
      refreshing.value = false
    }
  }
}

const reload = () => {
  page.value = 1
  void load()
}
const refreshNow = () => {
  void load(true)
}

const pickCategory = (value: string) => {
  if (category.value === value) return
  category.value = value
  reload()
}
const pickLevel = (value: string) => {
  if (level.value === value) return
  level.value = value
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

const stopTimer = () => {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}
const startTimer = () => {
  stopTimer()
  if (!autoRefresh.value) return
  timer = setInterval(() => {
    if (loading.value || clearing.value || exporting.value) return
    void load(true)
  }, 5000)
}

const exportLogs = async () => {
  if (exporting.value) return
  exporting.value = true
  error.value = ''
  try {
    const search = new URLSearchParams(filterQuery.value).toString()
    const response = await fetch(`/api/admin/logs/export${search ? `?${search}` : ''}`)
    if (response.status === 401) {
      stopTimer()
      emit('unauthorized')
      return
    }
    if (!response.ok) throw new Error(`导出失败（${response.status}）`)
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `lyricpost-logs-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    flash('已导出当前筛选的日志')
  } catch (e) {
    error.value = errorMessageOf(e, '导出日志失败')
  } finally {
    exporting.value = false
  }
}

const openClear = () => {
  confirmClear.value = true
}
const runClear = async () => {
  if (clearing.value) return
  clearing.value = true
  error.value = ''
  try {
    const result = await $fetch<{ ok: boolean; removed: number }>('/api/admin/logs/clear', { method: 'POST' })
    confirmClear.value = false
    flash(`已清空 ${result.removed} 条日志`)
    page.value = 1
    await load(true)
  } catch (e) {
    confirmClear.value = false
    if (isUnauthorized(e)) {
      stopTimer()
      emit('unauthorized')
      return
    }
    error.value = errorMessageOf(e, '清空日志失败')
  } finally {
    clearing.value = false
  }
}

const metaText = (meta: Record<string, unknown> | null) => {
  if (!meta) return ''
  try {
    return JSON.stringify(meta, null, 2)
  } catch {
    return ''
  }
}

watch(autoRefresh, () => {
  startTimer()
  if (autoRefresh.value) refreshNow()
})

onMounted(() => {
  void load()
  startTimer()
})

onUnmounted(() => {
  disposed = true
  stopTimer()
  if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<template>
  <div class="dash-content">
    <div class="dash-page-head">
      <div class="dash-page-title">日志</div>
      <div class="dash-row dash-wrap">
        <label class="dash-row" style="gap: 6px; font-size: 12px; color: var(--text-tertiary); cursor: pointer">
          <input v-model="autoRefresh" class="dash-check" type="checkbox" />
          自动刷新
        </label>
        <button class="dash-btn sm" type="button" :disabled="refreshing || loading" @click="refreshNow">
          <AppIcon name="reset" :size="14" :class="{ 'dash-spin': refreshing || loading }" />
          刷新
        </button>
        <button class="dash-btn sm" type="button" :disabled="exporting" @click="exportLogs">
          <AppIcon name="download" :size="14" />
          {{ exporting ? '导出中…' : '导出' }}
        </button>
        <button class="dash-btn sm danger" type="button" :disabled="!total" @click="openClear">
          <AppIcon name="trash" :size="14" />
          清空全部日志
        </button>
      </div>
    </div>

    <div v-if="error" class="dash-error">{{ error }}</div>
    <div v-if="notice" class="dash-panel" style="padding: 10px 14px; font-size: 13px">{{ notice }}</div>

    <section class="dash-panel">
      <div class="dash-row dash-wrap" style="justify-content: space-between">
        <div class="dash-chips">
          <button
            v-for="item in categoryOptions"
            :key="item.value"
            class="dash-chip"
            :class="{ active: category === item.value }"
            type="button"
            @click="pickCategory(item.value)"
          >
            {{ item.label }}
            <span style="margin-left: 4px; opacity: 0.65">{{ counts[item.value] ?? 0 }}</span>
          </button>
        </div>
        <div class="dash-row dash-wrap">
          <div class="dash-chips">
            <button
              v-for="item in levelOptions"
              :key="item.value"
              class="dash-chip"
              :class="{ active: level === item.value }"
              type="button"
              @click="pickLevel(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
          <input
            v-model="keyword"
            class="dash-input dash-search"
            type="search"
            placeholder="搜索内容 / 来源"
            aria-label="搜索日志内容或来源"
            @keyup.enter="applySearch"
          />
          <button class="dash-btn sm" type="button" @click="applySearch">
            <AppIcon name="search" :size="14" />
            搜索
          </button>
        </div>
      </div>

      <div class="dash-list">
        <div v-for="item in items" :key="item.id" class="dash-item dash-item-col">
          <div class="dash-row dash-wrap">
            <span class="dash-badge" :class="item.level === 'error' ? 'fail' : item.level === 'warn' ? 'warn' : 'info'">
              {{ levelLabels[item.level] || item.level }}
            </span>
            <span class="dash-badge primary">{{ categoryLabels[item.category] || item.category }}</span>
            <span v-if="item.source" class="dash-badge info dash-mono">{{ item.source }}</span>
            <span class="dash-spacer" />
            <span class="dash-tiny dash-mono">{{ item.time }}</span>
          </div>
          <div class="dash-log-msg">{{ item.message }}</div>
          <div class="dash-row dash-wrap">
            <span class="dash-tiny">来源 IP</span>
            <span class="dash-mono">{{ item.ip || '—' }}</span>
          </div>
          <details v-if="item.meta" class="dash-tiny">
            <summary style="cursor: pointer; user-select: none">详情</summary>
            <pre class="dash-pre" style="margin-top: 6px">{{ metaText(item.meta) }}</pre>
          </details>
        </div>
        <div v-if="!loading && !items.length" class="dash-empty">暂无日志</div>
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

    <Teleport to="body">
      <div v-if="confirmClear" class="dash-modal-mask" @click.self="confirmClear = false">
        <div class="dash-modal" role="dialog" aria-modal="true" aria-labelledby="logs-clear-title">
          <div id="logs-clear-title" class="dash-modal-title">清空全部日志？</div>
          <div class="dash-modal-text">当前日志共 {{ counts.all ?? total }} 条，清空后不可恢复。</div>
          <div class="dash-modal-actions">
            <button class="dash-btn" type="button" :disabled="clearing" @click="confirmClear = false">取消</button>
            <button class="dash-btn danger" type="button" :disabled="clearing" @click="runClear">
              {{ clearing ? '清空中…' : '确认清空' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
