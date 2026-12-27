/**
 * 插件与管理员配置的持久化，复用 data/app.db（node:sqlite，WAL）。
 * 与 livephoto 一样每个模块各自持有连接，不共享句柄。
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { PluginProtocol, PluginRow, PluginSource } from './types'

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), 'data')
const DB_PATH = join(DATA_DIR, 'app.db')

let connection: DatabaseSync | null = null

export function getDatabase(): DatabaseSync {
  if (!connection) {
    mkdirSync(DATA_DIR, { recursive: true })
    connection = new DatabaseSync(DB_PATH)
    connection.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS plugins (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        protocol TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        sources TEXT NOT NULL DEFAULT '{}',
        notes TEXT NOT NULL DEFAULT '',
        last_checked_at INTEGER,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)
  }
  return connection
}

/** 通用键值配置，目前只放管理员密码哈希。 */
export function readConfig(key: string): string | null {
  const row = getDatabase().prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function writeConfig(key: string, value: string) {
  getDatabase()
    .prepare('INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}

function parseSources(raw: string): Record<string, PluginSource> {
  try {
    const parsed = JSON.parse(raw) as Record<string, PluginSource>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function toRow(raw: Record<string, unknown>): PluginRow {
  return {
    id: String(raw.id),
    name: String(raw.name),
    url: String(raw.url),
    protocol: (raw.protocol === 'musicfree' ? 'musicfree' : 'lx') as PluginProtocol,
    enabled: Number(raw.enabled) === 1,
    sources: parseSources(String(raw.sources || '{}')),
    notes: String(raw.notes || ''),
    lastCheckedAt: raw.last_checked_at === null || raw.last_checked_at === undefined ? null : Number(raw.last_checked_at),
    lastError: raw.last_error === null || raw.last_error === undefined ? null : String(raw.last_error),
    createdAt: Number(raw.created_at),
    updatedAt: Number(raw.updated_at)
  }
}

export function listPlugins(): PluginRow[] {
  const rows = getDatabase().prepare('SELECT * FROM plugins ORDER BY created_at ASC').all()
  return rows.map((row) => toRow(row as Record<string, unknown>))
}

export function findPlugin(id: string): PluginRow | null {
  const row = getDatabase().prepare('SELECT * FROM plugins WHERE id = ?').get(id)
  return row ? toRow(row as Record<string, unknown>) : null
}

export function findPluginByUrl(url: string): PluginRow | null {
  const row = getDatabase().prepare('SELECT * FROM plugins WHERE url = ?').get(url)
  return row ? toRow(row as Record<string, unknown>) : null
}

export interface NewPlugin {
  id: string
  name: string
  url: string
  protocol: PluginProtocol
  sources: Record<string, PluginSource>
  notes: string
}

export function insertPlugin(input: NewPlugin): PluginRow {
  const now = Date.now()
  getDatabase()
    .prepare(`INSERT INTO plugins (id, name, url, protocol, enabled, sources, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`)
    .run(input.id, input.name, input.url, input.protocol, JSON.stringify(input.sources), input.notes, now, now)
  return findPlugin(input.id) as PluginRow
}

export function setPluginEnabled(id: string, enabled: boolean): PluginRow | null {
  getDatabase().prepare('UPDATE plugins SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, Date.now(), id)
  return findPlugin(id)
}

export function saveInspection(
  id: string,
  result: { name?: string; protocol?: PluginProtocol; sources?: Record<string, PluginSource>; error?: string | null }
): PluginRow | null {
  const now = Date.now()
  getDatabase()
    .prepare(`UPDATE plugins SET name = COALESCE(?, name), protocol = COALESCE(?, protocol),
      sources = COALESCE(?, sources), last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?`)
    .run(
      result.name ?? null,
      result.protocol ?? null,
      result.sources ? JSON.stringify(result.sources) : null,
      now,
      result.error ?? null,
      now,
      id
    )
  return findPlugin(id)
}

export function deletePlugin(id: string): boolean {
  const result = getDatabase().prepare('DELETE FROM plugins WHERE id = ?').run(id)
  return Number(result.changes) > 0
}
