import type { H3Event } from 'h3'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDatabase } from './config'
import { clientIp } from './request'
import { getServerTimestamp } from '../serverTime'

export type LogLevel = 'info' | 'warn' | 'error'
export type LogCategory = 'api' | 'server' | 'source' | 'frontend' | 'admin'
export type SourcePlatform = 'qq' | 'netease' | 'amll'

/** 单表最多保留条数，超出后归档最早的 2000 条 */
export const LOG_LIMIT = 2000

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), 'data')
const LOGS_DIR = join(DATA_DIR, 'logs')

let initialized = false

function db() {
  const conn = getDatabase()
  if (!initialized) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        level TEXT NOT NULL,
        category TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        meta TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_logs_category ON logs (category, created_at);
      CREATE INDEX IF NOT EXISTS idx_logs_created ON logs (created_at);
    `)
    initialized = true
  }
  return conn
}

const timeFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})
const dayFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

/** 北京时间 YYYY-MM-DD HH:mm:ss */
export function formatBeijingTime(ts: number): string {
  return timeFormatter.format(new Date(ts)).slice(0, 19)
}

/** 北京时间日期 YYYY-MM-DD */
export function beijingDayKey(ts: number): string {
  return dayFormatter.format(new Date(ts)).slice(0, 10)
}

/** 北京时间当天 0 点对应的时间戳 */
export function beijingDayStart(ts: number): number {
  const [year, month, day] = beijingDayKey(ts).split('-').map(Number)
  return Date.UTC(year, month - 1, day) - 8 * 3600_000
}

export interface LogRecord {
  id: number
  createdAt: number
  time: string
  level: LogLevel
  category: LogCategory
  source: string
  message: string
  ip: string
  meta: Record<string, unknown> | null
}

interface LogRow {
  id: number
  created_at: number
  level: string
  category: string
  source: string
  message: string
  ip: string
  meta: string | null
}

function parseMeta(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

function serializeRow(row: LogRow): LogRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    time: formatBeijingTime(row.created_at),
    level: row.level as LogLevel,
    category: row.category as LogCategory,
    source: row.source,
    message: row.message,
    ip: row.ip,
    meta: parseMeta(row.meta)
  }
}

function archiveFileName(now: number): string {
  const base = formatBeijingTime(now).replace(/[-: ]/g, '')
  let name = `logs-${base}.log`
  let seq = 1
  while (existsSync(join(LOGS_DIR, name))) name = `logs-${base}-${seq++}.log`
  return name
}

function archiveOverflow(): void {
  const conn = db()
  for (;;) {
    const total = Number(
      (conn.prepare('SELECT COUNT(*) AS count FROM logs').get() as { count: number }).count
    )
    if (total <= LOG_LIMIT) return
    const rows = conn.prepare('SELECT * FROM logs ORDER BY id ASC LIMIT ?').all(LOG_LIMIT) as unknown as LogRow[]
    if (!rows.length) return
    mkdirSync(LOGS_DIR, { recursive: true })
    const lines = rows.map((row) => JSON.stringify(serializeRow(row))).join('\n') + '\n'
    const filePath = join(LOGS_DIR, archiveFileName(getServerTimestamp()))
    writeFileSync(filePath, lines, { encoding: 'utf8', flag: 'wx' })
    const placeholders = rows.map(() => '?').join(',')
    conn.prepare(`DELETE FROM logs WHERE id IN (${placeholders})`).run(...rows.map((row) => row.id))
  }
}

export interface LogInput {
  level?: LogLevel
  category: LogCategory
  source?: string
  message: string
  ip?: string
  meta?: Record<string, unknown> | null
  createdAt?: number
}

export function writeLog(input: LogInput): number {
  const now = input.createdAt ?? getServerTimestamp()
  const meta = input.meta == null ? null : JSON.stringify(input.meta)
  let id = 0
  try {
    const result = db()
      .prepare('INSERT INTO logs (created_at, level, category, source, message, ip, meta) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(
        now,
        input.level || 'info',
        input.category,
        (input.source || '').slice(0, 200),
        input.message.slice(0, 1000),
        (input.ip || '').slice(0, 80),
        meta && meta.length <= 8000 ? meta : null
      )
    id = Number(result.lastInsertRowid)
    archiveOverflow()
  } catch (error: unknown) {
    console.warn('[logs] 写入日志失败', error)
  }
  return id
}

export interface LogQueryInput {
  category?: string
  level?: string
  source?: string
  q?: string
  from?: number
  to?: number
  page?: number
  pageSize?: number
}

export interface LogQueryResult {
  items: LogRecord[]
  total: number
  page: number
  pageSize: number
  counts: Record<string, number>
}

export function countLogsByCategory(): Record<string, number> {
  const counts: Record<string, number> = {
    all: 0,
    api: 0,
    server: 0,
    source: 0,
    frontend: 0,
    admin: 0
  }
  const rows = db().prepare('SELECT category, COUNT(*) AS count FROM logs GROUP BY category').all() as unknown as Array<{
    category: string
    count: number
  }>
  for (const row of rows) {
    counts[row.category] = Number(row.count)
    counts.all += Number(row.count)
  }
  return counts
}

export function queryLogs(input: LogQueryInput = {}): LogQueryResult {
  const conn = db()
  const where: string[] = []
  const params: (string | number)[] = []
  if (input.category && input.category !== 'all') {
    where.push('category = ?')
    params.push(input.category)
  }
  if (input.level === 'problem') {
    where.push("level IN ('warn', 'error')")
  } else if (input.level && ['info', 'warn', 'error'].includes(input.level)) {
    where.push('level = ?')
    params.push(input.level)
  }
  if (input.source && input.source !== 'all') {
    where.push('source = ?')
    params.push(input.source)
  }
  if (input.q) {
    where.push('(message LIKE ? OR source LIKE ?)')
    params.push(`%${input.q}%`, `%${input.q}%`)
  }
  if (input.from) {
    where.push('created_at >= ?')
    params.push(input.from)
  }
  if (input.to) {
    where.push('created_at <= ?')
    params.push(input.to)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const page = Math.max(1, Math.floor(Number(input.page) || 1))
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(input.pageSize) || 50)))
  const total = Number(
    (conn.prepare(`SELECT COUNT(*) AS count FROM logs ${whereSql}`).get(...params) as { count: number }).count
  )
  const rows = conn
    .prepare(`SELECT * FROM logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize) as unknown as LogRow[]
  return {
    items: rows.map(serializeRow),
    total,
    page,
    pageSize,
    counts: countLogsByCategory()
  }
}

export function exportLogs(input: LogQueryInput = {}): LogRecord[] {
  const conn = db()
  const where: string[] = []
  const params: (string | number)[] = []
  if (input.category && input.category !== 'all') {
    where.push('category = ?')
    params.push(input.category)
  }
  if (input.level === 'problem') {
    where.push("level IN ('warn', 'error')")
  } else if (input.level && ['info', 'warn', 'error'].includes(input.level)) {
    where.push('level = ?')
    params.push(input.level)
  }
  if (input.source && input.source !== 'all') {
    where.push('source = ?')
    params.push(input.source)
  }
  if (input.q) {
    where.push('(message LIKE ? OR source LIKE ?)')
    params.push(`%${input.q}%`, `%${input.q}%`)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const rows = conn
    .prepare(`SELECT * FROM logs ${whereSql} ORDER BY created_at ASC, id ASC LIMIT 10000`)
    .all(...params) as unknown as LogRow[]
  return rows.map(serializeRow)
}

export function clearLogs(): number {
  const conn = db()
  const total = Number((conn.prepare('SELECT COUNT(*) AS count FROM logs').get() as { count: number }).count)
  conn.prepare('DELETE FROM logs').run()
  return total
}

export function sourcePlatformOfPath(pathname: string): SourcePlatform | null {
  if (pathname.startsWith('/api/native-api/qq') || pathname.startsWith('/api/native-api/tx') || pathname.startsWith('/api/native-api/search/tx') || pathname.startsWith('/api/native-api/lyric/tx')) return 'qq'
  if (pathname.startsWith('/api/native-api/wy') || pathname.startsWith('/api/native-api/netease') || pathname.startsWith('/api/native-api/search/wy') || pathname.startsWith('/api/native-api/lyric/wy')) return 'netease'
  if (pathname.startsWith('/api/native-api/amll')) return 'amll'
  return null
}

export interface SourceStat {
  platform: SourcePlatform
  label: string
  requests: number
  failures: number
  rate: number
}

const SOURCE_LABELS: Record<SourcePlatform, string> = {
  qq: 'QQ 音乐',
  netease: '网易云',
  amll: 'AMLL'
}

export function sourceStats24h(): SourceStat[] {
  const since = getServerTimestamp() - 24 * 3600_000
  const conn = db()
  const stats: Record<SourcePlatform, { requests: number; failures: number }> = {
    qq: { requests: 0, failures: 0 },
    netease: { requests: 0, failures: 0 },
    amll: { requests: 0, failures: 0 }
  }
  const apiRows = conn
    .prepare("SELECT source FROM logs WHERE category = 'api' AND created_at >= ?")
    .all(since) as unknown as Array<{ source: string }>
  for (const row of apiRows) {
    const platform = sourcePlatformOfPath(row.source)
    if (platform) stats[platform].requests++
  }
  const sourceRows = conn
    .prepare("SELECT source, COUNT(*) AS count FROM logs WHERE category = 'source' AND created_at >= ? GROUP BY source")
    .all(since) as unknown as Array<{ source: string; count: number }>
  for (const row of sourceRows) {
    if (row.source in stats) stats[row.source as SourcePlatform].failures += Number(row.count)
  }
  return (Object.keys(stats) as SourcePlatform[]).map((platform) => {
    const item = stats[platform]
    return {
      platform,
      label: SOURCE_LABELS[platform],
      requests: item.requests,
      failures: item.failures,
      rate: item.requests ? item.failures / item.requests : 0
    }
  })
}

export function logSourceFailure(
  event: H3Event,
  input: { platform: SourcePlatform; stage: string; reason: string; song?: string; meta?: Record<string, unknown> }
): void {
  const song = (input.song || '').slice(0, 120)
  const reason = (input.reason || '未知错误').slice(0, 300)
  writeLog({
    level: 'error',
    category: 'source',
    source: input.platform,
    message: `${input.stage}失败${song ? `：${song}` : ''}（${reason}）`,
    ip: clientIp(event),
    meta: { platform: input.platform, stage: input.stage, song, reason, ...(input.meta || {}) }
  })
}
