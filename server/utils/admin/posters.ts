import { getDatabase } from './config'
import { beijingDayStart, formatBeijingTime } from './logs'
import { getServerTimestamp } from '../serverTime'
import { normalizeForMatch } from '../../../app/utils/song-name-normalize'

export type PosterMode = 'image' | 'video' | 'live'

export const POSTER_MODE_LABELS: Record<PosterMode, string> = {
  image: '图片',
  video: '视频',
  live: 'Live 图'
}

export const TEMPLATE_LABELS: Record<string, string> = {
  templateA: '方卡',
  templateB: '竖版',
  templateC: '专辑',
  templateD: '语录'
}

export function templateName(id: string): string {
  return TEMPLATE_LABELS[id] || id || '未知'
}

let initialized = false

function db() {
  const conn = getDatabase()
  if (!initialized) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS posters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        artist TEXT NOT NULL DEFAULT '',
        cover TEXT NOT NULL DEFAULT '',
        song_key TEXT NOT NULL DEFAULT '',
        artist_key TEXT NOT NULL DEFAULT '',
        template TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT 'image',
        success INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        line_count INTEGER,
        duration REAL
      );
      CREATE INDEX IF NOT EXISTS idx_posters_created ON posters (created_at);
      CREATE INDEX IF NOT EXISTS idx_posters_song ON posters (song_key);
    `)
    initialized = true
  }
  return conn
}

interface PosterRow {
  id: number
  created_at: number
  title: string
  artist: string
  cover: string
  song_key: string
  artist_key: string
  template: string
  mode: string
  success: number
  error: string | null
  line_count: number | null
  duration: number | null
}

export interface PosterRecord {
  id: number
  createdAt: number
  time: string
  title: string
  artist: string
  cover: string
  template: string
  templateName: string
  mode: PosterMode
  modeLabel: string
  success: boolean
  error: string | null
  lineCount: number | null
  duration: number | null
}

function serializeRow(row: PosterRow): PosterRecord {
  const mode = (row.mode === 'video' || row.mode === 'live' ? row.mode : 'image') as PosterMode
  return {
    id: row.id,
    createdAt: row.created_at,
    time: formatBeijingTime(row.created_at),
    title: row.title,
    artist: row.artist,
    cover: row.cover,
    template: row.template,
    templateName: templateName(row.template),
    mode,
    modeLabel: POSTER_MODE_LABELS[mode],
    success: !!row.success,
    error: row.error,
    lineCount: row.line_count,
    duration: row.duration
  }
}

export interface PosterReportInput {
  title: string
  artist: string
  cover: string
  template: string
  mode: PosterMode
  success: boolean
  error?: string | null
  lineCount?: number | null
  duration?: number | null
}

function safeNormalize(text: string): string {
  try {
    return normalizeForMatch(text)
  } catch {
    return text.trim().toLowerCase()
  }
}

export function recordPoster(input: PosterReportInput): { id: number } {
  const now = getServerTimestamp()
  const title = input.title.trim().slice(0, 200)
  const artist = input.artist.trim().slice(0, 200)
  const songKey = safeNormalize(`${title} ${artist}`)
  const artistKey = safeNormalize(artist)
  const result = db()
    .prepare(
      `INSERT INTO posters (created_at, title, artist, cover, song_key, artist_key, template, mode, success, error, line_count, duration)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      now,
      title,
      artist,
      input.cover.trim().slice(0, 1000),
      songKey,
      artistKey,
      input.template.trim().slice(0, 60),
      input.mode,
      input.success ? 1 : 0,
      input.success ? null : (input.error || '渲染失败').trim().slice(0, 400),
      input.lineCount == null || !Number.isFinite(input.lineCount) ? null : Math.max(0, Math.round(input.lineCount)),
      input.duration == null || !Number.isFinite(input.duration) ? null : input.duration
    )
  return { id: Number(result.lastInsertRowid) }
}

export interface PosterStats {
  total: number
  success: number
  failed: number
  uniqueSongs: number
  today: number
  todaySuccess: number
  todayFailed: number
  last7: Array<{ key: string; label: string; count: number }>
  templates: Array<{ id: string; name: string; count: number }>
  modes: Array<{ mode: PosterMode; label: string; count: number }>
  topSongs: Array<{
    key: string
    title: string
    artist: string
    cover: string
    count: number
    lastAt: number
    lastTime: string
  }>
  topArtists: Array<{ key: string; name: string; count: number }>
  recent: PosterRecord[]
}

export function getPosterStats(): PosterStats {
  const conn = db()
  const now = getServerTimestamp()
  const todayStart = beijingDayStart(now)
  const totals = conn
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(success), 0) AS success,
         COUNT(DISTINCT CASE WHEN song_key != '' THEN song_key END) AS uniqueSongs,
         COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS today,
         COALESCE(SUM(CASE WHEN created_at >= ? AND success = 1 THEN 1 ELSE 0 END), 0) AS todaySuccess,
         COALESCE(SUM(CASE WHEN created_at >= ? AND success = 0 THEN 1 ELSE 0 END), 0) AS todayFailed
       FROM posters`
    )
    .get(todayStart, todayStart, todayStart) as unknown as {
    total: number
    success: number
    uniqueSongs: number
    today: number
    todaySuccess: number
    todayFailed: number
  }

  const last7: PosterStats['last7'] = []
  for (let i = 6; i >= 0; i--) {
    const dayStart = beijingDayStart(now - i * 24 * 3600_000)
    const dayEnd = dayStart + 24 * 3600_000
    const key = formatBeijingTime(dayStart).slice(0, 10)
    const count = Number(
      (
        conn
          .prepare('SELECT COUNT(*) AS count FROM posters WHERE created_at >= ? AND created_at < ?')
          .get(dayStart, dayEnd) as { count: number }
      ).count
    )
    last7.push({ key, label: key.slice(5), count })
  }

  const templateRows = conn
    .prepare('SELECT template, COUNT(*) AS count FROM posters GROUP BY template ORDER BY count DESC')
    .all() as unknown as Array<{ template: string; count: number }>
  const templates = templateRows.map((row) => ({
    id: row.template,
    name: templateName(row.template),
    count: Number(row.count)
  }))

  const modeRows = conn
    .prepare('SELECT mode, COUNT(*) AS count FROM posters GROUP BY mode ORDER BY count DESC')
    .all() as unknown as Array<{ mode: string; count: number }>
  const modes = modeRows.map((row) => {
    const mode = (row.mode === 'video' || row.mode === 'live' ? row.mode : 'image') as PosterMode
    return { mode, label: POSTER_MODE_LABELS[mode], count: Number(row.count) }
  })

  const songRows = conn
    .prepare(
      `SELECT song_key, COUNT(*) AS count, MAX(created_at) AS last_at
       FROM posters WHERE song_key != ''
       GROUP BY song_key ORDER BY count DESC, last_at DESC LIMIT 10`
    )
    .all() as unknown as Array<{ song_key: string; count: number; last_at: number }>
  const topSongs = songRows.map((row) => {
    const latest = conn
      .prepare('SELECT title, artist, cover FROM posters WHERE song_key = ? ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(row.song_key) as { title: string; artist: string; cover: string } | undefined
    return {
      key: row.song_key,
      title: latest?.title || '',
      artist: latest?.artist || '',
      cover: latest?.cover || '',
      count: Number(row.count),
      lastAt: Number(row.last_at),
      lastTime: formatBeijingTime(Number(row.last_at))
    }
  })

  const artistRows = conn
    .prepare(
      `SELECT artist_key, COUNT(*) AS count, MAX(created_at) AS last_at
       FROM posters WHERE artist_key != ''
       GROUP BY artist_key ORDER BY count DESC, last_at DESC LIMIT 10`
    )
    .all() as unknown as Array<{ artist_key: string; count: number; last_at: number }>
  const topArtists = artistRows.map((row) => {
    const latest = conn
      .prepare('SELECT artist FROM posters WHERE artist_key = ? ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(row.artist_key) as { artist: string } | undefined
    return { key: row.artist_key, name: latest?.artist || '', count: Number(row.count) }
  })

  const recentRows = conn
    .prepare('SELECT * FROM posters ORDER BY created_at DESC, id DESC LIMIT 8')
    .all() as unknown as PosterRow[]

  return {
    total: Number(totals.total),
    success: Number(totals.success),
    failed: Number(totals.total) - Number(totals.success),
    uniqueSongs: Number(totals.uniqueSongs),
    today: Number(totals.today),
    todaySuccess: Number(totals.todaySuccess),
    todayFailed: Number(totals.todayFailed),
    last7,
    templates,
    modes,
    topSongs,
    topArtists,
    recent: recentRows.map(serializeRow)
  }
}

export interface PosterQueryInput {
  range?: string
  template?: string
  mode?: string
  success?: string
  q?: string
  page?: number
  pageSize?: number
}

export interface PosterQueryResult {
  items: PosterRecord[]
  total: number
  page: number
  pageSize: number
}

function rangeFrom(range: string | undefined): number | null {
  const now = getServerTimestamp()
  if (range === 'today') return beijingDayStart(now)
  if (range === '7d') return beijingDayStart(now) - 6 * 24 * 3600_000
  if (range === '30d') return beijingDayStart(now) - 29 * 24 * 3600_000
  return null
}

export function queryPosters(input: PosterQueryInput = {}): PosterQueryResult {
  const conn = db()
  const where: string[] = []
  const params: (string | number)[] = []
  const from = rangeFrom(input.range)
  if (from != null) {
    where.push('created_at >= ?')
    params.push(from)
  }
  if (input.template && input.template !== 'all') {
    where.push('template = ?')
    params.push(input.template)
  }
  if (input.mode && input.mode !== 'all') {
    where.push('mode = ?')
    params.push(input.mode)
  }
  if (input.success === 'success') {
    where.push('success = 1')
  } else if (input.success === 'failed') {
    where.push('success = 0')
  }
  if (input.q) {
    where.push('(title LIKE ? OR artist LIKE ?)')
    params.push(`%${input.q}%`, `%${input.q}%`)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const page = Math.max(1, Math.floor(Number(input.page) || 1))
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(input.pageSize) || 20)))
  const total = Number(
    (conn.prepare(`SELECT COUNT(*) AS count FROM posters ${whereSql}`).get(...params) as { count: number }).count
  )
  const rows = conn
    .prepare(`SELECT * FROM posters ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize) as unknown as PosterRow[]
  return {
    items: rows.map(serializeRow),
    total,
    page,
    pageSize
  }
}
