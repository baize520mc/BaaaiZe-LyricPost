import { requireAdmin } from '../../utils/admin/auth'
import { getPosterStats } from '../../utils/admin/posters'
import { getFilesOverview } from '../../utils/admin/files'
import { formatBeijingTime, queryLogs, sourceStats24h } from '../../utils/admin/logs'
import { readConfig } from '../../utils/admin/config'
import { getServerTimestamp } from '../../utils/serverTime'
import { queueSnapshot } from '../../utils/livephoto/queue'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const now = getServerTimestamp()
  const posterStats = getPosterStats()
  const files = getFilesOverview({ pageSize: 1 })
  const queue = queueSnapshot()
  const sources = sourceStats24h()
  const recentErrors = queryLogs({ level: 'problem', page: 1, pageSize: 5 }).items

  let cleanup: { at: number | null; time: string; count: number } = { at: null, time: '', count: 0 }
  const cleanupRaw = readConfig('cleanup.last')
  if (cleanupRaw) {
    try {
      const parsed = JSON.parse(cleanupRaw) as { at?: number; count?: number }
      if (parsed && typeof parsed === 'object' && Number.isFinite(parsed.at)) {
        cleanup = {
          at: Number(parsed.at),
          time: formatBeijingTime(Number(parsed.at)),
          count: Number(parsed.count) || 0
        }
      }
    } catch {
      /* 配置损坏时忽略清理记录 */
    }
  }

  const uptimeSeconds = Math.floor(process.uptime())
  const ttlMinutes = Math.round(Number(process.env.RENDER_TTL_MINUTES || 15))

  return {
    now,
    runtime: {
      startedAt: now - Math.round(process.uptime() * 1000),
      uptimeSeconds,
      nodeVersion: process.version,
      ttlMinutes,
      maxConcurrency: queue.max,
      queue,
      cleanup,
      storage: {
        dataBytes: files.stats.storage.dataBytes,
        rendersBytes: files.stats.storage.rendersBytes,
        logsBytes: files.stats.storage.logsBytes,
        dbBytes: files.stats.storage.dbBytes
      }
    },
    posters: {
      total: posterStats.total,
      success: posterStats.success,
      failed: posterStats.failed,
      uniqueSongs: posterStats.uniqueSongs,
      today: posterStats.today,
      todaySuccess: posterStats.todaySuccess,
      todayFailed: posterStats.todayFailed,
      last7: posterStats.last7,
      templates: posterStats.templates,
      modes: posterStats.modes,
      topSongs: posterStats.topSongs.slice(0, 5),
      topArtists: posterStats.topArtists.slice(0, 5),
      recent: posterStats.recent.slice(0, 6)
    },
    files: {
      activeCount: files.stats.activeCount,
      failedCount: files.stats.failedCount,
      orphanCount: files.stats.orphanCount,
      expiringSoon: files.stats.expiringSoon,
      rendersBytes: files.stats.rendersBytes,
      byType: files.stats.byType
    },
    sources,
    recentErrors
  }
})
