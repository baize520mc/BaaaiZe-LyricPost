import { getTxSongPlayableInfo, upgradeTxAudioUrl } from '~~/server/utils/native_tx'
import { resolveQqOfficialPlayUrl, resolveQqSdkPlayUrl } from '~~/server/utils/qq_music_sdk'
import { resolveMusicCookie } from '~~/server/utils/music-cookie'
import { logSourceFailure } from '~~/server/utils/admin/logs'

/**
 * QQ 音乐播放链接
 * 1. 玉宁熙聚合源（对齐 VoiceHub server/api/music/resolve-url.post.ts 的 aggregator 链）
 * 2. 官方 vkey / qq-music-api SDK（带 Cookie 或免费歌曲时可用）
 * 3. vkeys：v3 查可用音质 → v2 取链（同 VoiceHub vkeys-v3/v2）
 */

const YUAFENG_TX_URL = 'https://api-v2.yuafeng.cn/API/qqmusic.php'
const YUAFENG_TX_APIKEY =
  process.env.YUAFENG_TX_APIKEY ||
  '3ff23523e47465224a3f48579acf41f241540ce04b6cc0b94164f37a5b6299d5'
const VKEYS_V3_BASE = 'https://api.vkeys.cn/music'
const VKEYS_V2_BASE = 'https://api.vkeys.cn/v2/music'
const AGGREGATOR_TIMEOUT_MS = 8000
// QQ 已知无效占位音频，命中说明源返回的是错误录音
const INVALID_QQ_AUDIO_URL_SUFFIX = '/2149972737147268278.mp3'

/** 统一请求音质为 QQ 数字音质码：128→4、320→8、flac→10、master→14 */
const normalizeTxQuality = (quality: unknown): number => {
  const raw = String(quality ?? '').trim().toLowerCase()
  if (!raw) return 8
  const numeric = Number(raw)
  if (Number.isFinite(numeric)) {
    if (numeric === 128) return 4
    if (numeric === 320) return 8
    return numeric
  }
  if (raw === 'standard' || raw === '128k' || raw === 'm4a') return 4
  if (raw === 'exhigh' || raw === '320k' || raw === 'mp3' || raw === 'hq') return 8
  if (raw === 'flac' || raw === 'lossless' || raw === 'sq') return 10
  if (raw === 'master' || raw === 'hires' || raw === 'jymaster') return 14
  return 8
}

const isValidTxAudioUrl = (url: unknown): url is string =>
  typeof url === 'string' &&
  /^https?:\/\//i.test(url) &&
  !url.includes(INVALID_QQ_AUDIO_URL_SUFFIX)

/** 从任意 JSON/文本响应中防御式提取 QQ 音频直链 */
const extractTxAudioUrl = (payload: unknown): string => {
  let found = ''
  const visit = (node: any) => {
    if (found || !node) return
    if (typeof node === 'string') {
      if (/^https?:\/\//i.test(node) && (/vkey=/i.test(node) || /\.(mp3|flac|m4a|ape|wav)(\?|$)/i.test(node))) {
        found = node.trim()
      }
      return
    }
    if (typeof node === 'object') Object.values(node).forEach(visit)
  }
  visit(payload)
  return found
}

const resolveTxWithYuafeng = async (songmid: string, qualityCode: number): Promise<string> => {
  const typeMap: Record<number, string> = {
    4: '标准',
    8: '高品质',
    10: '无损',
    11: '无损',
    14: '无损'
  }
  const type = typeMap[qualityCode] || '标准'
  const url = `${YUAFENG_TX_URL}?type=${encodeURIComponent(type)}&mid=${encodeURIComponent(songmid)}&apikey=${encodeURIComponent(YUAFENG_TX_APIKEY)}`
  const response = await fetch(url, {
    signal: AbortSignal.timeout(AGGREGATOR_TIMEOUT_MS),
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }
  })
  if (!response.ok) throw new Error(`玉宁熙返回 ${response.status}`)
  const text = await response.text()
  let payload: any = text
  try {
    payload = JSON.parse(text)
  } catch {
    // 非 JSON 响应，按原始文本提取
  }
  const playUrl = extractTxAudioUrl(payload)
  if (!isValidTxAudioUrl(playUrl)) throw new Error('玉宁熙未返回播放链接')
  return upgradeTxAudioUrl(playUrl)
}

const resolveTxWithVkeys = async (songmid: string, qualityCode: number): Promise<string> => {
  const idKey = /^\d+$/.test(songmid) ? 'id' : 'mid'
  const infoResp: any = await $fetch(`${VKEYS_V3_BASE}/tencent/song/info`, {
    params: { [idKey]: songmid },
    timeout: 6000
  })
  const qualityInfo = Array.isArray(infoResp?.data?.qualityInfo) ? infoResp.data.qualityInfo : []
  if (infoResp?.code !== 0 || qualityInfo.length === 0) {
    throw new Error('vkeys v3 未返回可用音质')
  }
  const candidates = [...new Set([qualityCode, 8, 4, 10, 11, 14])]
  const selected = candidates.find((candidate) =>
    qualityInfo.some((item: any) => Number(item.type) === candidate && Number(item.size) > 0)
  )
  if (selected === undefined) throw new Error('vkeys v3 未找到可播放音质')
  const v2Resp: any = await $fetch(`${VKEYS_V2_BASE}/tencent`, {
    params: { [idKey]: songmid, quality: selected },
    timeout: 6000
  })
  if (v2Resp?.code !== 200 || !isValidTxAudioUrl(v2Resp?.data?.url)) {
    throw new Error('vkeys v2 未返回播放链接')
  }
  return upgradeTxAudioUrl(v2Resp.data.url)
}

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const rawId = String(query.songmid || query.songid || '').trim()
  const cookie = resolveMusicCookie(event, 'qq', query.cookie)
  const quality = normalizeTxQuality(query.quality ?? '320')

  if (!rawId) {
    throw createError({ statusCode: 400, message: '缺少 songmid' })
  }

  // 官方与聚合源均要求字母 songmid；历史数字 songId 先解析为 MID
  let songmid = rawId
  let mediaId = String(query.mediaId || query.strMediaMid || '').trim() || undefined
  if (!/^\d+$/.test(songmid) && !mediaId) {
    try {
      const info = await getTxSongPlayableInfo(songmid)
      mediaId = info.strMediaMid || undefined
    } catch {
      // 详情失败不阻断取链
    }
  }
  if (/^\d+$/.test(songmid)) {
    try {
      const info = await getTxSongPlayableInfo(songmid)
      songmid = info.songmid || songmid
      if (!mediaId) mediaId = info.strMediaMid || undefined
    } catch (e) {
      console.warn('[tx.url] 数字 songId 解析 MID 失败:', (e as Error)?.message)
    }
  }

  // 不带 Cookie 时聚合源优先，避免官方链路对会员/版权歌曲必失败
  const officialFirst = async (): Promise<string | null> => {
    try {
      const url = await resolveQqOfficialPlayUrl({
        songmid,
        quality,
        cookie: cookie || undefined,
        mediaId
      })
      if (isValidTxAudioUrl(url)) return upgradeTxAudioUrl(url)
    } catch (e) {
      console.warn('[tx.url] 官方 vkey 失败:', (e as Error)?.message)
    }
    try {
      const url = await resolveQqSdkPlayUrl(songmid, quality, cookie || undefined, mediaId)
      if (isValidTxAudioUrl(url)) return upgradeTxAudioUrl(url)
    } catch (e) {
      console.warn('[tx.url] SDK 失败:', (e as Error)?.message)
    }
    return null
  }

  const aggregatorFirst = async (): Promise<{ url: string; source: string } | null> => {
    try {
      return { url: await resolveTxWithYuafeng(songmid, quality), source: 'yuafeng-tx' }
    } catch (e) {
      console.warn('[tx.url] 玉宁熙聚合源失败:', (e as Error)?.message)
    }
    return null
  }

  if (cookie) {
    const officialUrl = await officialFirst()
    if (officialUrl) return { success: true, url: officialUrl, quality, source: 'qq-official' }
    const agg = await aggregatorFirst()
    if (agg) return { success: true, url: agg.url, quality, source: agg.source }
  } else {
    const agg = await aggregatorFirst()
    if (agg) return { success: true, url: agg.url, quality, source: agg.source }
    const officialUrl = await officialFirst()
    if (officialUrl) return { success: true, url: officialUrl, quality, source: 'qq-official' }
  }

  try {
    const url = await resolveTxWithVkeys(songmid, quality)
    return { success: true, url, quality, source: 'vkeys' }
  } catch (e) {
    console.warn('[tx.url] vkeys 失败:', (e as Error)?.message)
  }

  logSourceFailure(event, { platform: 'qq', stage: '取链', reason: '所有音源均失败', song: songmid })
  throw createError({ statusCode: 502, message: 'QQ 播放链接解析失败' })
})
