import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { writeConfig } from '../admin/config'
import { getServerTimestamp } from '../serverTime'

/** 任务状态：排队 → 编码 → 封装 → 完成 / 失败 */
export type LivePhotoStatus = 'queued' | 'encoding' | 'packing' | 'done' | 'failed'

export interface LivePhotoJob {
  id: string
  code: string
  template: string
  lineText: string
  lineStart: number
  lineEnd: number
  status: LivePhotoStatus
  progress: number
  error: string | null
  jpgPath: string | null
  movPath: string | null
  pvtPath: string | null
  motionPath: string | null
  createdAt: number
  expiresAt: number
}

interface JobRow {
  id: string
  code: string
  template: string
  line_text: string
  line_start: number
  line_end: number
  status: string
  progress: number
  error: string | null
  jpg_path: string | null
  mov_path: string | null
  pvt_path: string | null
  motion_path: string | null
  created_at: number
  expires_at: number
}

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), 'data')
const RENDERS_DIR = join(DATA_DIR, 'renders')
const DB_PATH = join(DATA_DIR, 'app.db')

/** 成品保留时长（分钟），与 docker-compose 的 RENDER_TTL_MINUTES 共用 */
export const TTL_MS = Number(process.env.RENDER_TTL_MINUTES || 15) * 60_000

interface Store {
  db: DatabaseSync
  timer: ReturnType<typeof setInterval> | null
}

function openStore(): Store {
  mkdirSync(RENDERS_DIR, { recursive: true })
  const db = new DatabaseSync(DB_PATH)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS livephoto_jobs (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      template TEXT NOT NULL,
      line_text TEXT NOT NULL,
      line_start REAL NOT NULL,
      line_end REAL NOT NULL,
      status TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      jpg_path TEXT,
      mov_path TEXT,
      pvt_path TEXT,
      motion_path TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_livephoto_expires ON livephoto_jobs(expires_at);
  `)
  const store: Store = { db, timer: null }
  // 懒清扫之外再加一个定时清扫：过期就删行 + 删目录，重启不丢排队任务
  store.timer = setInterval(() => {
    try {
      cleanupExpired()
    } catch {
      /* 清理失败不致命 */
    }
  }, 60_000)
  store.timer.unref?.()
  return store
}

const globalKey = Symbol.for('baaaize.livephoto.store')
const holder = globalThis as typeof globalThis & { [globalKey]?: Store }
const store: Store = holder[globalKey] ?? (holder[globalKey] = openStore())

function toJob(row: JobRow): LivePhotoJob {
  return {
    id: row.id,
    code: row.code,
    template: row.template,
    lineText: row.line_text,
    lineStart: row.line_start,
    lineEnd: row.line_end,
    status: row.status as LivePhotoStatus,
    progress: row.progress,
    error: row.error,
    jpgPath: row.jpg_path,
    movPath: row.mov_path,
    pvtPath: row.pvt_path,
    motionPath: row.motion_path,
    createdAt: row.created_at,
    expiresAt: row.expires_at
  }
}

export function jobDir(id: string): string {
  const dir = join(RENDERS_DIR, id)
  mkdirSync(dir, { recursive: true })
  return dir
}

export function createJob(input: {
  id: string
  code: string
  template: string
  lineText: string
  lineStart: number
  lineEnd: number
}): LivePhotoJob {
  const now = Date.now()
  store.db
    .prepare(
      `INSERT INTO livephoto_jobs (id, code, template, line_text, line_start, line_end, status, progress, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?)`
    )
    .run(input.id, input.code, input.template, input.lineText, input.lineStart, input.lineEnd, now, now + TTL_MS)
  const job = getJobById(input.id)
  if (!job) throw new Error('任务创建失败')
  return job
}

export function getJobById(id: string): LivePhotoJob | null {
  const row = store.db.prepare('SELECT * FROM livephoto_jobs WHERE id = ?').get(id) as JobRow | undefined
  return row ? toJob(row) : null
}

export function getJobByCode(code: string): LivePhotoJob | null {
  const row = store.db.prepare('SELECT * FROM livephoto_jobs WHERE code = ?').get(code) as JobRow | undefined
  return row ? toJob(row) : null
}

export function updateJob(
  id: string,
  patch: Partial<Pick<LivePhotoJob, 'status' | 'progress' | 'error' | 'jpgPath' | 'movPath' | 'pvtPath' | 'motionPath'>>
): void {
  const maps: Record<string, string> = {
    status: 'status',
    progress: 'progress',
    error: 'error',
    jpgPath: 'jpg_path',
    movPath: 'mov_path',
    pvtPath: 'pvt_path',
    motionPath: 'motion_path'
  }
  const sets: string[] = []
  const values: (string | number | null)[] = []
  for (const [key, column] of Object.entries(maps)) {
    const value = patch[key as keyof typeof patch]
    if (value === undefined) continue
    sets.push(`${column} = ?`)
    values.push(value as string | number | null)
  }
  if (!sets.length) return
  values.push(id)
  store.db.prepare(`UPDATE livephoto_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...values)
}

export function codeTaken(code: string): boolean {
  const row = store.db.prepare('SELECT 1 AS ok FROM livephoto_jobs WHERE code = ?').get(code) as
    | { ok: number }
    | undefined
  return !!row
}

/** 删过期任务：先删行，再删目录（成品 15 分钟后自动消失） */
export function cleanupExpired(): number {
  const now = Date.now()
  const rows = store.db.prepare('SELECT id FROM livephoto_jobs WHERE expires_at < ?').all(now) as { id: string }[]
  if (!rows.length) return 0
  const del = store.db.prepare('DELETE FROM livephoto_jobs WHERE id = ?')
  for (const row of rows) {
    del.run(row.id)
    const dir = join(RENDERS_DIR, row.id)
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  }
  try {
    writeConfig('cleanup.last', JSON.stringify({ at: getServerTimestamp(), count: rows.length }))
  } catch {
    /* 清理记录写入失败不影响清理 */
  }
  return rows.length
}

/** 全部任务（最新在前），供管理后台读取 */
export function listJobs(): LivePhotoJob[] {
  const rows = store.db.prepare('SELECT * FROM livephoto_jobs ORDER BY created_at DESC').all() as unknown as JobRow[]
  return rows.map(toJob)
}

/** 按任务 ID 删除任务与目录，返回实际删除数量 */
export function deleteJobs(ids: string[]): number {
  const del = store.db.prepare('DELETE FROM livephoto_jobs WHERE id = ?')
  let removed = 0
  for (const id of ids) {
    const result = del.run(id)
    if (Number(result.changes) > 0) {
      removed++
      const dir = join(RENDERS_DIR, id)
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
    }
  }
  return removed
}

export function rendersRoot(): string {
  return RENDERS_DIR
}

export function dataRoot(): string {
  return DATA_DIR
}
