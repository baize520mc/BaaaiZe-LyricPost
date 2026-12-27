import { ref } from 'vue'
import { normalizeForMatch } from '~/utils/song-name-normalize'
import { logEvent } from '~/utils/eventLog'

/**
 * 音源与歌词获取（lean 版，基于 VoiceHub 逻辑裁剪）
 * - 搜索：走本服务端原生接口（网易云 eapi / QQ 原生 / 咪咕）
 * - 播放链：QQ 走服务端聚合源（玉宁熙）→ 官方 vkey/SDK → vkeys；网易云走官方 eapi → GD Studio
 * - 歌词：QQ 走原生 QRC 接口；网易云走 eapi /lyric+/lyric/new；TTML 走 AMLL 官方库
 */

const AMLL_PROXY_API = '/api/native-api/amll'
/** 酷狗（migu）音源开关：入口已隐藏，代码保留备用；前端不可改回 */
const MIGU_SOURCE_ENABLED: boolean = false

export type LyricResultData = {
  lrc?: string
  trans?: string
  yrc?: string
  ttml?: string
  ytrans?: string
  roma?: string
}

/** 单个歌词来源（原始文本），由前端解析成可切换的「歌词版本」 */
export type LyricVersionRaw = {
  id: string
  label: string
  platform: 'netease' | 'tencent' | 'amll'
  data: LyricResultData
}

const isSearching = ref(false)

// 歌词缓存（60s TTL）
const lyricCache = new Map<string, { expiresAt: number; promise: Promise<any> }>()

const cacheGet = (key: string) => {
  const hit = lyricCache.get(key)
  if (hit && hit.expiresAt > Date.now()) return hit.promise
  if (hit) lyricCache.delete(key)
  return null
}
const cacheSet = (key: string, promise: Promise<any>) => {
  lyricCache.set(key, { expiresAt: Date.now() + 60_000, promise })
  return promise
}

/** 统一搜索结果项（与 VoiceHub transformResponse 对齐） */
export type UnifiedSong = {
  id: string
  title: string
  artist: string
  cover: string
  album: string
  albumId: string
  duration: number
  musicPlatform: 'netease' | 'tencent' | 'migu'
  musicId: string
  songmid?: string
  /** QQ 数字 songId（AMLL 的 qqMusicId 使用该值） */
  songId?: string
  strMediaMid?: string
  hasUrl: boolean
}

export const useMusicSources = () => {
  /** 网易云搜索 → 统一结构 */
  const searchNetease = async (keywords: string, limit = 30): Promise<UnifiedSong[]> => {
    const data: any = await $fetch('/api/native-api/search/wy', {
      params: { str: keywords, page: 1, limit }
    })
    return (data?.list || []).map((item: any) => ({
      id: String(item.songmid),
      title: item.name,
      artist: item.singer,
      cover: item.img || '',
      album: item.albumName,
      albumId: String(item.albumId || ''),
      duration: item.duration || 0,
      musicPlatform: 'netease' as const,
      musicId: String(item.songmid),
      hasUrl: (item.types?.length || 0) > 0
    }))
  }

  /** QQ 搜索 → 统一结构 */
  const searchTencent = async (keywords: string, limit = 30): Promise<UnifiedSong[]> => {
    const data: any = await $fetch('/api/native-api/search/tx', {
      params: { str: keywords, page: 1, limit }
    })
    return (data?.list || []).map((item: any) => ({
      id: String(item.songmid),
      title: item.name,
      artist: item.singer,
      cover: item.img || '',
      album: item.albumName,
      albumId: String(item.albumId || ''),
      duration: item.duration || 0,
      musicPlatform: 'tencent' as const,
      musicId: String(item.songmid),
      songmid: item.songmid,
      songId: String(item.songId || item.songid || ''),
      strMediaMid: item.strMediaMid || item.media_mid,
      hasUrl: (item.types?.length || 0) > 0
    }))
  }

  /** 搜索主入口：QQ 优先，失败回退网易云 */
  const searchSongs = async (
    platform: 'netease' | 'tencent' | 'migu',
    keywords: string,
    limit = 30
  ): Promise<UnifiedSong[]> => {
    isSearching.value = true
    try {
      if (platform === 'tencent') {
        try {
          const list = await searchTencent(keywords, limit)
          if (list.length) {
            logEvent({ source: '搜索', message: `QQ 搜索成功：${keywords}（${list.length} 条）`, meta: { platform: 'qq' } })
            return list
          }
        } catch (e) {
          console.warn('[searchSongs] QQ 搜索失败，回退网易云:', e)
          logEvent({ category: 'source', level: 'error', source: '搜索', message: `QQ 搜索失败：${keywords}（${(e as Error)?.message || '未知错误'}）` })
        }
        const fallback = await searchNetease(keywords, limit)
        logEvent({ source: '搜索', message: `回退网易云搜索成功：${keywords}（${fallback.length} 条）`, meta: { platform: 'netease' } })
        return fallback
      }
      // 酷狗音源已隐藏：搜索页入口已移除，此处拦截直接调用，原逻辑保留备用
      if (platform === 'migu') {
        if (!MIGU_SOURCE_ENABLED) throw new Error('酷狗音源已停用')
        const data: any = await $fetch('/api/native-api/search/mg', {
          params: { str: keywords, page: 1, limit }
        })
        return (data?.list || []).map((item: any) => ({
          id: String(item.songmid),
          title: item.name,
          artist: item.singer,
          cover: item.img || '',
          album: item.albumName,
          albumId: String(item.albumId || ''),
          duration: item.duration || 0,
          musicPlatform: 'migu' as const,
          musicId: String(item.songmid),
          hasUrl: false
        }))
      }
      // 默认网易云
      try {
        const list = await searchNetease(keywords, limit)
        logEvent({ source: '搜索', message: `网易云搜索成功：${keywords}（${list.length} 条）`, meta: { platform: 'netease' } })
        return list
      } catch (e) {
        logEvent({ category: 'source', level: 'error', source: '搜索', message: `网易云搜索失败：${keywords}（${(e as Error)?.message || '未知错误'}）` })
        throw e
      }
    } finally {
      isSearching.value = false
    }
  }

  /** 取播放链（服务端统一做源回退） */
  const getSongUrl = async (
    song: UnifiedSong,
    quality = 320
  ): Promise<{ success: boolean; url?: string; source?: string }> => {
    if (song.musicPlatform === 'tencent') {
      try {
        const resp: any = await $fetch('/api/native-api/tx/url', {
          params: {
            songmid: song.songmid || song.musicId,
            mediaId: song.strMediaMid,
            quality: String(quality)
          },
          timeout: 30000
        })
        if (resp?.success && resp.url) {
          return { success: true, url: resp.url, source: resp.source || 'qq' }
        }
      } catch (e) {
        console.warn('[getSongUrl] QQ 播放链接解析失败:', (e as Error)?.message)
      }
      return { success: false }
    }

    // 网易云：服务端官方 eapi → GD Studio
    try {
      const resp: any = await $fetch('/api/native-api/wy/url', {
        method: 'POST',
        body: { musicId: song.musicId, level: 'exhigh' },
        timeout: 25000
      })
      if (resp?.success && resp.url) {
        return { success: true, url: resp.url, source: resp.source || 'netease' }
      }
    } catch (e) {
      console.warn('[getSongUrl] 网易云播放链接解析失败:', (e as Error)?.message)
    }
    return { success: false }
  }

  /** AMLL 官方 TTML 解析（JSON 包装） */
  const parseOfficialAmllResponse = (raw: string): string => {
    try {
      const parsed = JSON.parse(raw)
      return parsed?.data?.lyrics || ''
    } catch {
      return raw
    }
  }

  /** 单平台原生歌词（QQ） */
  const fetchTencentLyrics = async (song: {
    musicId: string
    title: string
    artist: string
    album: string
    duration: number
  }): Promise<LyricResultData | null> => {
    try {
      const resp: any = await $fetch('/api/native-api/lyric/tx', {
        params: {
          songmid: song.musicId,
          name: song.title,
          artist: song.artist,
          album: song.album,
          duration: song.duration
        },
        timeout: 8000
      })
      if (!resp?.success || !resp?.data) return null
      const d = resp.data
      return {
        yrc: d.qrc || undefined,
        lrc: d.lrc || undefined,
        trans: d.trans || undefined,
        roma: d.roma || undefined
      }
    } catch (e) {
      console.warn('[getLyricVersions] QQ 歌词失败:', (e as Error)?.message)
      return null
    }
  }

  /** 单平台原生歌词（网易云） */
  const fetchNeteaseLyrics = async (id: string): Promise<LyricResultData | null> => {
    try {
      const resp: any = await $fetch('/api/native-api/lyric/wy', {
        params: { id },
        timeout: 8000
      })
      if (!resp?.success || !resp?.data) return null
      const d = resp.data
      return {
        yrc: d.yrc || undefined,
        ytrans: d.ytrans || undefined,
        lrc: d.lrc || undefined,
        trans: d.trans || undefined,
        roma: d.roma || undefined
      }
    } catch (e) {
      console.warn('[getLyricVersions] 网易云歌词失败:', (e as Error)?.message)
      return null
    }
  }

  /** AMLL 官方 TTML（经本地代理，按平台 ID / AMLL ID 查询） */
  const fetchAmllTtmlByQuery = async (params: Record<string, string>): Promise<string | null> => {
    try {
      const raw = await $fetch<string>(AMLL_PROXY_API, { params, responseType: 'text', timeout: 12000 })
      const ttml = parseOfficialAmllResponse(raw)
      return ttml && ttml.includes('<tt') ? ttml : null
    } catch (e) {
      const status = (e as any)?.statusCode
      if (status !== 404) console.warn('[getLyricVersions] AMLL 失败:', (e as Error)?.message)
      return null
    }
  }
  const fetchAmllTtmlById = (
    platform: 'netease' | 'tencent',
    id: string
  ): Promise<string | null> =>
    fetchAmllTtmlByQuery({ [platform === 'netease' ? 'ncmMusicId' : 'qqMusicId']: id })
  const fetchAmllTtmlByAmllId = (id: string): Promise<string | null> =>
    fetchAmllTtmlByQuery({ id })

  const splitArtists = (text: string) =>
    (text || '')
      .split(/[/、,&]/)
      .map((name) => normalizeForMatch(name))
      .filter(Boolean)

  /** AMLL 按歌名搜索兜底：优先命中平台 ID，其次标题与歌手同时匹配 */
  const searchAmllTtml = async (
    song: Pick<UnifiedSong, 'title' | 'artist' | 'musicPlatform' | 'musicId' | 'songId'>
  ): Promise<string | null> => {
    if (song.musicPlatform !== 'netease' && song.musicPlatform !== 'tencent') return null
    try {
      const resp: any = await $fetch(AMLL_PROXY_API, {
        params: { musicName: song.title },
        timeout: 12000
      })
      const items: any[] = resp?.data?.items || []
      if (!items.length) return null

      const platformHit = items.find((item) => {
        if (song.musicPlatform === 'netease') {
          return (item.ncmMusicIds || []).map(String).includes(song.musicId)
        }
        return !!song.songId && (item.qqMusicIds || []).map(String).includes(song.songId)
      })
      if (platformHit?.id) {
        const ttml = await fetchAmllTtmlByAmllId(String(platformHit.id))
        if (ttml) return ttml
      }

      const titleKey = normalizeForMatch(song.title)
      const artists = splitArtists(song.artist)
      let best: { id: string; score: number } | null = null
      for (const item of items) {
        if (!item?.id) continue
        const names: string[] = Array.isArray(item.musicNames) ? item.musicNames : []
        let titleScore = 0
        for (const name of names) {
          const key = normalizeForMatch(name)
          if (!key) continue
          if (key === titleKey) titleScore = Math.max(titleScore, 3)
          else if (key.includes(titleKey) || titleKey.includes(key)) titleScore = Math.max(titleScore, 1)
        }
        if (titleScore < 3) continue
        const candArtists: string[] = Array.isArray(item.artistNames) ? item.artistNames : []
        const artistHit =
          !artists.length ||
          candArtists.some((name) => {
            const key = normalizeForMatch(name)
            return artists.some((a) => key === a || key.includes(a) || a.includes(key))
          })
        if (!artistHit) continue
        const score = titleScore + 2
        if (!best || score > best.score) best = { id: String(item.id), score }
      }
      if (!best) return null
      return await fetchAmllTtmlByAmllId(best.id)
    } catch (e) {
      console.warn('[getLyricVersions] AMLL 搜索失败:', (e as Error)?.message)
      return null
    }
  }

  /**
   * AMLL 官方 TTML：先用平台真实 ID 直查（QQ 为数字 songId，网易云为数字歌曲 ID），
   * 直查失败再按歌名搜索兜底。
   */
  const fetchAmllTtml = async (
    song: Pick<UnifiedSong, 'title' | 'artist' | 'musicPlatform' | 'musicId' | 'songId'>
  ): Promise<string | null> => {
    if (song.musicPlatform === 'netease') {
      return (await fetchAmllTtmlById('netease', song.musicId)) || (await searchAmllTtml(song))
    }
    if (song.musicPlatform === 'tencent') {
      if (song.songId) {
        const direct = await fetchAmllTtmlById('tencent', song.songId)
        if (direct) return direct
      }
      return await searchAmllTtml(song)
    }
    return null
  }

  /** 文本归一化，用于跨平台同名匹配 */
  const normalizeKey = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\s\-_（）()【】[\]·,.'"!?、/]/g, '')

  /** 在搜索结果里挑出同一首歌（标题必须对上，歌手尽量对上） */
  const pickSameSong = (list: UnifiedSong[], song: UnifiedSong): UnifiedSong | null => {
    const title = normalizeKey(song.title)
    const artist = normalizeKey(song.artist)
    let best: { song: UnifiedSong; score: number } | null = null
    for (const item of list) {
      const itemTitle = normalizeKey(item.title)
      const itemArtist = normalizeKey(item.artist)
      let score = 0
      if (itemTitle === title) score += 3
      else if (itemTitle.includes(title) || title.includes(itemTitle)) score += 1
      if (artist && itemArtist && (itemArtist.includes(artist) || artist.includes(itemArtist))) {
        score += 2
      }
      if (!best || score > best.score) best = { song: item, score }
    }
    return best && best.score >= 3 ? best.song : null
  }

  /**
   * 版本优先级（数字越小越优先）：
   * AMLL > QQ 逐字 > 网易云逐字 > 网易云逐行 > QQ 逐行
   */
  const versionRank = (v: LyricVersionRaw): number => {
    if (v.platform === 'amll') return 0
    const isWord = !!v.data.yrc
    const isQQ = v.platform === 'tencent'
    if (isWord) return isQQ ? 1 : 2
    return isQQ ? 4 : 3
  }

  /**
   * 歌词版本列表：本平台逐字 / 本平台逐行 / 另一平台 / AMLL TTML
   * 用户在编辑器里挑一个用，各来源互不影响。
   */
  const getLyricVersions = async (song: UnifiedSong): Promise<LyricVersionRaw[]> => {
    const cacheKey = `versions:${song.musicPlatform}:${song.musicId}`
    const cached = cacheGet(cacheKey)
    if (cached) return cached

    const promise = (async () => {
      // 四个来源并行跑：本平台 QQ、本平台网易云、另一平台、AMLL。
      // 默认选中按优先级：AMLL > QQ 逐字 > 网易云逐字 > 网易云逐行 / QQ 逐行。
      const other = song.musicPlatform === 'tencent' ? 'netease' : 'tencent'

      const [tencentData, neteaseData, otherHit, ttml] = await Promise.all([
        song.musicPlatform === 'tencent' ? fetchTencentLyrics(song) : Promise.resolve(null),
        song.musicPlatform === 'netease'
          ? fetchNeteaseLyrics(song.musicId)
          : Promise.resolve(null),
        (async () => {
          try {
            const list = await searchSongs(other, `${song.title} ${song.artist}`, 8)
            const hit = pickSameSong(list, song)
            if (!hit) return null
            const d =
              other === 'netease'
                ? await fetchNeteaseLyrics(hit.musicId)
                : await fetchTencentLyrics(hit)
            return { hit, data: d }
          } catch (e) {
            console.warn('[getLyricVersions] 跨平台歌词失败:', (e as Error)?.message)
            return null
          }
        })(),
        fetchAmllTtml(song)
      ])

      const out: LyricVersionRaw[] = []

      if (tencentData?.yrc) {
        out.push({
          id: 'tencent-qrc',
          label: 'QQ 逐字',
          platform: 'tencent',
          data: { yrc: tencentData.yrc, trans: tencentData.trans, roma: tencentData.roma }
        })
      }
      if (tencentData?.lrc) {
        out.push({
          id: 'tencent-lrc',
          label: 'QQ 逐行',
          platform: 'tencent',
          data: { lrc: tencentData.lrc, trans: tencentData.trans, roma: tencentData.roma }
        })
      }
      if (neteaseData?.yrc) {
        out.push({
          id: 'netease-yrc',
          label: '网易云 逐字',
          platform: 'netease',
          data: { yrc: neteaseData.yrc, ytrans: neteaseData.ytrans, roma: neteaseData.roma }
        })
      }
      if (neteaseData?.lrc) {
        out.push({
          id: 'netease-lrc',
          label: '网易云 逐行',
          platform: 'netease',
          data: { lrc: neteaseData.lrc, trans: neteaseData.trans, roma: neteaseData.roma }
        })
      }

      if (otherHit?.data) {
        const d = otherHit.data
        const name = other === 'netease' ? '网易云' : 'QQ'
        const trans = d.ytrans || d.trans
        if (d.yrc) {
          out.push({
            id: `${other}-native`,
            label: `${name} 逐字`,
            platform: other,
            data: { yrc: d.yrc, trans, roma: d.roma }
          })
        } else if (d.lrc) {
          out.push({
            id: `${other}-native`,
            label: `${name} 逐行`,
            platform: other,
            data: { lrc: d.lrc, trans, roma: d.roma }
          })
        }
      }

      if (ttml) {
        out.push({ id: 'amll-ttml', label: 'AMLL', platform: 'amll', data: { ttml } })
      }

      return out.sort((a, b) => versionRank(a) - versionRank(b))
    })()

    return cacheSet(cacheKey, promise)
  }

  /** 歌词获取：QQ 原生 QRC / 网易云 eapi，TTML 走 AMLL */
  const getLyrics = async (
    song: UnifiedSong,
    opts?: { onProgress?: (stage: string) => void }
  ): Promise<{ success: boolean; data?: LyricResultData; error?: string }> => {
    const cacheKey = `${song.musicPlatform}:${song.musicId}`
    const cached = cacheGet(cacheKey)
    if (cached) return cached

    const promise = (async () => {
      const data: LyricResultData = {}
      const emit = (stage: string) => opts?.onProgress?.(stage)

      if (song.musicPlatform === 'tencent') {
        // 原生 QRC 接口
        try {
          const resp: any = await $fetch('/api/native-api/lyric/tx', {
            params: {
              songmid: song.musicId,
              name: song.title,
              artist: song.artist,
              album: song.album,
              duration: song.duration
            },
            timeout: 8000
          })
          if (resp?.success && resp?.data) {
            const d = resp.data
            if (d.qrc) data.yrc = d.qrc // QRC 用 yrc 字段承载
            if (d.lrc) data.lrc = d.lrc
            if (d.trans) data.trans = d.trans
            if (d.roma) data.roma = d.roma
            if (d.qrc || d.lrc) emit('qm')
          }
        } catch (e) {
          console.warn('[getLyrics] QQ 原生歌词失败:', (e as Error)?.message)
        }
      } else if (song.musicPlatform === 'netease') {
        try {
          const resp: any = await $fetch('/api/native-api/lyric/wy', {
            params: { id: song.musicId },
            timeout: 8000
          })
          if (resp?.success && resp?.data) {
            const d = resp.data
            if (d.yrc) data.yrc = d.yrc
            if (d.ytrans) data.ytrans = d.ytrans
            if (d.lrc) data.lrc = d.lrc
            if (d.trans) data.trans = d.trans
            if (d.roma) data.roma = d.roma
            if (d.lrc || d.yrc) emit('official')
          }
        } catch (e) {
          console.warn('[getLyrics] 网易云歌词失败:', (e as Error)?.message)
        }
      }

      // AMLL TTML 兜底（QQ/网易云）
      if (song.musicPlatform === 'netease' || song.musicPlatform === 'tencent') {
        try {
          const ttml = await fetchAmllTtml(song)
          if (ttml && ttml.includes('<tt')) {
            data.ttml = ttml
            emit('amll')
          }
        } catch (e) {
          console.warn('[getLyrics] AMLL 失败:', (e as Error)?.message)
        }
      }

      if (data.lrc || data.yrc || data.ttml) {
        return { success: true, data }
      }
      return { success: false, error: '未获取到歌词' }
    })()

    return cacheSet(cacheKey, promise)
  }

  return {
    isSearching,
    searchSongs,
    getSongUrl,
    getLyrics,
    getLyricVersions
  }
}
