<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import {
  copyText,
  errorMessageOf,
  formatBytes,
  formatRemaining,
  isUnauthorized
} from '~/utils/dashboard'

const emit = defineEmits<{ (e: 'unauthorized'): void }>()

interface FileEntry {
  kind: string
  label: string
  size: number
  url: string
}

interface FileItem {
  id: string
  code: string
  status: string
  state: 'active' | 'failed'
  progress: number
  error: string | null
  templateName: string
  lineText: string
  createdAt: number
  createdTime: string
  expiresAt: number
  expiresTime: string
  remainingMs: number
  files: FileEntry[]
  totalBytes: number
}

interface FilesStats {
  activeCount: number
  failedCount: number
  orphanCount: number
  expiringSoon: number
  rendersBytes: number
  orphanBytes: number
  byType: Array<{ kind: string; label: string; count: number; bytes: number }>
  storage: { dataBytes: number; rendersBytes: number; logsBytes: number; dbBytes: number }
}

interface FilesResponse {
  now: number
  stats: FilesStats
  list: { items: FileItem[]; total: number; page: number; pageSize: number }
}

const stateOptions = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '活跃' },
  { value: 'failed', label: '失败' }
]
const sortOptions = [
  { value: 'newest', label: '最新' },
  { value: 'oldest', label: '最早' },
  { value: 'expiring', label: '即将过期' }
]
const statusLabels: Record<string, string> = {
  queued: '排队中',
  encoding: '渲染中',
  packing: '封装中',
  done: '已完成',
  failed: '失败'
}

const loading = ref(true)
const acting = ref(false)
const error = ref('')
const stats = ref<FilesStats | null>(null)
const list = ref<FileItem[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const state = ref('all')
const sort = ref('newest')
const keyword = ref('')
const appliedKeyword = ref('')
const selected = ref<string[]>([])
const loadedAt = ref(Date.now())
const tick = ref(Date.now())
const confirmAction = ref<'expire' | 'delete' | null>(null)
const notice = ref('')

let timer: ReturnType<typeof setInterval> | null = null
let noticeTimer: ReturnType<typeof setTimeout> | null = null

const origin = typeof window !== 'undefined' ? window.location.origin : ''
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const allSelected = computed(
  () => list.value.length > 0 && list.value.every((item) => selected.value.includes(item.id))
)

const flash = (text: string) => {
  notice.value = text
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (notice.value = ''), 2000)
}

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    const params: Record<string, string | number> = {
      state: state.value,
      sort: sort.value,
      page: page.value,
      pageSize: pageSize.value
    }
    if (appliedKeyword.value) params.q = appliedKeyword.value
    const response = await $fetch<FilesResponse>('/api/admin/files', { params })
    stats.value = response.stats
    list.value = response.list.items
    total.value = response.list.total
    page.value = response.list.page
    pageSize.value = response.list.pageSize
    loadedAt.value = Date.now()
    tick.value = Date.now()
    const ids = new Set(response.list.items.map((item) => item.id))
    selected.value = selected.value.filter((id) => ids.has(id))
  } catch (e) {
    if (isUnauthorized(e)) {
      emit('unauthorized')
      return
    }
    error.value = errorMessageOf(e, '加载文件数据失败')
  } finally {
    loading.value = false
  }
}

const reload = () => {
  page.value = 1
  void load()
}

const pickState = (value: string) => {
  if (state.value === value) return
  state.value = value
  reload()
}
const pickSort = (value: string) => {
  if (sort.value === value) return
  sort.value = value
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

const toggleItem = (id: string) => {
  if (selected.value.includes(id)) selected.value = selected.value.filter((item) => item !== id)
  else selected.value = [...selected.value, id]
}
const toggleAll = () => {
  if (allSelected.value) selected.value = []
  else selected.value = list.value.map((item) => item.id)
}

const askAction = (action: 'expire' | 'delete') => {
  if (!selected.value.length) return
  confirmAction.value = action
}

const runAction = async () => {
  const action = confirmAction.value
  if (!action || !selected.value.length || acting.value) return
  acting.value = true
  error.value = ''
  try {
    const result = await $fetch<{ ok: boolean; removed: number }>(`/api/admin/files/${action}`, {
      method: 'POST',
      body: { ids: [...selected.value] }
    })
    confirmAction.value = null
    selected.value = []
    flash(action === 'expire' ? `已过期 ${result.removed} 个文件` : `已删除 ${result.removed} 个文件`)
    await load()
  } catch (e) {
    if (isUnauthorized(e)) {
      emit('unauthorized')
      return
    }
    confirmAction.value = null
    error.value = errorMessageOf(e, '操作失败')
  } finally {
    acting.value = false
  }
}

const remainingOf = (item: FileItem) => {
  const elapsed = tick.value - loadedAt.value
  return Math.max(0, item.remainingMs - elapsed)
}

const copyCode = async (code: string) => {
  const ok = await copyText(code)
  flash(ok ? `已复制 ${code}` : '复制失败，请手动选择复制')
}
const copyLink = async (url: string) => {
  const ok = await copyText(`${origin}${url}`)
  flash(ok ? '已复制链接' : '复制失败，请手动选择复制')
}

onMounted(() => {
  void load()
  timer = setInterval(() => (tick.value = Date.now()), 1000)
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
  if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<template>
  <div class="dash-content">
    <div class="dash-page-head">
      <div class="dash-page-title">文件</div>
      <button class="dash-btn sm" type="button" :disabled="loading" @click="load">
        <AppIcon name="reset" :size="14" :class="{ 'dash-spin': loading }" />
        刷新
      </button>
    </div>

    <div v-if="error" class="dash-error">{{ error }}</div>
    <div v-if="notice" class="dash-panel" style="padding: 10px 14px; font-size: 13px">{{ notice }}</div>

    <template v-if="stats">
      <div class="dash-cards">
        <div class="dash-card">
          <span class="dash-card-label">活跃文件</span>
          <span class="dash-card-value">{{ stats.activeCount }}</span>
          <span class="dash-card-sub">即将过期 {{ stats.expiringSoon }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">失败任务</span>
          <span class="dash-card-value">{{ stats.failedCount }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">残留目录</span>
          <span class="dash-card-value">{{ stats.orphanCount }}</span>
          <span class="dash-card-sub">{{ formatBytes(stats.orphanBytes) }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">渲染文件</span>
          <span class="dash-card-value">{{ formatBytes(stats.rendersBytes) }}</span>
        </div>
        <div class="dash-card">
          <span class="dash-card-label">数据目录</span>
          <span class="dash-card-value">{{ formatBytes(stats.storage.dataBytes) }}</span>
        </div>
      </div>

      <section class="dash-panel">
        <div class="dash-panel-head">
          <span class="dash-panel-title">文件类型</span>
        </div>
        <div class="dash-row dash-wrap" style="gap: 8px">
          <span v-for="item in stats.byType" :key="item.kind" class="dash-file-chip">
            {{ item.label }} · {{ item.count }} · {{ formatBytes(item.bytes) }}
          </span>
          <span class="dash-file-chip">日志 · {{ formatBytes(stats.storage.logsBytes) }}</span>
          <span class="dash-file-chip">数据库 · {{ formatBytes(stats.storage.dbBytes) }}</span>
        </div>
      </section>
    </template>

    <section class="dash-panel">
      <div class="dash-panel-head">
        <span class="dash-panel-title">文件列表</span>
        <div class="dash-row dash-wrap">
          <div class="dash-chips">
            <button
              v-for="item in stateOptions"
              :key="item.value"
              class="dash-chip"
              :class="{ active: state === item.value }"
              type="button"
              @click="pickState(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
          <div class="dash-chips">
            <button
              v-for="item in sortOptions"
              :key="item.value"
              class="dash-chip"
              :class="{ active: sort === item.value }"
              type="button"
              @click="pickSort(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
          <input
            v-model="keyword"
            class="dash-input dash-search"
            type="search"
            placeholder="搜索短码 / 歌词"
            aria-label="搜索短码或歌词"
            @keyup.enter="applySearch"
          />
          <button class="dash-btn sm" type="button" @click="applySearch">
            <AppIcon name="search" :size="14" />
            搜索
          </button>
        </div>
      </div>

      <div v-if="selected.length" class="dash-row dash-wrap">
        <span class="dash-muted">已选 {{ selected.length }} 项</span>
        <span class="dash-spacer" />
        <button class="dash-btn sm" type="button" :disabled="acting" @click="askAction('expire')">
          <AppIcon name="clock" :size="14" />
          过期选中
        </button>
        <button class="dash-btn sm danger" type="button" :disabled="acting" @click="askAction('delete')">
          <AppIcon name="trash" :size="14" />
          删除选中
        </button>
      </div>

      <div v-if="list.length" class="dash-row">
        <input
          class="dash-check"
          type="checkbox"
          :checked="allSelected"
          aria-label="全选当前页"
          @change="toggleAll"
        />
        <span class="dash-tiny">全选当前页</span>
      </div>

      <div class="dash-list">
        <div v-for="item in list" :key="item.id" class="dash-item dash-item-col">
          <div class="dash-row dash-wrap">
            <input
              class="dash-check"
              type="checkbox"
              :checked="selected.includes(item.id)"
              :aria-label="`选择 ${item.code}`"
              @change="toggleItem(item.id)"
            />
            <span class="dash-code">{{ item.code }}</span>
            <button class="dash-btn sm" type="button" @click="copyCode(item.code)">
              <AppIcon name="copy" :size="13" />
              复制码
            </button>
            <span class="dash-badge" :class="item.state === 'failed' ? 'fail' : 'ok'">
              {{ statusLabels[item.status] || item.status }}
            </span>
            <span v-if="item.templateName" class="dash-badge info">{{ item.templateName }}</span>
            <span class="dash-spacer" />
            <span class="dash-tiny">剩余 {{ formatRemaining(remainingOf(item)) }}</span>
          </div>

          <div v-if="item.lineText" class="dash-log-msg dash-truncate">{{ item.lineText }}</div>
          <div v-if="item.error" class="dash-tiny dash-break" style="color: var(--color-error)">{{ item.error }}</div>

          <div class="dash-row dash-wrap">
            <span class="dash-tiny">创建 {{ item.createdTime }}</span>
            <span class="dash-tiny">过期 {{ item.expiresTime }}</span>
            <span class="dash-tiny">{{ formatBytes(item.totalBytes) }}</span>
            <span v-if="item.state === 'active' && item.status !== 'done'" class="dash-tiny">
              进度 {{ item.progress }}%
            </span>
          </div>

          <div v-if="item.files.length" class="dash-row dash-wrap" style="align-items: flex-start; gap: 12px">
            <div v-for="file in item.files" :key="file.kind" class="dash-item-col" style="display: flex; gap: 6px; min-width: 0">
              <img
                v-if="file.kind === 'still' || file.kind === 'motion'"
                class="dash-thumb"
                :src="file.url"
                :alt="`${item.code} ${file.label}`"
                loading="lazy"
              />
              <video
                v-else-if="file.kind === 'mov'"
                class="dash-video"
                :src="file.url"
                controls
                preload="metadata"
              />
              <div class="dash-row" style="gap: 6px">
                <span class="dash-file-chip">{{ file.label }} · {{ formatBytes(file.size) }}</span>
              </div>
              <div class="dash-row" style="gap: 6px">
                <a class="dash-btn sm" :href="file.url" download>
                  <AppIcon name="download" :size="13" />
                  下载
                </a>
                <button class="dash-btn sm" type="button" @click="copyLink(file.url)">
                  <AppIcon name="copy" :size="13" />
                  链接
                </button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="!loading && !list.length" class="dash-empty">暂无文件</div>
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
      <div v-if="confirmAction" class="dash-modal-mask" @click.self="confirmAction = null">
        <div class="dash-modal" role="dialog" aria-modal="true" aria-labelledby="files-confirm-title">
          <div id="files-confirm-title" class="dash-modal-title">
            {{ confirmAction === 'expire' ? '过期选中的文件？' : '删除选中的文件？' }}
          </div>
          <div class="dash-modal-text">
            将处理 {{ selected.length }} 个文件，{{ confirmAction === 'expire' ? '过期后分享链接立即失效。' : '删除后不可恢复。' }}
          </div>
          <div class="dash-modal-actions">
            <button class="dash-btn" type="button" :disabled="acting" @click="confirmAction = null">取消</button>
            <button
              class="dash-btn"
              :class="confirmAction === 'delete' ? 'danger' : 'primary'"
              type="button"
              :disabled="acting"
              @click="runAction"
            >
              {{ acting ? '处理中…' : confirmAction === 'expire' ? '确认过期' : '确认删除' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
