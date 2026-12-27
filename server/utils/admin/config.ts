/**
 * 后台与通用键值配置持久化，复用 data/app.db（node:sqlite，WAL）。
 * 与 livephoto 一样每个模块各自持有连接，不共享句柄。
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), 'data')
const DB_PATH = join(DATA_DIR, 'app.db')

let connection: DatabaseSync | null = null

export function getDatabase(): DatabaseSync {
  if (!connection) {
    mkdirSync(DATA_DIR, { recursive: true })
    connection = new DatabaseSync(DB_PATH)
    connection.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)
  }
  return connection
}

/** 通用键值配置，目前只放管理员密码哈希与会话密钥。 */
export function readConfig(key: string): string | null {
  const row = getDatabase().prepare('SELECT value FROM app_config WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value ?? null
}

export function writeConfig(key: string, value: string) {
  getDatabase()
    .prepare('INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}
