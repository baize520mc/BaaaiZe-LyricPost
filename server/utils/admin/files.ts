import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  cleanupExpired,
  dataRoot,
  listJobs,
  rendersRoot,
  type LivePhotoJob
} from '../livephoto/store'
import { formatBeijingTime } from './logs'
import { getServerTimestamp } from '../serverTime'
import { templateName } from './posters'

export type FileKind = 'motion' | 'still' | 'mov' | 'pvt'

const FILE_KINDS: Array<{ kind: FileKind; label: string; field: 'motionPath' | 'jpgPath' | 'movPath' | 'pvtPath' }> = [
  { kind: 'motion', label: 'Live 图', field: 'motionPath' },
  { kind: 'still', label: 'JPG', field: 'jpgPath' },
  { kind: 'mov', label: 'MOV', field: 'movPath' },
  { kind: 'pvt', label: 'PVT', field: 'pvtPath' }
]

function dirBytes(dir: string): number {
  let total = 0
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      try {
        if (entry.isDirectory()) total += dirBytes(full)
        else if (entry.isFile()) total += statSync(full).size
      } catch {
        /* 单个文件读取失败忽略 */
      }
    }
  } catch {
    /* 目录不存在或不可读 */
  }
  return total
}

function fileBytes(path: string | null): number {
  if (!path) return 0
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

function sizeOfPath(path: string): number {
  try {
    const stat = statSync(path)
    return stat.isDirectory() ? dirBytes(path) : stat.size
  } catch {
    return 0
  }
}

export interface FileItemFile {
  kind: FileKind
  label: string
  size: number
  url: string
}

export interface FileItem {
  id: string
  code: string
  status: string
  state: 'active' | 'failed'
  progress: number
  error: string | null
  template: string
  templateName: string
  lineText: string
  createdAt: number
  createdTime: string
  expiresAt: number
  expiresTime: string
  remainingMs: number
  files: FileItemFile[]
  totalBytes: number
}

export interface FileTypeStat {
  kind: FileKind
  label: string
  count: number
  bytes: number
}

export interface FilesStats {
  activeCount: number
  failedCount: number
  orphanCount: number
  expiringSoon: number
  rendersBytes: number
  orphanBytes: number
  byType: FileTypeStat[]
  storage: {
    dataBytes: number
    rendersBytes: number
    logsBytes: number
    dbBytes: number
  }
}

export interface FilesQueryInput {
  state?: string
  q?: string
  sort?: string
  page?: number
  pageSize?: number
}

export interface FilesOverview {
  stats: FilesStats
  list: {
    items: FileItem[]
    total: number
    page: number
    pageSize: number
  }
}

const DB_FILES = ['app.db', 'app.db-wal', 'app.db-shm']

export function getFilesOverview(input: FilesQueryInput = {}): FilesOverview {
  cleanupExpired()
  const now = getServerTimestamp()
  const renders = rendersRoot()
  const jobs = listJobs()

  let activeCount = 0
  let failedCount = 0
  let expiringSoon = 0
  const rendersBytes = dirBytes(renders)
  const jobIds = new Set(jobs.map((job) => job.id))
  const byTypeMap: Record<FileKind, { label: string; count: number; bytes: number }> = {
    motion: { label: 'Live 图', count: 0, bytes: 0 },
    still: { label: 'JPG', count: 0, bytes: 0 },
    mov: { label: 'MOV', count: 0, bytes: 0 },
    pvt: { label: 'PVT', count: 0, bytes: 0 }
  }

  const items: FileItem[] = []
  for (const job of jobs) {
    const dir = join(renders, job.id)
    if (!existsSync(dir)) continue
    const state: 'active' | 'failed' = job.status === 'failed' ? 'failed' : 'active'
    if (state === 'failed') failedCount++
    else {
      activeCount++
      if (job.expiresAt - now <= 60_000) expiringSoon++
    }
    const files: FileItemFile[] = []
    let totalBytes = 0
    for (const kind of FILE_KINDS) {
      const rawPath = job[kind.field]
      if (!rawPath || !existsSync(rawPath)) continue
      const size = fileBytes(rawPath)
      totalBytes += size
      byTypeMap[kind.kind].count++
      byTypeMap[kind.kind].bytes += size
      files.push({
        kind: kind.kind,
        label: kind.label,
        size,
        url: `/api/livephoto/file/${encodeURIComponent(job.code)}/${kind.kind}`
      })
    }
    items.push(buildItem(job, state, files, totalBytes, now))
  }

  let orphanCount = 0
  let orphanBytes = 0
  try {
    for (const entry of readdirSync(renders, { withFileTypes: true })) {
      if (!entry.isDirectory() || jobIds.has(entry.name)) continue
      orphanCount++
      orphanBytes += dirBytes(join(renders, entry.name))
    }
  } catch {
    /* 渲染目录不存在 */
  }

  // 过滤
  const stateFilter = input.state && ['active', 'failed'].includes(input.state) ? input.state : 'all'
  const q = (input.q || '').trim().toLowerCase()
  const filtered = items.filter((item) => {
    if (stateFilter !== 'all' && item.state !== stateFilter) return false
    if (q) {
      const haystack = `${item.code} ${item.templateName} ${item.lineText}`.toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  })

  const sort = input.sort === 'oldest' || input.sort === 'expiring' ? input.sort : 'newest'
  filtered.sort((a, b) => {
    if (sort === 'expiring') return a.expiresAt - b.expiresAt
    if (sort === 'oldest') return a.createdAt - b.createdAt
    return b.createdAt - a.createdAt
  })

  const page = Math.max(1, Math.floor(Number(input.page) || 1))
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(input.pageSize) || 20)))
  const start = (page - 1) * pageSize
  const paged = filtered.slice(start, start + pageSize)

  const dataBytes = dirBytes(dataRoot())
  const logsBytes = sizeOfPath(join(dataRoot(), 'logs'))
  const dbBytes = DB_FILES.reduce((sum, name) => sum + sizeOfPath(join(dataRoot(), name)), 0)

  return {
    stats: {
      activeCount,
      failedCount,
      orphanCount,
      expiringSoon,
      rendersBytes,
      orphanBytes,
      byType: (Object.keys(byTypeMap) as FileKind[]).map((kind) => ({
        kind,
        label: byTypeMap[kind].label,
        count: byTypeMap[kind].count,
        bytes: byTypeMap[kind].bytes
      })),
      storage: {
        dataBytes,
        rendersBytes,
        logsBytes,
        dbBytes
      }
    },
    list: {
      items: paged,
      total: filtered.length,
      page,
      pageSize
    }
  }
}

function buildItem(
  job: LivePhotoJob,
  state: 'active' | 'failed',
  files: FileItemFile[],
  totalBytes: number,
  now: number
): FileItem {
  return {
    id: job.id,
    code: job.code,
    status: job.status,
    state,
    progress: job.progress,
    error: job.error,
    template: job.template,
    templateName: templateName(job.template),
    lineText: job.lineText,
    createdAt: job.createdAt,
    createdTime: formatBeijingTime(job.createdAt),
    expiresAt: job.expiresAt,
    expiresTime: formatBeijingTime(job.expiresAt),
    remainingMs: Math.max(0, job.expiresAt - now),
    files,
    totalBytes
  }
}

/** 仅统计（概览页用），不构建分页列表 */
export function getFilesStats(): FilesStats {
  const overview = getFilesOverview({ pageSize: 1 })
  return overview.stats
}
